/** Potong data contoh dan query rekap di bawah COMMIT; skema, status_kehadiran, dan view tetap. */
export function siapkanSql(teks, { tanpaContoh }) {
  const baris = teks.split('\n');
  const iCommit = baris.findIndex((b) => b.trim() === 'COMMIT;');
  if (iCommit < 0) throw new Error('Penanda COMMIT; tidak ditemukan pada berkas SQL');
  let hasil = baris.slice(0, iCommit + 1);
  if (tanpaContoh) {
    const iContoh = hasil.findIndex((b) => b.includes('DATA CONTOH (OPSIONAL'));
    const iQuery = hasil.findIndex((b) => b.includes('QUERY REKAP KEHADIRAN PER SISWA'));
    if (iContoh < 0 || iQuery < 0) throw new Error('Penanda "DATA CONTOH"/"QUERY REKAP" tidak ditemukan pada berkas SQL');
    hasil = [...hasil.slice(0, iContoh - 1), ...hasil.slice(iQuery - 1)];
  }
  return hasil.join('\n');
}
