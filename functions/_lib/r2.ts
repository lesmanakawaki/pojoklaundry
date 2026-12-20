import { AuthUser, Env, jsonResponse } from './types.ts';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function decodeImage(dataUrl: string): { bytes: Uint8Array; contentType: string } | { error: string } {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) return { error: 'Format gambar tidak valid. Gunakan PNG, JPG, atau WEBP.' };
  const contentType = match[1];
  if (!ALLOWED_TYPES.has(contentType)) return { error: 'Format gambar tidak didukung.' };
  let binary: string;
  try { binary = atob(match[2]); } catch { return { error: 'Data gambar tidak valid.' }; }
  if (binary.length === 0 || binary.length > MAX_IMAGE_BYTES) {
    return { error: 'Ukuran gambar maksimal 2 MB.' };
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, contentType };
}

function safeKey(key: string): boolean {
  return /^(logos|receipts)\/[a-f0-9-]{20,80}\.(jpg|png|webp)$/.test(key);
}

export async function saveImageToR2(env: Env, dataUrl: string, folder: 'logos' | 'receipts'): Promise<string> {
  if (!env.BUCKET) throw new Error("R2 belum terhubung. Tambahkan binding 'BUCKET' pada Cloudflare Pages.");
  const decoded = decodeImage(dataUrl);
  if ('error' in decoded) throw new Error(decoded.error);
  const ext = decoded.contentType === 'image/jpeg' ? 'jpg' : decoded.contentType === 'image/png' ? 'png' : 'webp';
  const key = `${folder}/${crypto.randomUUID()}.${ext}`;
  await env.BUCKET.put(key, decoded.bytes, {
    httpMetadata: { contentType: decoded.contentType, cacheControl: 'private, max-age=300' },
    customMetadata: { purpose: folder },
  });
  return `r2:${key}`;
}

export async function deleteImageFromR2(env: Env, storedPath: string | null | undefined): Promise<void> {
  if (!env.BUCKET || !storedPath) return;
  const key = storedPath.startsWith('r2:')
    ? storedPath.slice(3)
    : storedPath.startsWith('/api/files/')
      ? storedPath.slice('/api/files/'.length)
      : '';
  if (safeKey(key)) await env.BUCKET.delete(key);
}

export async function handleR2FileRoute(
  method: string,
  segments: string[],
  request: Request,
  env: Env,
  currentUser: AuthUser | null
): Promise<Response | null> {
  if (segments[0] !== 'files' || segments.length < 2) return null;
  if (!env.BUCKET) return jsonResponse({ error: "R2 belum terhubung. Periksa binding 'BUCKET'." }, 503);
  const key = segments.slice(1).join('/');
  if (!safeKey(key)) return jsonResponse({ error: 'Alamat file tidak valid.' }, 400);

  // Logo usaha boleh dibaca publik; bukti pengeluaran wajib login.
  const isPublicLogo = key.startsWith('logos/');
  if (!isPublicLogo && !currentUser) {
    return jsonResponse({ error: 'Kamu harus login untuk melihat file ini.' }, 401);
  }
  if (method !== 'GET') return jsonResponse({ error: 'Metode tidak diizinkan.' }, 405);

  const object = await env.BUCKET.get(key);
  if (!object) return jsonResponse({ error: 'File tidak ditemukan.' }, 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', isPublicLogo ? 'public, max-age=300' : 'private, no-store');
  return new Response(object.body, { headers });
}
