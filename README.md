# Pojok Laundry Mbak Yun

Aplikasi kasir dan operasional laundry rumahan. Frontend React + TypeScript + Vite menyediakan dua backend dengan kontrak API dan skema data yang sama:

- **Lokal/offline:** Express + SQLite (`server.ts`, `server/`).
- **Online:** Cloudflare Pages Functions + D1 + R2 (`functions/`, `migrations/`).

Database online dibuat baru/kosong. Data SQLite lokal tidak otomatis disalin ke D1.

## Isi fitur

- Login dan akun admin/kasir.
- Dashboard, KPI, grafik 14 hari dan 6 bulan, transaksi terbaru, pesanan prioritas, dan peringatan keterlambatan.
- Kasir, transaksi, status pesanan, pelanggan, layanan, pembayaran, pengeluaran, laporan, dan pengaturan usaha.
- Cetak invoice, ekspor laporan, PWA, dan indikator koneksi.
- Mode lokal menggunakan SQLite dan penyimpanan file lokal.
- Mode Cloudflare menggunakan D1 untuk data relasional dan R2 untuk logo/bukti pengeluaran.

## Struktur proyek

```text
functions/                 Cloudflare Pages Functions API
functions/_lib/            D1 schema, auth, validation, R2, route handlers
migrations/0001_init.sql   Skema dan data awal D1
server/                    Express routes, middleware, SQLite
src/                       React UI, halaman, komponen, API client, tipe data
public/                    Ikon dan aset statis
server.ts                  Entry point mode lokal
wrangler.toml              Konfigurasi Pages output dan R2 binding
```

## Persyaratan

- Node.js 22 LTS atau versi Node yang didukung Vite 8.
- npm 10 atau lebih baru.
- Akun Cloudflare dan GitHub untuk deployment online.

