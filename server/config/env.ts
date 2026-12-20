import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const ROOT_DIR = process.cwd();

export const env = {
  PORT: Number(process.env.PORT || 3000),
  NODE_ENV: process.env.NODE_ENV || 'development',
  DB_PATH: path.resolve(ROOT_DIR, process.env.DB_PATH || './data/pojok_laundry.db'),
  UPLOAD_DIR: path.resolve(ROOT_DIR, './uploads'),
  SESSION_SECRET: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  ADMIN_PASSCODE: (process.env.ADMIN_PASSCODE || '').trim(),
};

// Ensure required runtime directories exist
fs.mkdirSync(path.dirname(env.DB_PATH), { recursive: true });
fs.mkdirSync(path.join(env.UPLOAD_DIR, 'logos'), { recursive: true });
fs.mkdirSync(path.join(env.UPLOAD_DIR, 'receipts'), { recursive: true });
