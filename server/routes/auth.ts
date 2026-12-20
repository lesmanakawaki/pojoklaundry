import { Router } from 'express';
import { getDb } from '../db/database.ts';
import {
  type AuthenticatedRequest,
  createSessionToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  verifyPassword,
  verifySessionToken,
} from '../middleware/auth.ts';
import { cleanString } from '../utils/validation.ts';

const router = Router();

router.get('/status', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  const initialized = countRow.count > 0;

  let currentUser = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const verified = verifySessionToken(authHeader.slice(7).trim());
    if (verified) {
      currentUser = verified.user;
    }
  }

  res.json({
    initialized,
    hasUsers: countRow.count > 0,
    user: currentUser,
  });
});

router.post('/setup', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (countRow.count > 0) {
    res.status(409).json({ error: 'Akun admin sudah dibuat. Silakan login.' });
    return;
  }

  const username = cleanString(req.body?.username, 50).toLowerCase();
  const fullName = cleanString(req.body?.full_name, 100);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !/^[a-z0-9_.-]{3,30}$/.test(username)) {
    res.status(400).json({ error: 'Username harus 3-30 karakter (huruf kecil, angka, titik, atau garis bawah).' });
    return;
  }
  if (!fullName || fullName.length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 2 karakter.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password minimal 6 karakter.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const result = db
    .prepare(`INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES (?, ?, 'admin', ?, 1)`)
    .run(username, fullName, passwordHash);

  const userId = Number(result.lastInsertRowid);
  const { token } = createSessionToken(userId);

  res.status(201).json({
    token,
    user: {
      id: userId,
      username,
      full_name: fullName,
      role: 'admin',
    },
  });
});

router.post('/login', (req, res) => {
  const db = getDb();
  const username = cleanString(req.body?.username, 50).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username dan password wajib diisi.' });
    return;
  }

  const user = db
    .prepare('SELECT id, username, full_name, role, password_hash, is_active FROM users WHERE username = ?')
    .get(username) as
    | {
        id: number;
        username: string;
        full_name: string;
        role: 'admin' | 'kasir';
        password_hash: string;
        is_active: number;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Username atau password salah.' });
    return;
  }

  if (user.is_active !== 1) {
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi admin.' });
    return;
  }

  const { token } = createSessionToken(user.id);
  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    },
  });
});

router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  if (req.sessionId) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  }
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

  if (!currentPassword || newPassword.length < 6) {
    res.status(400).json({ error: 'Password lama wajib diisi dan password baru minimal 6 karakter.' });
    return;
  }

  const user = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { id: number; password_hash: string } | undefined;

  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    res.status(400).json({ error: 'Password lama tidak sesuai.' });
    return;
  }

  if (verifyPassword(newPassword, user.password_hash)) {
    res.status(400).json({ error: 'Password baru harus berbeda dari password lama.' });
    return;
  }

  const nextHash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
      nextHash,
      user.id
    );
    // Invalidate other sessions for security
    if (req.sessionId) {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(user.id, req.sessionId);
    }
  })();

  res.json({ ok: true, message: 'Password berhasil diperbarui.' });
});

router.get('/users', requireAuth, requireAdmin, (_req, res) => {
  const db = getDb();
  const users = db
    .prepare('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json({ users });
});

router.post('/users', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const username = cleanString(req.body?.username, 50).toLowerCase();
  const fullName = cleanString(req.body?.full_name, 100);
  const role = req.body?.role === 'kasir' ? 'kasir' : 'admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !/^[a-z0-9_.-]{3,30}$/.test(username)) {
    res.status(400).json({ error: 'Username harus 3-30 karakter (huruf kecil, angka, titik, atau garis bawah).' });
    return;
  }
  if (!fullName || fullName.length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password minimal 6 karakter.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    res.status(409).json({ error: 'Username sudah digunakan.' });
    return;
  }

  const result = db
    .prepare(`INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES (?, ?, ?, ?, 1)`)
    .run(username, fullName, role, hashPassword(password));

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    username,
    full_name: fullName,
    role,
    is_active: 1,
  });
});

router.patch('/users/:id/toggle', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID user tidak valid.' });
    return;
  }
  if (id === req.user!.id) {
    res.status(400).json({ error: 'Tidak dapat menonaktifkan akun yang sedang digunakan.' });
    return;
  }
  const user = db.prepare('SELECT id, is_active FROM users WHERE id = ?').get(id) as
    | { id: number; is_active: number }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'User tidak ditemukan.' });
    return;
  }
  const nextActive = user.is_active === 1 ? 0 : 1;
  db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
    nextActive,
    id
  );
  if (nextActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  res.json({ id, is_active: nextActive });
});

router.delete('/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID user tidak valid.' });
    return;
  }

  const user = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id) as
    | { id: number; username: string; role: 'admin' | 'kasir' }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'User tidak ditemukan.' });
    return;
  }

  if (user.role === 'admin') {
    const otherActiveAdmins = db
      .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?`)
      .get(id) as { count: number };
    if (otherActiveAdmins.count === 0) {
      res.status(400).json({
        error: 'Minimal harus ada 1 akun admin aktif yang tersisa. Buat akun admin baru terlebih dahulu.',
      });
      return;
    }
  }

  db.transaction(() => {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  })();

  res.json({ ok: true, id, deletedSelf: id === req.user!.id });
});

export default router;
