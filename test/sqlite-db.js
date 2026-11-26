// Adapter uji: menjalankan query berpola PostgreSQL ($1) di atas node:sqlite.
// Skema SQLite DITURUNKAN OTOMATIS dari db/schema_postgresql_neon.sql (nama tabel/kolom/constraint sama).
import { DatabaseSync } from 'node:sqlite';

export function skemaSqliteDariPg(teksPg) {
  const batas = teksPg.indexOf('-- DATA AWAL WAJIB');
  let s = teksPg.slice(0, batas);
  s = s.replace(/^\s*BEGIN;\s*$/m, '');
  s = s.replace(/INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY/g, 'INTEGER PRIMARY KEY AUTOINCREMENT');
  s = s.replace(/TIMESTAMPTZ\s+NOT NULL DEFAULT now\(\)/g, "TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))");
  s = s.replace(/TIMESTAMPTZ/g, 'TEXT');
  return s;
}

const petaKode = [[/UNIQUE constraint failed/i, '23505'], [/FOREIGN KEY constraint failed/i, '23503'], [/CHECK constraint failed/i, '23514'], [/NOT NULL constraint failed/i, '23502']];

export function buatDbSqlite(skemaSql) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(skemaSql);
  db.exec("INSERT INTO status_kehadiran VALUES (1,'H','Hadir'),(2,'I','Izin'),(3,'S','Sakit'),(4,'A','Alpa')");

  const jalankan = (sql, params = []) => {
    try {
      const p = params.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === undefined ? null : v));
      return db.prepare(sql.replace(/\$(\d+)/g, '?$1')).all(...p);
    } catch (e) {
      for (const [re, kode] of petaKode) if (re.test(e.message)) e.code = kode;
      throw e;
    }
  };
  let antre = Promise.resolve();
  const kunci = async () => {
    let lepas;
    const sebelumnya = antre;
    antre = new Promise((r) => { lepas = r; });
    await sebelumnya;
    return lepas;
  };
  return {
    driver: 'sqlite-uji',
    raw: db,
    async query(sql, params) {
      const lepas = await kunci();
      try { return jalankan(sql, params); } finally { lepas(); }
    },
    async tx(fn) {
      const lepas = await kunci();
      try {
        db.exec('BEGIN');
        try {
          const hasil = await fn(async (sql, params) => jalankan(sql, params));
          db.exec('COMMIT');
          return hasil;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      } finally { lepas(); }
    },
    async close() { db.close(); },
  };
}