## 1. Jalankan lokal (offline)

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`. Mode lokal memakai SQLite di `data/pojok_laundry.db`; folder `data/` dan `uploads/` dibuat/digunakan lokal dan tidak boleh di-commit. Untuk build frontend:

```bash
npm run build
npm run preview
```

`npm install` membuat `package-lock.json` untuk instalasi npm yang reproducible. Commit file lock tersebut bersama `package.json`. Jika belum ada file lock, jalankan `npm install` sekali di komputer sebelum push; jangan memakai `npm ci` sampai file lock tersedia.

## 2. GitHub

Unggah isi folder proyek ke root repository (jangan membuat satu folder pembungkus tambahan). Pastikan `src/`, `functions/`, `server/`, `migrations/`, `public/`, `package.json`, `vite.config.ts`, dan `wrangler.toml` berada di root. Setelah menjalankan `npm install`, sertakan juga `package-lock.json` yang dihasilkan.

Jangan unggah `.env`, `data/`, `uploads/`, `node_modules/`, atau `dist/`. `.gitignore` sudah mengecualikan item-item tersebut.

## 3. Buat database D1

1. Cloudflare Dashboard → **Storage & Databases → D1** → Create database.
2. Gunakan nama database yang sudah dipilih untuk proyek: **`pojoklaundry-db`**.
3. Di Pages project `pojok-laundry-mbak-yun`, buka **Settings → Bindings**.
4. Tambahkan D1 database binding dengan Variable name persis **`DB`**, lalu pilih `pojoklaundry-db`.
5. Terapkan untuk Production; tambahkan juga untuk Preview bila Preview deployment akan dipakai.
6. Simpan lalu redeploy.

### Inisialisasi skema D1

Pada request API pertama, `ensureD1Initialized()` memeriksa tabel `app_meta`. Jika database masih kosong, aplikasi membuat skema lengkap dan data awal (pengaturan usaha dan layanan default) secara otomatis.

Alternatifnya, pada database yang benar-benar baru, jalankan seluruh `migrations/0001_init.sql` satu kali melalui D1 Console. **Pilih salah satu cara; jangan menjalankan migration ulang pada database yang sudah berisi data.** Inisialisasi otomatis bukan mekanisme migrasi versi skema untuk database produksi yang sudah berjalan.

## 4. Buat bucket R2

1. Cloudflare Dashboard → **R2 Object Storage** → Create bucket.
2. Nama bucket harus **`pojok-laundry-files`**.
3. Pages project → **Settings → Bindings** → Add R2 bucket.
4. Variable name persis **`BUCKET`**, pilih bucket `pojok-laundry-files`, simpan untuk Production (dan Preview jika diperlukan).
5. Redeploy Pages.

`wrangler.toml` sudah mendeklarasikan binding R2:

```toml
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "pojok-laundry-files"
```

Bucket harus tetap **private**. Jangan aktifkan akses publik untuk seluruh bucket. Endpoint aplikasi mengatur pembacaan file logo dan bukti pengeluaran melalui backend; bukti pengeluaran memerlukan sesi login.

## 5. Deploy ke Cloudflare Pages

Hubungkan repository GitHub ke **Workers & Pages → Create application → Pages → Connect to Git**. Gunakan konfigurasi:

| Pengaturan | Nilai |
|---|---|
| Root directory | `/` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Production branch | branch utama repository (umumnya `main`) |

Untuk Git integration Pages, biarkan Pages mengelola publikasi folder `dist`. Jangan menggunakan `wrangler deploy` untuk project Pages dan jangan menambahkan deploy command manual `npx wrangler pages deploy dist` pada build Git integration.

## 6. Secret sesi

Pages project → **Settings → Variables and Secrets**. Tambahkan:

- Name: `SESSION_SECRET`
- Value: string acak rahasia minimal 32 karakter.
- Environment: Production (dan Preview jika diperlukan).

Simpan sebagai secret, bukan variable frontend. Jangan commit `.env` atau token Cloudflare ke GitHub. Mengganti secret dapat membatalkan sesi login aktif.

## 7. Tes setelah deployment

Buka endpoint:

```text
https://NAMA-PROJECT.pages.dev/api/health
```

Respons yang diharapkan memuat `ok: true` dan `d1_bound: true`. Jika `d1_bound` false, periksa binding `DB` pada environment yang sedang diuji. Setelah itu buka aplikasi. Pada D1 kosong, buat akun admin pertama melalui alur setup awal, lalu login.

Uji secara berurutan:

1. Login/logout.
2. Dashboard dan seluruh KPI/grafik.
3. Tambah pelanggan dan layanan.
4. Buat transaksi dan cetak invoice.
5. Tambah pembayaran dan ubah status pesanan.
6. Tambah pengeluaran dan unggah bukti.
7. Laporan dan pengaturan usaha.

Jangan menganggap build sukses sebagai bukti bahwa semua endpoint dan binding runtime sudah benar.

## 8. Kontrak dashboard

`src/types/index.ts` mendefinisikan `DashboardData`. Backend lokal `server/routes/dashboard.ts` dan Cloudflare `functions/_lib/routes/catalog.ts` harus mengembalikan bentuk yang sama:

- `summary`
- `daily_chart` (14 hari: `date`, `revenue`, `order_count`)
- `monthly_chart` (6 bulan: `month`, `revenue`, `order_count`)
- `recent_transactions`
- `urgent_orders`
- `overdue_orders`

Status pesanan yang valid mengikuti CHECK constraint di skema: `Menunggu`, `Diproses`, `Dicuci`, `Dikeringkan`, `Disetrika`, `Siap Diambil`, `Sudah Diambil`, `Dibatalkan`. Query dashboard menggunakan status dan nama kolom dari skema transaksi yang sama. Perhitungan tanggal Cloudflare menggunakan WIB (UTC+7), selaras dengan data yang ditulis dalam waktu WIB.

## 9. Data, privasi, dan backup

- SQLite lokal dan D1 online adalah dua database terpisah; tidak ada sinkronisasi otomatis.
- Jangan memasukkan database, bukti pembayaran/pengeluaran, data pelanggan, atau secret ke repository publik.
- Simpan backup sebelum perubahan database atau deployment yang mengubah skema.
- R2 bucket bersifat private; jangan mengubahnya menjadi public hanya untuk mengatasi masalah gambar.
- Periksa kuota dan ketentuan paket Cloudflare yang berlaku di dashboard; layanan gratis tetap memiliki batas penggunaan.

## 10. Troubleshooting

**`Database Cloudflare D1 (binding 'DB') belum terhubung`**  
Pastikan Pages binding Variable name adalah `DB`, memilih database `pojoklaundry-db`, diterapkan pada environment yang tepat, lalu redeploy.

**`BUCKET` tidak tersedia / upload gagal**  
Periksa R2 binding bernama `BUCKET`, bucket `pojok-laundry-files`, environment Production/Preview, lalu redeploy.

**Dashboard gagal memuat / properti `summary` undefined**  
Periksa respons `/api/dashboard` pada Network. Respons harus memiliki `summary`, `daily_chart`, `monthly_chart`, `recent_transactions`, `urgent_orders`, dan `overdue_orders`. Jangan hanya mengganti nama satu properti; seluruh kontrak harus cocok dengan `DashboardData`.

**Build gagal**  
Periksa error terakhir pada build log. Warning ukuran bundle tidak otomatis berarti build gagal. Jalankan `npm install`, `npm run lint`, dan `npm run build` secara lokal untuk menemukan error TypeScript/build.

**Admin tidak bisa login setelah mengganti `SESSION_SECRET`**  
Sesi lama tidak berlaku; login ulang. Jangan menghapus tabel users atau database sebagai langkah pemecahan masalah.

## File yang tidak boleh dipublikasikan

- `.env` dan file rahasia.
- `data/*.db`, backup berisi data operasional.
- `uploads/` berisi file privat.
- `node_modules/`, `dist/`, dan log lokal.
