import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Penyimpanan berkas privat di disk server. Berkas TIDAK pernah disajikan langsung;
 * hanya lewat endpoint terautentikasi GET /api/surat/:id/berkas.
 * Antarmuka (put/get/remove) sengaja sederhana agar mudah diganti S3/R2 bila perlu.
 */
export function buatStorageLokal(akar) {
  const root = path.resolve(akar);
  const abs = (rel) => {
    const penuh = path.resolve(root, rel);
    if (penuh !== root && !penuh.startsWith(root + path.sep)) throw new Error('Path berkas tidak valid');
    return penuh;
  };
  return {
    driver: 'lokal',
    async put(rel, buffer) {
      const penuh = abs(rel);
      await fs.mkdir(path.dirname(penuh), { recursive: true, mode: 0o700 });
      await fs.writeFile(penuh, buffer, { flag: 'wx', mode: 0o600 });
    },
    async get(rel) {
      return fs.readFile(abs(rel));
    },
    async remove(rel) {
      await fs.rm(abs(rel), { force: true });
    },
    async exists(rel) {
      try { await fs.access(abs(rel)); return true; } catch { return false; }
    },
  };
}
