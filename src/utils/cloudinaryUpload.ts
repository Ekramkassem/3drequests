export const CLOUDINARY_CLOUD_NAME = 'scp4btzq';
export const CLOUDINARY_UPLOAD_PRESET = '3drequests_portfolio';
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

const MAX_DIRECT_UPLOAD_BYTES = 8 * 1024 * 1024; // Keep safely under Cloudinary 10MB free-tier image limit
const MAX_UPLOAD_DIMENSION = 2048;

export const isCloudinaryUrl = (value: string): boolean => {
  if (!value || typeof value !== 'string') return false;
  return /^https:\/\/res\.cloudinary\.com\//i.test(value.trim());
};

export type CloudinaryImageVariant = 'full' | 'thumbnail';

/**
 * Strips any auto-injected Cloudinary delivery transforms (`/f_auto,q_auto/`,
 * `/w_600,c_limit/f_auto,q_auto/`, or `/e_background_removal/w_1000,c_limit/f_webp,q_auto/`)
 * so base URLs can be compared or toggled reversibly without stacking transforms.
 */
export const stripCloudinaryAutoTransforms = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!isCloudinaryUrl(trimmed)) return trimmed;

  const uploadMarker = '/upload/';
  const uploadIdx = trimmed.indexOf(uploadMarker);
  if (uploadIdx === -1) return trimmed;

  const prefix = trimmed.slice(0, uploadIdx + uploadMarker.length);
  let rest = trimmed.slice(uploadIdx + uploadMarker.length);

  // Strip our managed transform prefixes cleanly without touching user-uploaded public IDs/versions
  const managedPrefixRe =
    /^(?:e_background_removal\/(?:w_\d+,c_limit\/)?(?:f_webp,q_auto\/|f_auto,q_auto\/)?|(?:w_\d+,c_limit\/)?(?:f_auto,q_auto\/|f_webp,q_auto\/))+/;
  rest = rest.replace(managedPrefixRe, '');
  return `${prefix}${rest}`;
};

/**
 * Injects Cloudinary delivery transforms immediately after `/upload/`:
 * - `removeBackground === true`: unified `/e_background_removal/w_1000,c_limit/f_webp,q_auto/`
 *   for BOTH grid/showroom thumbnails and full lightbox view (prevents double-counting AI removals).
 * - `removeBackground === false` + `variant === 'thumbnail'`: `/w_600,c_limit/f_auto,q_auto/`.
 * - `removeBackground === false` + `variant === 'full'` (default): `/f_auto,q_auto/`.
 */
export const optimizeCloudinaryUrl = (
  url: string,
  removeBackground = false,
  variant: CloudinaryImageVariant = 'full'
): string => {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!isCloudinaryUrl(trimmed)) return trimmed;

  const uploadMarker = '/upload/';
  const cleanUrl = stripCloudinaryAutoTransforms(trimmed);
  const uploadIdx = cleanUrl.indexOf(uploadMarker);
  if (uploadIdx === -1) return trimmed;

  const prefix = cleanUrl.slice(0, uploadIdx + uploadMarker.length);
  const afterUpload = cleanUrl.slice(uploadIdx + uploadMarker.length);

  const transformSegment = removeBackground
    ? 'e_background_removal/w_1000,c_limit/f_webp,q_auto/'
    : variant === 'thumbnail'
      ? 'w_600,c_limit/f_auto,q_auto/'
      : 'f_auto,q_auto/';

  return `${prefix}${transformSegment}${afterUpload}`;
};

/**
 * Convenience helper for grid cards and showroom thumbnails:
 * - Preserves the unified `/e_background_removal/w_1000,c_limit/f_webp,q_auto/` URL when
 *   background removal is active (so Cloudinary counts only one AI removal per image).
 * - Otherwise injects `/w_600,c_limit/f_auto,q_auto/` for fast mobile loading.
 */
export const toCloudinaryThumbnailUrl = (url: string, removeBackground?: boolean): string => {
  if (!url || typeof url !== 'string') return url;
  const isBgRemoved =
    typeof removeBackground === 'boolean'
      ? removeBackground
      : url.includes('/e_background_removal/');
  return optimizeCloudinaryUrl(url, isBgRemoved, 'thumbnail');
};

const sanitizeSegment = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'asset';

