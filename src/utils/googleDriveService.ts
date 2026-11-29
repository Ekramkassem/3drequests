import { buildGoogleDriveLinks } from './productDeliveryMath.ts';

export const DRIVE_SCOPES: string[] = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
];

export interface DriveUploadResult {
  fileId: string;
  fileName: string;
  fileSizeBytes: number;
  shareUrl: string;
  directDownloadUrl: string;
  previewProxyUrl: string;
  publicShareVerified?: boolean;
  shareWarning?: string;
}

const DRIVE_FOLDER_NAME = '3D Requests Client Products';

async function findOrCreateStudioFolder(accessToken: string): Promise<string | null> {
  const query = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: { id: string }[] };
    if (searchData.files?.[0]?.id) {
      return searchData.files[0].id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) return null;
  const created = (await createRes.json()) as { id?: string };
  return created.id || null;
}

/**
 * Uploads a 3D model file directly from the browser to the admin's Google Drive
 * using Drive API v3 resumable upload (handles large .glb/.stl/.obj/.fbx/.zip files cleanly),
 * then sets public reader link permission so paying clients can preview and download.
 */
export async function upload3DFileToGoogleDrive(
  file: File,
  accessToken: string,
  onProgress?: (percent: number, stage: string) => void
): Promise<DriveUploadResult> {
  if (!accessToken) {
    throw new Error('Google Drive access token is missing. Please connect Google Workspace first.');
  }

  onProgress?.(8, 'Preparing Google Drive studio folder...');
  const folderId = await findOrCreateStudioFolder(accessToken).catch(() => null);

  const mimeType = file.type || 'application/octet-stream';
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType,
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  onProgress?.(18, 'Initializing Google Drive upload session...');
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,webViewLink,webContentLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    if (initRes.status === 401 || initRes.status === 403) {
      throw new Error(
        'Google Drive permission expired or missing. Please click "Connect Google Drive" and try again.'
      );
    }
    throw new Error(`Google Drive upload init failed (HTTP ${initRes.status}): ${errText.slice(0, 180)}`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return a resumable upload location.');
  }

  onProgress?.(35, 'Uploading 3D model to Google Drive...');

  const uploadedFile = await new Promise<{ id: string; name?: string; size?: string }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', mimeType);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(88, Math.round(35 + (ev.loaded / ev.total) * 53));
          onProgress?.(pct, `Uploading to Google Drive (${Math.round((ev.loaded / ev.total) * 100)}%)...`);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { id?: string; name?: string; size?: string };
            if (!parsed.id) {
              reject(new Error('Google Drive upload completed without returning a file ID.'));
              return;
            }
            resolve({ id: parsed.id, name: parsed.name, size: parsed.size });
          } catch {
            reject(new Error('Invalid response from Google Drive upload.'));
          }
        } else {
          reject(new Error(`Google Drive upload failed (HTTP ${xhr.status}).`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading to Google Drive.'));
      xhr.send(file);
    }
  );

  onProgress?.(92, 'Enabling public shareable download link...');
  let publicShareVerified = false;
  let shareWarning: string | undefined;

  for (let attempt = 0; attempt < 2 && !publicShareVerified; attempt += 1) {
    try {
      const permRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploadedFile.id)}/permissions?supportsAllDrives=true`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            role: 'reader',
            type: 'anyone',
          }),
        }
      );
      if (permRes.ok) {
        publicShareVerified = true;
      } else {
        const errBody = await permRes.text().catch(() => '');
        shareWarning = `Google Drive public sharing check returned HTTP ${permRes.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}. Set file sharing to "Anyone with the link" in Drive so all visitors can view the 3D model.`;
      }
    } catch (err) {
      shareWarning =
        err instanceof Error
          ? err.message
          : 'Could not verify public sharing permission in Google Drive.';
    }
  }

  const links = buildGoogleDriveLinks(uploadedFile.id);
  onProgress?.(100, publicShareVerified ? 'Uploaded & shared publicly!' : 'Uploaded (verify sharing)');

  return {
    fileId: uploadedFile.id,
    fileName: uploadedFile.name || file.name,
    fileSizeBytes: Number(uploadedFile.size) || file.size,
    shareUrl: links.shareUrl,
    directDownloadUrl: links.directDownloadUrl,
    previewProxyUrl: links.previewProxyUrl,
    publicShareVerified,
    shareWarning: publicShareVerified ? undefined : shareWarning,
  };
}

/**
 * Deletes a file from Google Drive.
 * MUST ONLY be invoked after explicit user confirmation dialog.
 */
export async function deleteFileFromGoogleDrive(
  fileId: string,
  accessToken: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(`Could not delete file from Google Drive (HTTP ${res.status}).`);
  }
}
