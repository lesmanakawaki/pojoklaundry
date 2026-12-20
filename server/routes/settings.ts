import { zipSync } from 'fflate';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { env } from '../config/env.ts';
import { createBackupFile, getDb, reopenDb, validateBackupDatabase } from '../db/database.ts';
import { requireAdmin, requireAuth } from '../middleware/auth.ts';
import { cleanString, saveBase64Image } from '../utils/validation.ts';

const router = Router();

// Public settings subset for login/brand header
router.get('/public', (_req, res) => {
  const db = getDb();
  const settings = db
    .prepare('SELECT business_name, tagline, logo_path FROM business_settings WHERE id = 1')
    .get();
  res.json({ settings });
});

router.use(requireAuth);

router.get('/', (_req, res) => {
  const db = getDb();
  const settings = db.prepare('SELECT * FROM business_settings WHERE id = 1').get();
  res.json({ settings });
});

router.put('/', requireAdmin, (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM business_settings WHERE id = 1').get() as
    | { logo_path: string | null }
    | undefined;

  const businessName = cleanString(req.body?.business_name, 120) || 'Pojok Laundry Mbak Yun';
  const tagline = cleanString(req.body?.tagline, 150) || 'Bersih, Wangi, Harga Bersahabat';
  const address = cleanString(req.body?.address, 300);
  const whatsapp = cleanString(req.body?.whatsapp, 30);
  const description = cleanString(req.body?.description, 500);
  const operatingHours = cleanString(req.body?.operating_hours, 120);
  const invoicePrefix =
    cleanString(req.body?.invoice_prefix, 12)
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase() || 'PLMY';
  const dateFormat = cleanString(req.body?.date_format, 30) || 'dd MMM yyyy';
  const currencyCode = cleanString(req.body?.currency_code, 10) || 'IDR';
  const defaultPaperSize = ['58mm', '80mm', 'A5'].includes(req.body?.default_paper_size)
    ? req.body.default_paper_size
    : '80mm';
  const invoiceFooterNote = cleanString(req.body?.invoice_footer_note, 300);

  let logoPath = req.body?.remove_logo === true ? null : existing?.logo_path ?? null;
  if (typeof req.body?.logo_image === 'string' && req.body.logo_image.length > 0) {
    const saved = saveBase64Image(req.body.logo_image, 'logos');
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    logoPath = saved.relativePath;
  }

  db.prepare(
    `UPDATE business_settings
     SET business_name = ?, tagline = ?, logo_path = ?, address = ?, whatsapp = ?,
         description = ?, operating_hours = ?, invoice_prefix = ?, date_format = ?,
         currency_code = ?, default_paper_size = ?, invoice_footer_note = ?,
         updated_at = datetime('now', 'localtime')
     WHERE id = 1`
  ).run(
    businessName,
    tagline,
    logoPath,
    address,
    whatsapp,
    description,
    operatingHours,
    invoicePrefix,
    dateFormat,
    currencyCode,
    defaultPaperSize,
    invoiceFooterNote
  );

  const updated = db.prepare('SELECT * FROM business_settings WHERE id = 1').get();
  res.json({ settings: updated });
});

router.get('/backup', requireAdmin, async (_req, res) => {
  const tempPath = path.resolve(path.dirname(env.DB_PATH), `backup_${Date.now()}.db`);
  try {
    await createBackupFile(tempPath);
    const stamp = new Date().toISOString().slice(0, 10);
    res.download(tempPath, `pojok-laundry-backup-${stamp}.db`, () => {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    });
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuat file backup database.',
    });
  }
});