const downscaleOversizedBlob = async (blob: Blob): Promise<Blob> => {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    return blob;
  }

  const bitmap = await createImageBitmap(blob);
  const ratio = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * ratio));
  const height = Math.max(1, Math.round(bitmap.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return blob;
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const preferWebp = blob.type === 'image/png' || blob.type === 'image/webp';
  const targetType = preferWebp ? 'image/webp' : 'image/jpeg';

  const encoded = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((res) => resolve(res), targetType, 0.88)
  );
  return encoded || blob;
};

const postToCloudinary = async (
  filePayload: Blob | File | string,
  folder?: string,
  fileName?: string
): Promise<string> => {
  const buildFormData = (includeFolder: boolean): FormData => {
    const formData = new FormData();
    if (typeof filePayload === 'string') {
      formData.append('file', filePayload);
    } else if (fileName && !(filePayload instanceof File)) {
      formData.append('file', filePayload, fileName);
    } else {
      formData.append('file', filePayload);
    }
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    if (includeFolder && folder) {
      formData.append('folder', folder);
    }
    return formData;
  };

  let response = await fetch(CLOUDINARY_UPLOAD_URL, {
    method: 'POST',
    body: buildFormData(Boolean(folder)),
  });

  // If the unsigned preset restricts custom folder overrides, retry cleanly without folder.
  if (!response.ok && folder && response.status === 400) {
    response = await fetch(CLOUDINARY_UPLOAD_URL, {
      method: 'POST',
      body: buildFormData(false),
    });
  }

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson?.error?.message) {
        errorDetail = errJson.error.message;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(`Cloudinary upload failed: ${errorDetail}`);
  }

  const data = await response.json();
  if (!data?.secure_url || typeof data.secure_url !== 'string') {
    throw new Error('Cloudinary upload succeeded without returning a secure_url.');
  }

  return optimizeCloudinaryUrl(data.secure_url);
};

export const uploadBlobToCloudinary = async (
  blob: Blob,
  folder = '3drequests/portfolio',
  filePrefix = 'image'
): Promise<string> => {
  let payloadBlob = blob;
  if (payloadBlob.size > MAX_DIRECT_UPLOAD_BYTES) {
    payloadBlob = await downscaleOversizedBlob(payloadBlob);
  }

  const ext =
    payloadBlob.type === 'image/png'
      ? 'png'
      : payloadBlob.type === 'image/webp'
      ? 'webp'
      : payloadBlob.type === 'image/gif'
      ? 'gif'
      : 'jpg';
  const fileName = `${sanitizeSegment(filePrefix)}-${Date.now()}.${ext}`;
  return postToCloudinary(payloadBlob, folder, fileName);
};

export const uploadImageFileToCloudinary = async (
  file: File,
  folder = '3drequests/portfolio',
  filePrefix = 'image'
): Promise<string> => {
  if (file.size <= MAX_DIRECT_UPLOAD_BYTES) {
    return postToCloudinary(file, folder, file.name || `${sanitizeSegment(filePrefix)}.png`);
  }
  const resized = await downscaleOversizedBlob(file);
  return uploadBlobToCloudinary(resized, folder, filePrefix);
};

export const uploadDataUrlOrUrlToCloudinary = async (
  sourceUrl: string,
  folder = '3drequests/portfolio',
  filePrefix = 'asset'
): Promise<string> => {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    throw new Error('Cannot upload an empty image source to Cloudinary.');
  }

  // Already hosted on Cloudinary — ensure auto-optimization params are applied
  if (isCloudinaryUrl(trimmed)) {
    return optimizeCloudinaryUrl(trimmed);
  }

  // Base64 data URL: convert to Blob so oversized payloads can be resized safely and uploaded cleanly
  if (trimmed.startsWith('data:image/')) {
    const res = await fetch(trimmed);
    if (!res.ok) {
      throw new Error('Failed to decode data URL for Cloudinary upload.');
    }
    const blob = await res.blob();
    return uploadBlobToCloudinary(blob, folder, filePrefix);
  }

  // Local bundled asset path (e.g. /portfolio_assets/... or /character_assets/...) or remote non-Cloudinary URL
  const res = await fetch(trimmed);
  if (!res.ok) {
    // Fallback for remote HTTPS URLs that block browser CORS: let Cloudinary fetch the remote URL directly
    if (/^https?:\/\//i.test(trimmed)) {
      return postToCloudinary(trimmed, folder);
    }
    throw new Error(`Failed to fetch source image (${res.status}) for Cloudinary upload: ${trimmed}`);
  }

  const blob = await res.blob();
  if (!blob.size) {
    throw new Error(`Source image is empty for Cloudinary upload: ${trimmed}`);
  }
  return uploadBlobToCloudinary(blob, folder, filePrefix);
};
