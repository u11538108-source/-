/**
 * Compresses an uploaded photo from iPhone/Android gallery or camera to fit
 * safely within Firestore document size constraints while keeping sharp clarity.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 850,
  quality = 0.72
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode image'));
    image.src = dataUrl;
  });

  const renderAt = (wLimit: number, q: number): string => {
    const ratio = img.width > wLimit ? wLimit / img.width : 1;
    const targetWidth = Math.max(1, Math.round(img.width * ratio));
    const targetHeight = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    return canvas.toDataURL('image/jpeg', q);
  };

  let output = renderAt(maxWidth, quality);
  if (output.length > 200000) {
    output = renderAt(Math.min(maxWidth, 720), 0.56);
  }
  if (output.length > 200000) {
    output = renderAt(520, 0.45);
  }
  if (output.length > 240000) {
    output = renderAt(380, 0.38);
  }
  return output;
}
