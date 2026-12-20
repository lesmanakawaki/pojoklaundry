// Holds the session bearer token strictly in JavaScript memory (never localStorage/sessionStorage)
let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (response.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/setup') {
    authToken = null;
    if (onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    let errorMessage = `Terjadi kesalahan (${response.status})`;
    if (contentType.includes('application/json')) {
      const errBody = await response.json().catch(() => null);
      if (errBody?.error) errorMessage = errBody.error;
    }
    throw new ApiError(errorMessage, response.status);
  }

  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

export async function downloadAuthorizedFile(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const response = await fetch(path, { headers });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Gagal mengunduh file.' }));
    throw new ApiError(err.error || 'Gagal mengunduh file.', response.status);
  }
  const contentType = response.headers.get('content-type') || '';
  const finalFilename =
    filename.endsWith('.db') && contentType.includes('application/json')
      ? filename.replace(/\.db$/, '.json')
      : filename;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = finalFilename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Fetch a protected image with the in-memory bearer token and return a browser object URL. */
export async function authorizedImageObjectUrl(path: string): Promise<string> {
  if (path.startsWith('data:')) return path;
  if (!path.startsWith('/api/files/')) throw new ApiError('Alamat gambar tidak valid.', 400);
  const headers = new Headers();
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  const response = await fetch(path, { headers });
  if (!response.ok) throw new ApiError('Gagal memuat gambar. Silakan login kembali.', response.status);
  return URL.createObjectURL(await response.blob());
}