router.post('/restore', requireAdmin, (req, res) => {
  const base64Db = typeof req.body?.database_base64 === 'string' ? req.body.database_base64 : '';
  if (!base64Db) {
    res.status(400).json({ error: 'File backup database wajib dipilih.' });
    return;
  }

  const cleaned = base64Db.includes(',') ? base64Db.split(',').pop() || '' : base64Db;
  const buffer = Buffer.from(cleaned, 'base64');

  // Verify SQLite magic header: "SQLite format 3\0"
  if (buffer.length < 100 || buffer.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0') {
    res.status(400).json({ error: 'File yang diunggah bukan file database SQLite yang valid.' });
    return;
  }
  if (buffer.length > 50 * 1024 * 1024) {
    res.status(400).json({ error: 'Ukuran file database maksimal 50 MB.' });
    return;
  }

  const tempPath = path.resolve(path.dirname(env.DB_PATH), `restore_candidate_${Date.now()}.db`);
  try {
    fs.writeFileSync(tempPath, buffer);
    if (!validateBackupDatabase(tempPath)) {
      fs.unlinkSync(tempPath);
      res.status(400).json({ error: 'Struktur database backup tidak cocok atau rusak.' });
      return;
    }

    // Close active connection, swap files cleanly, reopen
    try {
      getDb().close();
    } catch {
      // ignore
    }
    const walPath = `${env.DB_PATH}-wal`;
    const shmPath = `${env.DB_PATH}-shm`;
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

    fs.copyFileSync(tempPath, env.DB_PATH);
    fs.unlinkSync(tempPath);
    reopenDb();

    res.json({ ok: true, message: 'Database berhasil dipulihkan. Silakan login ulang jika diperlukan.' });
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
    reopenDb();
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal memulihkan database.',
    });
  }
});

