const MAX_WIDTH = 1600;
const WEBP_QUALITY = 0.85;

/**
 * Downscales images wider than 1600px and encodes as WebP via HTML5 canvas.
 * Falls back to the original file if decoding or WebP encoding is unsupported.
 */
export async function optimizeImageFile(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    return file;
  }

  try {
    const img = await loadImage(file);
    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;

    if (targetWidth <= 0 || targetHeight <= 0) {
      return file;
    }

    if (targetWidth > MAX_WIDTH) {
      const scale = MAX_WIDTH / targetWidth;
      targetWidth = MAX_WIDTH;
      targetHeight = Math.round(targetHeight * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return file;
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(b => resolve(b), 'image/webp', WEBP_QUALITY)
    );

    if (!blob || blob.type !== 'image/webp') {
      return file;
    }

    // If original was already WebP and smaller, keep original
    if (file.type === 'image/webp' && blob.size >= file.size && img.naturalWidth <= MAX_WIDTH) {
      return file;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'image';
    return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
  } catch {
    return file;
  }
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
