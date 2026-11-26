// Lapisan akses data. Antarmuka: db.query(sql, params) -> rows ; db.tx(async (q) => ...) ; db.close()
// Semua query memakai placeholder $1, $2, ... (berparameter, tanpa gabung string dari input).

export async function buatDbPg(connectionString, { schema } = {}) {
  let pg;
  try { pg = (await import('pg')).default; } catch { throw new Error('Modul "pg" belum terpasang. Jalankan: npm install'); }
  pg.types.setTypeParser(1082, (v) => v);                 // DATE  -> 'YYYY-MM-DD' (bukan Date lokal)
  pg.types.setTypeParser(20, (v) => parseInt(v, 10));     // COUNT(*) bigint -> number
  pg.types.setTypeParser(1700, (v) => parseFloat(v));     // NUMERIC (ROUND) -> number

  const pool = new pg.Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    ...(schema ? { options: `-c search_path=${schema}` } : {}),
  });
  pool.on('error', (e) => console.error('[db] galat pada koneksi idle:', e.message));

  const jalankan = (klien) => async (sql, params = []) => (await klien.query(sql, params)).rows;
  return {
    driver: 'pg',
    query: jalankan(pool),
    async tx(fn) {
      const klien = await pool.connect();
      try {
        await klien.query('BEGIN');
        const hasil = await fn(jalankan(klien));
        await klien.query('COMMIT');
        return hasil;
      } catch (e) {
        try { await klien.query('ROLLBACK'); } catch { /* abaikan */ }
        throw e;
      } finally {
        klien.release();
      }
    },
    close: () => pool.end(),
  };
}
