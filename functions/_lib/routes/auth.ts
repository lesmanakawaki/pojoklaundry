import { createSession, extractBearerToken, hashPassword, verifyPassword } from '../auth.ts';
import { AuthUser, D1Database, Env, jsonResponse } from '../types.ts';
import { cleanString } from '../validation.ts';

export async function handleAuthRoutes(
  method: string,
  segments: string[],
  request: Request,
  db: D1Database,
  env: Env,
  currentUser: AuthUser | null
): Promise<Response | null> {
  // segments after /api/auth
  const sub = segments[0] || '';

  // GET /api/auth/status
  if (method === 'GET' && sub === 'status' && segments.length === 1) {
    const countRow = await db.prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
    const initialized = Number(countRow?.count ?? 0) > 0;
    return jsonResponse({ initialized, user: currentUser });
  }

  // POST /api/auth/setup
  if (method === 'POST' && sub === 'setup' && segments.length === 1) {
    const countRow = await db.prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
    if (Number(countRow?.count ?? 0) > 0) {
      return jsonResponse({ error: 'Akun admin awal sudah dibuat. Silakan login.' }, 409);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const username = cleanString(body?.username, 50).toLowerCase();
    const fullName = cleanString(body?.full_name, 100);
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
      return jsonResponse(
        { error: 'Username harus 3-30 karakter (huruf, angka, titik, atau underscore).' },
        400
      );
    }
    if (fullName.length < 2) {
      return jsonResponse({ error: 'Nama lengkap minimal 2 karakter.' }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: 'Password minimal 6 karakter.' }, 400);
    }

    const passwordHash = await hashPassword(password);
    const result = await db
      .prepare('INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES (?, ?, ?, ?, 1)')
      .bind(username, fullName, 'admin', passwordHash)
      .run();

    const userId = Number(result.meta.last_row_id);
    const token = await createSession(db, env, userId);

    return jsonResponse(
      {
        token,
        user: {
          id: userId,
          username,
          full_name: fullName,
          role: 'admin',
        },
      },
      201
    );
  }

  // POST /api/auth/login
  if (method === 'POST' && sub === 'login' && segments.length === 1) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const username = cleanString(body?.username, 50).toLowerCase();
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      return jsonResponse({ error: 'Username dan password wajib diisi.' }, 400);
    }

    const user = await db
      .prepare('SELECT id, username, full_name, role, password_hash, is_active FROM users WHERE username = ?')
      .bind(username)
      .first<{
        id: number;
        username: string;
        full_name: string;
        role: 'admin' | 'kasir';
        password_hash: string;
        is_active: number;
      }>();

    const ok = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user || !ok) {
      return jsonResponse({ error: 'Username atau password salah.' }, 401);
    }
    if (user.is_active !== 1) {
      return jsonResponse({ error: 'Akun ini telah dinonaktifkan oleh admin.' }, 403);
    }

    const token = await createSession(db, env, user.id);
    return jsonResponse({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
      },
    });
  }

  // POST /api/auth/logout
  if (method === 'POST' && sub === 'logout' && segments.length === 1) {
    const token = extractBearerToken(request);
    if (token) {
      const dotIdx = token.lastIndexOf('.');
      const sessionId = dotIdx > 0 ? token.slice(0, dotIdx) : '';
      if (sessionId) {
        await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
      }
    }
    return jsonResponse({ ok: true });
  }

  // Protected auth endpoints below
  if (!currentUser) {
    return jsonResponse({ error: 'Sesi login tidak valid atau telah berakhir. Silakan login kembali.' }, 401);
  }

  // POST /api/auth/change-password
  if (method === 'POST' && sub === 'change-password' && segments.length === 1) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const currentPassword = typeof body?.current_password === 'string' ? body.current_password : '';
    const newPassword = typeof body?.new_password === 'string' ? body.new_password : '';

    if (!currentPassword || newPassword.length < 6) {
      return jsonResponse({ error: 'Password baru minimal 6 karakter.' }, 400);
    }

    const user = await db
      .prepare('SELECT id, password_hash FROM users WHERE id = ?')
      .bind(currentUser.id)
      .first<{ id: number; password_hash: string }>();

    if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
      return jsonResponse({ error: 'Password saat ini salah.' }, 400);
    }

    const nextHash = await hashPassword(newPassword);
    await db
      .prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now', '+7 hours') WHERE id = ?`)
      .bind(nextHash, currentUser.id)
      .run();

    return jsonResponse({ ok: true });
  }

  // Admin-only user management endpoints
  if (sub === 'users') {
    if (currentUser.role !== 'admin') {
      return jsonResponse({ error: 'Akses ditolak. Fitur ini khusus Admin.' }, 403);
    }

    // GET /api/auth/users
    if (method === 'GET' && segments.length === 1) {
      const res = await db
        .prepare('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC')
        .all();
      return jsonResponse({ users: res.results });
    }

    // POST /api/auth/users
    if (method === 'POST' && segments.length === 1) {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const username = cleanString(body?.username, 50).toLowerCase();
      const fullName = cleanString(body?.full_name, 100);
      const role = body?.role === 'admin' ? 'admin' : 'kasir';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
        return jsonResponse({ error: 'Username harus 3-30 karakter valid.' }, 400);
      }
      if (fullName.length < 2) {
        return jsonResponse({ error: 'Nama lengkap minimal 2 karakter.' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'Password minimal 6 karakter.' }, 400);
      }

      const exists = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
      if (exists) {
        return jsonResponse({ error: 'Username sudah digunakan.' }, 409);
      }

      const passwordHash = await hashPassword(password);
      const result = await db
        .prepare('INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES (?, ?, ?, ?, 1)')
        .bind(username, fullName, role, passwordHash)
        .run();

      return jsonResponse(
        {
          user: {
            id: Number(result.meta.last_row_id),
            username,
            full_name: fullName,
            role,
            is_active: 1,
          },
        },
        201
      );
    }

    // PATCH /api/auth/users/:id/toggle
    if (method === 'PATCH' && segments.length === 3 && segments[2] === 'toggle') {
      const userId = Number(segments[1]);
      if (!Number.isInteger(userId)) {
        return jsonResponse({ error: 'ID pengguna tidak valid.' }, 400);
      }
      if (userId === currentUser.id) {
        return jsonResponse({ error: 'Tidak dapat menonaktifkan akun yang sedang dipakai.' }, 400);
      }

      const user = await db
        .prepare('SELECT id, role, is_active FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: number; role: string; is_active: number }>();

      if (!user) {
        return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
      }

      const nextActive = user.is_active === 1 ? 0 : 1;
      if (user.role === 'admin' && nextActive === 0) {
        const activeAdmins = await db
          .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1`)
          .first<{ count: number }>();
        if (Number(activeAdmins?.count ?? 0) <= 1) {
          return jsonResponse({ error: 'Minimal harus ada 1 akun Admin yang aktif.' }, 400);
        }
      }

      await db
        .prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now', '+7 hours') WHERE id = ?`)
        .bind(nextActive, userId)
        .run();

      if (nextActive === 0) {
        await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
      }

      return jsonResponse({ id: userId, is_active: nextActive });
    }

    // DELETE /api/auth/users/:id
    if (method === 'DELETE' && segments.length === 2) {
      const userId = Number(segments[1]);
      if (!Number.isInteger(userId)) {
        return jsonResponse({ error: 'ID pengguna tidak valid.' }, 400);
      }

      const target = await db
        .prepare('SELECT id, role, is_active FROM users WHERE id = ?')
        .bind(userId)
        .first<{ id: number; role: string; is_active: number }>();

      if (!target) {
        return jsonResponse({ error: 'Pengguna tidak ditemukan.' }, 404);
      }

      if (target.role === 'admin' && target.is_active === 1) {
        const activeAdmins = await db
          .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1`)
          .first<{ count: number }>();
        if (Number(activeAdmins?.count ?? 0) <= 1) {
          return jsonResponse(
            {
              error:
                'Tidak dapat menghapus satu-satunya Admin yang aktif. Tambahkan admin lain terlebih dahulu jika ingin menghapus akun ini.',
            },
            400
          );
        }
      }

      await db.batch([
        db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
        db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
      ]);

      return jsonResponse({ ok: true, id: userId, deletedSelf: userId === currentUser.id });
    }
  }

  return null;
}
