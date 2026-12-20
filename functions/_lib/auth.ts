import { AuthUser, D1Database, Env } from './types.ts';

const PBKDF2_ITERATIONS = 100000;
const SESSION_DAYS = 7;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split(':');

  // New Web Crypto PBKDF2 format: pbkdf2:<saltHex>:<hashHex>
  if (parts.length === 3 && parts[0] === 'pbkdf2') {
    const salt = hexToBytes(parts[1]);
    const expected = hexToBytes(parts[2]);
    if (!salt || !expected) return false;

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      expected.length * 8
    );
    return timingSafeEqualBytes(new Uint8Array(derivedBits), expected);
  }

  return false;
}

let cachedMetaSecret: string | null = null;

async function getSessionSecret(db: D1Database, env: Env): Promise<string> {
  const envSecret = typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (cachedMetaSecret) {
    return cachedMetaSecret;
  }

  const row = await db
    .prepare(`SELECT value FROM app_meta WHERE key = 'session_secret'`)
    .first<{ value: string }>();

  if (row?.value && row.value.length >= 32) {
    cachedMetaSecret = row.value;
    return row.value;
  }

  const generated = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  await db
    .prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('session_secret', ?)`)
    .bind(generated)
    .run();

  const stored = await db
    .prepare(`SELECT value FROM app_meta WHERE key = 'session_secret'`)
    .first<{ value: string }>();

  cachedMetaSecret = stored?.value || generated;
  return cachedMetaSecret;
}

async function importHmacKey(secret: string, usages: Array<'sign' | 'verify'>): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages
  );
}

async function signSessionId(sessionId: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(sessionId));
  return `${sessionId}.${bytesToHex(new Uint8Array(sig))}`;
}

async function verifySignedToken(token: string, secret: string): Promise<string | null> {
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const sessionId = token.slice(0, dotIdx);
  const sigHex = token.slice(dotIdx + 1);
  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret, ['verify']);
  const ok = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes as BufferSource,
    new TextEncoder().encode(sessionId)
  );
  return ok ? sessionId : null;
}

export async function createSession(db: D1Database, env: Env, userId: number): Promise<string> {
  const sessionId = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(new Date().toISOString()),
    db
      .prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(sessionId, userId, expiresAt),
  ]);

  const secret = await getSessionSecret(db, env);
  return signSessionId(sessionId, secret);
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

export async function getAuthenticatedUser(
  request: Request,
  db: D1Database,
  env: Env
): Promise<{ user: AuthUser; sessionId: string } | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const secret = await getSessionSecret(db, env);
  const sessionId = await verifySignedToken(token, secret);
  if (!sessionId) return null;

  const row = await db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.full_name, u.role, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .bind(sessionId)
    .first<{
      session_id: string;
      expires_at: string;
      id: number;
      username: string;
      full_name: string;
      role: 'admin' | 'kasir';
      is_active: number;
    }>();

  if (!row || row.is_active !== 1 || new Date(row.expires_at).getTime() < Date.now()) {
    return null;
  }

  return {
    sessionId: row.session_id,
    user: {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      is_active: row.is_active,
    },
  };
}