router.get('/export-source', requireAdmin, (_req, res) => {
  try {
    const rootDir = process.cwd();
    const excludeDirs = new Set(['node_modules', 'dist', 'data', 'uploads', '.git', '.aistudio', 'coverage', 'build']);
    const dbBaseResolved = path.resolve(env.DB_PATH);
    const excludeDbPaths = new Set([dbBaseResolved, `${dbBaseResolved}-wal`, `${dbBaseResolved}-shm`]);
    const filesMap: Record<string, Uint8Array> = {};

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.env') && entry.name !== '.env.example') continue;
        if (
          entry.name.endsWith('.db') ||
          entry.name.endsWith('.sqlite') ||
          entry.name.endsWith('.sqlite3') ||
          entry.name.endsWith('-wal') ||
          entry.name.endsWith('-shm') ||
          entry.name.endsWith('.zip')
        ) {
          continue;
        }
        const fullPath = path.resolve(dir, entry.name);
        if (!fullPath.startsWith(rootDir + path.sep)) continue;
        if (excludeDbPaths.has(fullPath)) continue;
        const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');

        if (entry.isDirectory()) {
          if (!excludeDirs.has(entry.name)) {
            walk(fullPath);
          }
        } else if (entry.isFile()) {
          const data = fs.readFileSync(fullPath);
          if (data.length >= 16 && data.subarray(0, 16).toString('utf8') === 'SQLite format 3\0') {
            continue;
          }
          filesMap[`pojok-laundry-mbak-yun/${relPath}`] = new Uint8Array(data);
        }
      }
    };

    walk(rootDir);
    const zipped = zipSync(filesMap, { level: 6 });
    const stamp = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="pojok-laundry-mbak-yun-source-${stamp}.zip"`);
    res.send(Buffer.from(zipped));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuat arsip ZIP source code.',
    });
  }
});

function buildInstallerWorkflowYaml(): string {
  return `name: Build & Release Windows + Android Installers

on:
  workflow_dispatch:
    inputs:
      release_tag:
        description: 'Tag versi rilis (contoh: v1.0.0). Kosongkan untuk otomatis.'
        required: false
        default: ''
  push:
    branches:
      - main
      - master
    paths:
      - '.github/workflows/build-installers.yml'
      - 'windows-electron/**'
      - 'mobile-capacitor/**'
    tags:
      - 'v*'

permissions:
  contents: read

jobs:
  build-windows-exe:
    runs-on: windows-latest
    defaults:
      run:
        working-directory: windows-electron
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Install dependencies
        run: npm install
      - name: Build Windows Setup EXE
        run: npm run dist:win
      - name: Upload Windows Installer (.exe)
        uses: actions/upload-artifact@v4
        with:
          name: Pojok-Laundry-Windows-Installer
          path: windows-electron/dist/*.exe

  build-android-apk:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: mobile-capacitor
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
      - name: Install Capacitor dependencies
        run: npm install
      - name: Generate Android project & build APK
        run: |
          npx cap add android
          node setup-android-print.mjs
          npx cap sync android
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug
          cp app/build/outputs/apk/debug/app-debug.apk app/build/outputs/apk/debug/Pojok-Laundry-Mbak-Yun.apk
      - name: Upload Android APK
        uses: actions/upload-artifact@v4
        with:
          name: Pojok-Laundry-Android-APK
          path: mobile-capacitor/android/app/build/outputs/apk/debug/Pojok-Laundry-Mbak-Yun.apk

  publish-release:
    needs: [build-windows-exe, build-android-apk]
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - name: Download Windows Installer Artifact
        uses: actions/download-artifact@v4
        with:
          name: Pojok-Laundry-Windows-Installer
          path: release-assets
      - name: Download Android APK Artifact
        uses: actions/download-artifact@v4
        with:
          name: Pojok-Laundry-Android-APK
          path: release-assets
      - name: Publish GitHub Release
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TAG_INPUT: \${{ inputs.release_tag }}
          EVENT_NAME: \${{ github.event_name }}
          REF_NAME: \${{ github.ref_name }}
          RUN_NUMBER: \${{ github.run_number }}
          TARGET_SHA: \${{ github.sha }}
        run: |
          if [ "$EVENT_NAME" = "push" ] && [[ "$REF_NAME" == v* ]]; then
            TAG="$REF_NAME"
          elif [[ "$TAG_INPUT" =~ ^[A-Za-z0-9._-]+$ ]]; then
            TAG="$TAG_INPUT"
          else
            TAG="v1.0.$RUN_NUMBER"
          fi
          gh release delete "$TAG" --yes >/dev/null 2>&1 || true
          gh release create "$TAG" release-assets/* \\
            --target "$TARGET_SHA" \\
            --title "Pojok Laundry Mbak Yun $TAG" \\
            --notes "Installer resmi Windows (.exe) dan Android (.apk) untuk Pojok Laundry Mbak Yun ($TAG)."
`;
}

router.get('/installer-workflow', requireAdmin, (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(buildInstallerWorkflowYaml());
});

router.get('/export-installer-kit', requireAdmin, (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let targetUrl = 'https://pojoklaundry.ai.studio/';
    let targetHost = 'pojoklaundry.ai.studio';

    if (rawUrl) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'Format URL server tidak valid.' });
        return;
      }
      if (parsed.protocol !== 'https:' || /['"\\<>\s]/.test(parsed.href)) {
        res.status(400).json({ error: 'URL server harus menggunakan HTTPS yang valid.' });
        return;
      }
      targetUrl = parsed.origin + '/';
      targetHost = parsed.hostname;
    }

    const rootDir = process.cwd();
    const readAsset = (relPath: string): Uint8Array => {
      const resolved = path.resolve(rootDir, relPath);
      if (!resolved.startsWith(rootDir + path.sep) || !fs.existsSync(resolved)) {
        throw new Error(`Aset ikon tidak ditemukan: ${relPath}`);
      }
      return new Uint8Array(fs.readFileSync(resolved));
    };

    const iconPng = readAsset('public/pwa-512x512.png');
    const iconIco = fs.existsSync(path.resolve(rootDir, 'public/app-icon.ico'))
      ? readAsset('public/app-icon.ico')
      : iconPng;

    const enc = new TextEncoder();
    const putText = (content: string) => enc.encode(content);

    const readme = `# Paket Installer Multi-Platform — Pojok Laundry Mbak Yun

Target Server Aplikasi: **${targetUrl}**

Paket ini berisi proyek pembungkus siap kompilasi untuk:
1. **Windows (\`.exe\` NSIS Installer)** -> folder \`windows-electron/\`
2. **Android (\`.apk\`) & iOS (\`.ipa\` / proyek Xcode)** -> folder \`mobile-capacitor/\`
3. **Build Otomatis di Cloud (GitHub Actions)** -> folder \`.github/workflows/build-installers.yml\`

> **Penting:** Pastikan aplikasi di ${targetUrl} sudah dalam status **Published** dan dapat diakses melalui browser sebelum menjalankan atau mem-build installer.

---

## Opsi A — Terbitkan & Build Otomatis lewat GitHub Releases (Tanpa Android Studio / Build Tools)
1. Buat repository baru di GitHub (Public atau Private).
2. Ekstrak isi file \`.zip\` ini lalu unggah seluruh isi folder \`pojok-laundry-installer-kit/\` (\`windows-electron/\`, \`mobile-capacitor/\`, \`.github/\`, \`README.md\`) ke **root** repository tersebut (jangan masukkan di dalam subfolder).
3. **Jika menu Actions belum muncul:** saat upload lewat web browser, GitHub sering melewati folder tersembunyi \`.github/\`. Solusinya:
   - Di halaman repository GitHub, klik tab **Actions** -> pilih **set up a workflow yourself**.
   - Ubah nama file menjadi \`build-installers.yml\`, lalu salin seluruh isi file \`GITHUB_WORKFLOW_COPY.yml\` ke editor dan klik **Commit changes**.
   - Build & publikasi ke menu **Releases** akan langsung berjalan otomatis dalam 3–5 menit!
4. Setelah selesai, buka menu **Releases** di sisi kanan halaman repository GitHub Anda. File berikut siap diunduh:
   - **Installer Windows (\`.exe\`)**: \`Pojok Laundry Mbak Yun Setup 1.0.0.exe\`
   - **Installer Android (\`.apk\`)**: \`Pojok-Laundry-Mbak-Yun.apk\` (sudah dilengkapi jembatan cetak native Android PrintManager & buka/simpan PDF).

*(Keduanya juga tersedia di bagian **Artifacts** pada halaman hasil Actions run.)*

---

## Opsi B — Kompilasi Lokal per Platform

### 1. Windows (\`.exe\` Installer) — Dijalankan di PC Windows (Node.js v20+)
\`\`\`bash
cd windows-electron
npm install
npm run dist:win
\`\`\`
Hasil installer: \`windows-electron/dist/Pojok Laundry Mbak Yun Setup 1.0.0.exe\`

### 2. Android (\`.apk\`) — Dijalankan di PC dengan Node.js + Android Studio
\`\`\`bash
cd mobile-capacitor
npm install
npm run init:android
npm run sync
npx cap open android
\`\`\`
Di Android Studio: klik menu **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
*(Catatan: Jika build lewat PowerShell gagal karena \`JAVA_HOME is not set\`, gunakan menu Build di Android Studio atau pakai Opsi A GitHub Actions agar otomatis tanpa setup JDK.)*

### 3. iOS (\`.ipa\`) — Wajib Dijalankan di Mac dengan Xcode + Akun Apple Developer
\`\`\`bash
cd mobile-capacitor
npm install
npm run init:ios
npx cap sync ios
npx cap open ios
\`\`\`
Di Xcode: pilih **Signing & Capabilities** (masukkan Team Apple Developer Anda), lalu klik **Product -> Archive -> Distribute App**.
`;

    const winPkg = JSON.stringify(
      {
        name: 'pojok-laundry-mbak-yun-desktop',
        version: '1.0.0',
        description: 'Aplikasi Kasir & Manajemen Operasional Pojok Laundry Mbak Yun untuk Windows',
        main: 'main.js',
        author: 'Pojok Laundry Mbak Yun',
        license: 'MIT',
        scripts: {
          start: 'electron .',
          'dist:win': 'electron-builder --win nsis',
        },
        devDependencies: {
          electron: '^35.1.5',
          'electron-builder': '^26.0.12',
        },
        build: {
          appId: 'id.pojoklaundry.mbakyun.desktop',
          productName: 'Pojok Laundry Mbak Yun',
          directories: { output: 'dist' },
          files: ['main.js', 'preload.js', 'offline.html', 'assets/**/*'],
          win: {
            target: [{ target: 'nsis', arch: ['x64'] }],
            icon: 'assets/icon.ico',
          },
          nsis: {
            oneClick: false,
            perMachine: false,
            allowToChangeInstallationDirectory: true,
            createDesktopShortcut: true,
            createStartMenuShortcut: true,
            shortcutName: 'Pojok Laundry Mbak Yun',
          },
        },
      },
      null,
      2
    );

    const winPreload = `const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopPrint', () => ipcRenderer.invoke('desktop:print'));
`;

    const winMain = `const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_URL = ${JSON.stringify(targetUrl)};
const ALLOWED_HOSTS = new Set([${JSON.stringify(targetHost)}]);

function isAllowedAppUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return (
      ALLOWED_HOSTS.has(parsed.hostname) ||
      parsed.hostname.endsWith('.pages.dev') ||
      parsed.hostname.endsWith('.ai.studio') ||
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function printWindow(win) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) {
      resolve({ ok: false, reason: 'window-closed' });
      return;
    }
    win.webContents.print(
      { silent: false, printBackground: true },
      async (success, failureReason) => {
        if (success) {
          resolve({ ok: true });
          return;
        }
        if (failureReason === 'cancelled') {
          resolve({ ok: false, reason: 'cancelled' });
          return;
        }
        // Fallback: render current print layout to PDF & open in Windows viewer
        try {
          const pdfBuffer = await win.webContents.printToPDF({ printBackground: true });
          const pdfPath = path.join(app.getPath('temp'), 'pojok-laundry-print-' + Date.now() + '.pdf');
          fs.writeFileSync(pdfPath, pdfBuffer);
          const openErr = await shell.openPath(pdfPath);
          if (!openErr) {
            resolve({ ok: true, fallback: 'pdf' });
            return;
          }
        } catch {
          // Fall through to renderer PDF download fallback
        }
        resolve({ ok: false, reason: failureReason || 'print-failed' });
      }
    );
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'Pojok Laundry Mbak Yun',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);

  win.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && input.key.toLowerCase() === 'p' && input.type === 'keyDown') {
      event.preventDefault();
      void printWindow(win);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppUrl(url)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  });

  win.webContents.on('did-fail-load', () => {
    win.loadFile(path.join(__dirname, 'offline.html'));
  });

  win.loadURL(APP_URL);
  return win;
}

ipcMain.handle('desktop:print', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const topUrl = win && !win.isDestroyed() ? win.webContents.getURL() : '';
  const frameUrl = event.senderFrame?.url || '';
  const frameAllowed = frameUrl === '' || frameUrl === 'about:blank' || isAllowedAppUrl(frameUrl);
  if (!isAllowedAppUrl(topUrl) || !frameAllowed) {
    return { ok: false, reason: 'unauthorized-origin' };
  }
  return printWindow(win);
});

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
`;

    const winOffline = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Koneksi Terputus — Pojok Laundry Mbak Yun</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 420px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; text-align: center; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0 0 20px; line-height: 1.5; }
    button { background: #0284c7; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Tidak Dapat Terhubung ke Server</h1>
    <p>Pastikan koneksi internet aktif dan server aplikasi sudah dipublikasikan.</p>
    <button onclick="window.location.href=${JSON.stringify(targetUrl)}">Coba Hubungkan Ulang</button>
  </div>
</body>
</html>
`;

    const capPkg = JSON.stringify(
      {
        name: 'pojok-laundry-mbak-yun-mobile',
        version: '1.0.0',
        description: 'Wrapper Android & iOS untuk Pojok Laundry Mbak Yun',
        private: true,
        scripts: {
          'init:android': 'npx cap add android && node setup-android-print.mjs',
          'init:ios': 'npx cap add ios',
          sync: 'npx cap sync && node setup-android-print.mjs',
        },
        dependencies: {
          '@capacitor/android': '^7.2.0',
          '@capacitor/core': '^7.2.0',
          '@capacitor/ios': '^7.2.0',
        },
        devDependencies: {
          '@capacitor/cli': '^7.2.0',
        },
      },
      null,
      2
    );

    const capConfig = JSON.stringify(
      {
        appId: 'id.pojoklaundry.mbakyun',
        appName: 'Pojok Laundry Mbak Yun',
        webDir: 'www',
        server: {
          url: targetUrl,
          cleartext: false,
          allowNavigation: [targetHost, '*.pages.dev', '*.ai.studio', '*.run.app', '*.googleusercontent.com'],
        },
        android: { allowMixedContent: false },
        ios: { contentInset: 'automatic' },
      },
      null,
      2
    );

    const capPrintSetup = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ALLOWED_HOST = ${JSON.stringify(targetHost.toLowerCase())};

const mainActivityPath = path.join(
  __dirname,
  'android/app/src/main/java/id/pojoklaundry/mbakyun/MainActivity.java'
);

if (fs.existsSync(path.dirname(mainActivityPath))) {
  const javaSource = [
    'package id.pojoklaundry.mbakyun;',
    '',
    'import android.content.ActivityNotFoundException;',
    'import android.content.ClipData;',
    'import android.content.Context;',
    'import android.content.Intent;',
    'import android.net.Uri;',
    'import android.os.Bundle;',
    'import android.print.PrintAttributes;',
    'import android.print.PrintDocumentAdapter;',
    'import android.print.PrintManager;',
    'import android.util.Base64;',
    'import android.webkit.JavascriptInterface;',
    'import android.webkit.WebView;',
    'import android.widget.Toast;',
    'import androidx.core.content.FileProvider;',
    'import com.getcapacitor.BridgeActivity;',
    'import java.io.File;',
    'import java.io.FileOutputStream;',
    'import java.util.Arrays;',
    'import java.util.HashSet;',
    'import java.util.Locale;',
    'import java.util.Set;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    private static final String ALLOWED_HOST = ' + JSON.stringify(ALLOWED_HOST) + ';',
    '    private static final Set<String> ALLOWED_MIME_TYPES = new HashSet<>(Arrays.asList(',
    '        "application/pdf",',
    '        "text/csv",',
    '        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"',
    '    ));',
    '',
    '    @Override',
    '    public void onCreate(Bundle savedInstanceState) {',
    '        super.onCreate(savedInstanceState);',
    '        if (this.bridge != null && this.bridge.getWebView() != null) {',
    '            this.bridge.getWebView().addJavascriptInterface(new AndroidPrintBridge(), "AndroidPrint");',
    '        }',
    '    }',
    '',
    '    private boolean isAllowedAppUrl(String rawUrl) {',
    '        if (rawUrl == null || rawUrl.isEmpty()) return false;',
    '        try {',
    '            Uri uri = Uri.parse(rawUrl);',
    '            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;',
    '            String host = uri.getHost();',
    '            if (host == null) return false;',
    '            String lower = host.toLowerCase(Locale.ROOT);',
    '            return lower.equals(ALLOWED_HOST)',
    '                || lower.endsWith(".pages.dev")',
    '                || lower.endsWith(".ai.studio")',
    '                || lower.endsWith(".run.app")',
    '                || lower.endsWith(".googleusercontent.com");',
    '        } catch (Exception e) {',
    '            return false;',
    '        }',
    '    }',
    '',
    '    public class AndroidPrintBridge {',
    '        @JavascriptInterface',
    '        public void printPage() {',
    '            runOnUiThread(() -> {',
    '                try {',
    '                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;',
    '                    if (webView == null || !isAllowedAppUrl(webView.getUrl())) {',
    '                        return;',
    '                    }',
    '                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);',
    '                    if (printManager == null) {',
    '                        Toast.makeText(MainActivity.this, "Layanan cetak tidak tersedia di perangkat ini.", Toast.LENGTH_SHORT).show();',
    '                        return;',
    '                    }',
    '                    String jobName = "PojokLaundry-Invoice-" + System.currentTimeMillis();',
    '                    PrintDocumentAdapter printAdapter = webView.createPrintDocumentAdapter(jobName);',
    '                    printManager.print(jobName, printAdapter, new PrintAttributes.Builder().build());',
    '                } catch (Exception e) {',
    '                    Toast.makeText(MainActivity.this, "Gagal membuka dialog cetak: " + e.getMessage(), Toast.LENGTH_LONG).show();',
    '                }',
    '            });',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public void saveFileBase64(final String base64Data, final String fileName, final String mimeType) {',
    '            runOnUiThread(() -> {',
    '                try {',
    '                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;',
    '                    if (webView == null || !isAllowedAppUrl(webView.getUrl())) {',
    '                        return;',
    '                    }',
    '                    if (base64Data == null || base64Data.isEmpty()) return;',
    '                    String safeMime = ALLOWED_MIME_TYPES.contains(mimeType) ? mimeType : "application/pdf";',
    '                    String baseName = fileName != null ? new File(fileName).getName() : "dokumen.pdf";',
    '                    String safeName = baseName.replaceAll("[^A-Za-z0-9._-]", "_");',
    '                    if (safeName.isEmpty() || safeName.startsWith(".")) {',
    '                        safeName = "dokumen.pdf";',
    '                    }',
    '',
    '                    byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);',
    '                    File exportDir = new File(getCacheDir(), "exports");',
    '                    if (!exportDir.exists()) {',
    '                        exportDir.mkdirs();',
    '                    }',
    '                    File outFile = new File(exportDir, safeName);',
    '                    String canonicalDir = exportDir.getCanonicalPath() + File.separator;',
    '                    if (!outFile.getCanonicalPath().startsWith(canonicalDir)) {',
    '                        return;',
    '                    }',
    '',
    '                    try (FileOutputStream fos = new FileOutputStream(outFile)) {',
    '                        fos.write(bytes);',
    '                    }',
    '',
    '                    Uri contentUri = FileProvider.getUriForFile(',
    '                        MainActivity.this,',
    '                        getPackageName() + ".fileprovider",',
    '                        outFile',
    '                    );',
    '',
    '                    Intent viewIntent = new Intent(Intent.ACTION_VIEW);',
    '                    viewIntent.setDataAndType(contentUri, safeMime);',
    '                    viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);',
    '',
    '                    try {',
    '                        startActivity(viewIntent);',
    '                    } catch (ActivityNotFoundException noViewer) {',
    '                        Intent sendIntent = new Intent(Intent.ACTION_SEND);',
    '                        sendIntent.setType(safeMime);',
    '                        sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);',
    '                        sendIntent.setClipData(ClipData.newRawUri(safeName, contentUri));',
    '                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);',
    '                        startActivity(Intent.createChooser(sendIntent, "Simpan atau Bagikan " + safeName));',
    '                    }',
    '                } catch (Exception e) {',
    '                    Toast.makeText(MainActivity.this, "Gagal memproses file: " + e.getMessage(), Toast.LENGTH_LONG).show();',
    '                }',
    '            });',
    '        }',
    '    }',
    '}',
    '',
  ].join('\\n');

  fs.writeFileSync(mainActivityPath, javaSource, 'utf8');
  console.log('Patched AndroidPrint bridge in MainActivity.java');
}

const filePathsXml = path.join(__dirname, 'android/app/src/main/res/xml/file_paths.xml');
if (fs.existsSync(path.dirname(filePathsXml))) {
  if (fs.existsSync(filePathsXml)) {
    let xml = fs.readFileSync(filePathsXml, 'utf8');
    if (!xml.includes('shared_cache') && xml.includes('</paths>')) {
      xml = xml.replace('</paths>', '    <cache-path name="shared_cache" path="." />\\n</paths>');
      fs.writeFileSync(filePathsXml, xml, 'utf8');
      console.log('Updated file_paths.xml with shared_cache root');
    }
  } else {
    const defaultXml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<paths xmlns:android="http://schemas.android.com/apk/res/android">',
      '    <external-path name="my_images" path="images" />',
      '    <cache-path name="shared_cache" path="." />',
      '</paths>',
      '',
    ].join('\\n');
    fs.writeFileSync(filePathsXml, defaultXml, 'utf8');
    console.log('Created file_paths.xml with shared_cache root');
  }
}
`;

    const capWww = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pojok Laundry Mbak Yun</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .box { max-width: 360px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0; }
  </style>
</head>
<body>
  <div class="box">
    <h1>Pojok Laundry Mbak Yun</h1>
    <p>Menghubungkan ke server kasir laundry...</p>
  </div>
</body>
</html>
`;

    const workflowYml = buildInstallerWorkflowYaml();

    const filesMap: Record<string, Uint8Array> = {
      'pojok-laundry-installer-kit/README.md': putText(readme),
      'pojok-laundry-installer-kit/GITHUB_WORKFLOW_COPY.yml': putText(workflowYml),
      'pojok-laundry-installer-kit/windows-electron/package.json': putText(winPkg),
      'pojok-laundry-installer-kit/windows-electron/preload.js': putText(winPreload),
      'pojok-laundry-installer-kit/windows-electron/main.js': putText(winMain),
      'pojok-laundry-installer-kit/windows-electron/offline.html': putText(winOffline),
      'pojok-laundry-installer-kit/windows-electron/assets/icon.ico': iconIco,
      'pojok-laundry-installer-kit/windows-electron/assets/icon.png': iconPng,
      'pojok-laundry-installer-kit/mobile-capacitor/package.json': putText(capPkg),
      'pojok-laundry-installer-kit/mobile-capacitor/capacitor.config.json': putText(capConfig),
      'pojok-laundry-installer-kit/mobile-capacitor/setup-android-print.mjs': putText(capPrintSetup),
      'pojok-laundry-installer-kit/mobile-capacitor/www/index.html': putText(capWww),
      'pojok-laundry-installer-kit/mobile-capacitor/resources/icon.png': iconPng,
      'pojok-laundry-installer-kit/.github/workflows/build-installers.yml': putText(workflowYml),
    };

    const zipped = zipSync(filesMap, { level: 6 });
    const stamp = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="pojok-laundry-installer-kit-${stamp}.zip"`);
    res.send(Buffer.from(zipped));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuat arsip ZIP paket installer.',
    });
  }
});

export default router;
