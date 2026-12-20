export function cleanString(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function parsePositiveInt(val: unknown, allowZero = false): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (allowZero ? num < 0 : num <= 0) return null;
  return num;
}

export function parsePositiveNumber(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

export function normalizeWhatsapp(phone: unknown): string {
  return cleanString(phone, 30).replace(/[^\d+]/g, '');
}

export function isValidDateYMD(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export function validateBase64Image(
  dataUrl: string
): { dataUrl: string } | { error: string } {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { error: 'Format gambar harus PNG, JPG, atau WEBP.' };
  }

  const mime = match[1];
  const base64Body = match[2];

  let binary: string;
  try {
    binary = atob(base64Body);
  } catch {
    return { error: 'Konten file gambar tidak valid atau rusak.' };
  }

  const len = binary.length;
  if (len === 0 || len > MAX_IMAGE_BYTES) {
    return { error: 'Ukuran gambar maksimal 2 MB.' };
  }

  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const isPng =
    len >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isJpg = len >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    len >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  let canonicalMime = '';
  if (mime === 'image/png' && isPng) canonicalMime = 'image/png';
  else if ((mime === 'image/jpeg' || mime === 'image/jpg') && isJpg) canonicalMime = 'image/jpeg';
  else if (mime === 'image/webp' && isWebp) canonicalMime = 'image/webp';
  else {
    return { error: 'Konten file gambar tidak valid atau rusak.' };
  }

  return { dataUrl: `data:${canonicalMime};base64,${base64Body}` };
}
