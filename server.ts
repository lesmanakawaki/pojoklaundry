import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { env } from './server/config/env.ts';
import { getDb } from './server/db/database.ts';
import authRoutes from './server/routes/auth.ts';
import customerRoutes from './server/routes/customers.ts';
import dashboardRoutes from './server/routes/dashboard.ts';
import expenseRoutes from './server/routes/expenses.ts';
import paymentRoutes from './server/routes/payments.ts';
import reportRoutes from './server/routes/reports.ts';
import serviceRoutes from './server/routes/services.ts';
import settingsRoutes from './server/routes/settings.ts';
import transactionRoutes from './server/routes/transactions.ts';

async function startServer() {
  // Initialize SQLite database and schema immediately on boot
  getDb();

  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);

  // Body parsing with generous limit for base64 image/backup payloads
  app.use(express.json({ limit: '60mb' }));
  app.use(express.urlencoded({ extended: true, limit: '60mb' }));

  // Safe uploaded image serving with strict path confinement
  app.get('/uploads/:folder/:filename', (req, res) => {
    const folder = req.params.folder;
    const filename = req.params.filename;
    if (folder !== 'logos' && folder !== 'receipts') {
      res.status(404).end();
      return;
    }
    if (!/^[A-Za-z0-9_.-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
      res.status(400).end();
      return;
    }
    const targetDir = path.resolve(env.UPLOAD_DIR, folder);
    const fullPath = path.resolve(targetDir, filename);
    if (!fullPath.startsWith(targetDir + path.sep) || !fs.existsSync(fullPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(fullPath);
  });

  // Mount REST API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/services', serviceRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/expenses', expenseRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/settings', settingsRoutes);

  // Catch-all for unknown /api/* endpoints
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const isProd = env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (/\.(ico|png|svg|jpg|jpeg|webp|webmanifest|js|css|map)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json({
        id: '/',
        name: 'Pojok Laundry Mbak Yun',
        short_name: 'PojokLaundry',
        description: 'Aplikasi kasir dan manajemen operasional laundry rumahan Pojok Laundry Mbak Yun.',
        theme_color: '#0284c7',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: { server: httpServer }, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(env.PORT, '0.0.0.0', () => {
    console.log(`Pojok Laundry Mbak Yun server running on http://0.0.0.0:${env.PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
