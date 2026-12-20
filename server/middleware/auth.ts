import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.ts';
import { getDb } from '../db/database.ts';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: 'admin' | 'kasir';
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionId?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

interface TokenPayload {
  sid: string;
  uid: number;
  exp: number;
}

export function createSessionToken(userId: number): { token: string; sessionId: string; expiresAt: string } {
  const db = getDb();
  const sessionId = crypto.randomUUID();
  const ttlMs = 7 * 24 * 60 * 60 * 1000;
  const expMs = Date.now() + ttlMs;
  const expiresAt = new Date(expMs).toISOString();

  // Clean up expired sessions opportunistically
  db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(new Date().toISOString());
  db.prepare(`INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`).run(
    sessionId,
    userId,
    expiresAt
  );

  const payload: TokenPayload = {
    sid: sessionId,
    uid: userId,
    exp: expMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', env.SESSION_SECRET).update(encoded).digest('base64url');

  return {
    token: `${encoded}.${signature}`,
    sessionId,
    expiresAt,
  };
}

export function verifySessionToken(token: string): { user: AuthUser; sessionId: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;

    const expectedSig = crypto.createHmac('sha256', env.SESSION_SECRET).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.sid || !payload.uid || !payload.exp || payload.exp < Date.now()) {
      return null;
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.full_name, u.role, u.is_active
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.user_id = ?`
      )
      .get(payload.sid, payload.uid) as
      | {
          session_id: string;
          expires_at: string;
          id: number;
          username: string;
          full_name: string;
          role: 'admin' | 'kasir';
          is_active: number;
        }
      | undefined;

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
      },
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token || null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi login diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid. Silakan login kembali.' });
    return;
  }
  req.user = verified.user;
  req.sessionId = verified.sessionId;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sesi login diperlukan.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Hanya admin yang dapat melakukan tindakan ini.' });
    return;
  }
  next();
}
