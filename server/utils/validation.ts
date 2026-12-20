import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.ts';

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
  const raw = cleanString(phone, 30).replace(/[^\d+]/g, '');
  return raw;
}

export function isValidDateYMD(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function resolveSafeUploadPath(relativeUploadPath: string): string | null {
  const normalized = relativeUploadPath.replace(/^\/+/, '');
  if (!normalized.startsWith('uploads/')) return null;
  const subPath = normalized.slice('uploads/'.length);
  const resolved = path.resolve(env.UPLOAD_DIR, subPath);
  if (!resolved.startsWith(env.UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB

export function saveBase64Image(
  dataUrl: string,
  subFolder: 'logos' | 'receipts'
): { relativePath: string } | { error: string } {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { error: 'Format gambar harus PNG, JPG, atau WEBP.' };
  }
  const mime = match[1];
  const base64Body = match[2];
  const buffer = Buffer.from(base64Body, 'base64');

  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return { error: 'Ukuran gambar maksimal 2 MB.' };
  }

  // Validate magic bytes
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  let ext = '';
  if (mime === 'image/png' && isPng) ext = '.png';
  else if ((mime === 'image/jpeg' || mime === 'image/jpg') && isJpg) ext = '.jpg';
  else if (mime === 'image/webp' && isWebp) ext = '.webp';
  else {
    return { error: 'Konten file gambar tidak valid atau rusak.' };
  }

  const targetDir = path.resolve(env.UPLOAD_DIR, subFolder);
  if (!targetDir.startsWith(env.UPLOAD_DIR + path.sep)) {
    return { error: 'Direktori upload tidak valid.' };
  }

  const fileName = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
  const fullPath = path.resolve(targetDir, fileName);
  if (!fullPath.startsWith(targetDir + path.sep)) {
    return { error: 'Path upload tidak valid.' };
  }

  fs.writeFileSync(fullPath, buffer);
  return { relativePath: `/uploads/${subFolder}/${fileName}` };
}
