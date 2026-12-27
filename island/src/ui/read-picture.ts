import decodeQR from 'qr/decode.js';

/** Longer sides to try, small first: big photos blur away their noise, and screenshots keep their cells. */
const SIDES = [1000, 1600, 2400] as const;

/** The text of the QR code in a picture; null when none can be read. */
export async function readPicture(file: Blob): Promise<string | null> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    return null;
  }
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const longest = Math.max(picture.width, picture.height);
  try {
    for (const side of new Set(SIDES.map((s) => Math.min(s, longest)))) {
      const k = side / longest;
      canvas.width = Math.max(1, Math.round(picture.width * k));
      canvas.height = Math.max(1, Math.round(picture.height * k));
      g.imageSmoothingQuality = 'high';
      g.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height);
      try {
        return decodeQR({ data, width, height }, { timeLimit: 700, effort: 8 });
      } catch {
        // Not found at this size.
      }
    }
    return null;
  } finally {
    picture.close();
  }
}
