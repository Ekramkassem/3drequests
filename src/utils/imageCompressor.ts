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

/**
 * Combines multiple uploaded image data URLs into a crisp, Firestore-safe
 * contact-sheet data URL so CRM and email receipts show every uploaded image.
 */
export async function buildReferenceContactSheet(
  dataUrls: string[],
  maxChars: number = 210_000
): Promise<string | null> {
  if (dataUrls.length === 0) return null;
  if (dataUrls.length === 1) return dataUrls[0];

  const loaded = await Promise.all(
    dataUrls.map(
      (src) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        })
    )
  );

  const valid = loaded.filter((img): img is HTMLImageElement => Boolean(img));
  if (valid.length === 0) return dataUrls[0] || null;
  if (valid.length === 1) return dataUrls[0];

  const cols = valid.length <= 2 ? valid.length : Math.min(3, Math.ceil(Math.sqrt(valid.length)));
  const rows = Math.ceil(valid.length / cols);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrls[0];

  let cellSize = 420;
  const gap = 10;
  const mimeCandidates: ('image/webp' | 'image/jpeg')[] = ['image/webp', 'image/jpeg'];

  for (let step = 0; step < 3; step++) {
    const w = cols * cellSize + (cols + 1) * gap;
    const h = rows * cellSize + (rows + 1) * gap;
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = '#0b0a12';
    ctx.fillRect(0, 0, w, h);

    valid.forEach((img, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = gap + col * (cellSize + gap);
      const y = gap + row * (cellSize + gap);
      const scale = Math.min(cellSize / img.naturalWidth, cellSize / img.naturalHeight);
      const drawW = Math.round(img.naturalWidth * scale);
      const drawH = Math.round(img.naturalHeight * scale);
      const dx = x + Math.round((cellSize - drawW) / 2);
      const dy = y + Math.round((cellSize - drawH) / 2);
      ctx.fillStyle = '#15141f';
      ctx.fillRect(x, y, cellSize, cellSize);
      ctx.drawImage(img, dx, dy, drawW, drawH);
    });

    for (const mime of mimeCandidates) {
      for (const quality of [0.8, 0.68, 0.55, 0.44]) {
        const out = canvas.toDataURL(mime, quality);
        if (out.startsWith(`data:${mime};base64,`) && out.length <= maxChars) {
          return out;
        }
      }
    }
    cellSize = Math.max(180, Math.round(cellSize * 0.72));
  }

  return dataUrls[0];
}

