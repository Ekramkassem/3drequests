/**
 * Compresses a locally selected image file into a crisp WebP/JPEG data URL
 * guaranteed to stay under Firestore's per-image cap (default ~160KB).
 */
export async function compressImageFileToDataUrl(
  file: File,
  maxDimension: number = 1280,
  maxChars: number = 180_000
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP image file.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image file.'));
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDimension || height > maxDimension) {
      const ratio = Math.min(maxDimension / width, maxDimension / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    const mimeCandidates: ('image/webp' | 'image/jpeg')[] = ['image/webp', 'image/jpeg'];
    let curW = width;
    let curH = height;

    for (let scaleStep = 0; scaleStep < 3; scaleStep++) {
      canvas.width = curW;
      canvas.height = curH;
      ctx.clearRect(0, 0, curW, curH);
      ctx.drawImage(img, 0, 0, curW, curH);

      for (const mime of mimeCandidates) {
        for (const quality of [0.84, 0.72, 0.6, 0.48]) {
          const dataUrl = canvas.toDataURL(mime, quality);
          if (dataUrl.startsWith(`data:${mime};base64,`) && dataUrl.length <= maxChars) {
            return dataUrl;
          }
        }
      }

      curW = Math.max(320, Math.round(curW * 0.72));
      curH = Math.max(320, Math.round(curH * 0.72));
    }

    throw new Error(
      'Image is still too large after compression. Try a smaller file or paste an HTTPS image URL.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
