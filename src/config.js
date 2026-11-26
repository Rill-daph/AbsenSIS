import fs from 'node:fs';
import path from 'node:path';

/** Memuat berkas .env sederhana (tanpa dependensi). Tidak menimpa variabel yang sudah ada. */
export function muatDotEnv(file = '.env') {
  const p = path.resolve(file);
  if (!fs.existsSync(p)) return;
  for (const baris of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(baris);
    if (!m || baris.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

export const BATAS_MAKS_BERKAS = 2097152; // sesuai CHECK ck_surat_ukuran

export function muatKonfigurasi(env = process.env) {
  const produksi = env.NODE_ENV === 'production';
  const batas = Number(env.MAX_UPLOAD_BYTES || BATAS_MAKS_BERKAS);
  return {
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    authSecret: env.AUTH_SECRET,
    storageDir: env.STORAGE_DIR || './storage',
    maxUploadBytes: Math.min(Number.isFinite(batas) && batas > 0 ? batas : BATAS_MAKS_BERKAS, BATAS_MAKS_BERKAS),
    sessionHours: Number(env.SESSION_HOURS || 8),
    cookieSecure: env.COOKIE_SECURE !== undefined ? env.COOKIE_SECURE === 'true' : produksi,
    trustProxy: env.TRUST_PROXY === 'true',
  };
}

export function validasiKonfigurasi(cfg) {
  const galat = [];
  if (!cfg.databaseUrl) galat.push('DATABASE_URL belum diisi');
  if (!cfg.authSecret || cfg.authSecret.length < 32) galat.push('AUTH_SECRET wajib diisi, minimal 32 karakter');
  if (galat.length) throw new Error('Konfigurasi tidak lengkap:\n - ' + galat.join('\n - '));
}
