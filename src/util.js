// Utilitas umum: galat aplikasi, tanggal (WIB), validasi input, templat HTML aman.

export class AppError extends Error {
  constructor(status, pesan, rincian) {
    super(pesan);
    this.status = status;
    this.rincian = rincian;
  }
}
export const bad = (m, r) => new AppError(400, m, r);
export const unauthorized = (m = 'Silakan login terlebih dahulu') => new AppError(401, m);
export const forbidden = (m = 'Anda tidak berhak melakukan tindakan ini') => new AppError(403, m);
export const notFound = (m = 'Data tidak ditemukan') => new AppError(404, m);
export const conflict = (m, r) => new AppError(409, m, r);

export const isUnique = (e) => e && e.code === '23505';
export const isFk = (e) => e && e.code === '23503';

// ---------- Tanggal & waktu (simpan UTC, tampilkan WIB) ----------
export const TZ = 'Asia/Jakarta';
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function tanggalWIB(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export const hariIni = (ctx) => tanggalWIB(ctx.now());
export const bulanIni = (ctx) => hariIni(ctx).slice(0, 7);

export function isTanggal(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export const isBulan = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function tambahHari(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Selisih hari b - a (a, b = 'YYYY-MM-DD'). */
export const selisihHari = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

/** Rentang [awal, akhirEksklusif) untuk 'YYYY-MM'. */
export function rentangBulan(bulan) {
  const [y, m] = bulan.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return [`${bulan}-01`, next];
}
export function bulanSebelumnya(bulan) {
  const [y, m] = bulan.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
export function bulanBerikutnya(bulan) {
  return rentangBulan(bulan)[1].slice(0, 7);
}

/** 'HH:MM' atau 'HH:MM:SS' -> 'HH:MM:00' (selalu seragam agar UNIQUE sesi konsisten di semua DB). */
export function normJam(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(s ?? '').trim());
  return m ? `${m[1]}:${m[2]}:00` : null;
}
export const jam = (v) => String(v).slice(0, 5);

/** Samakan nilai timestamp dari driver berbeda (Date / string) menjadi ISO UTC. */
export function keISO(v) {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  let s = String(v);
  if (!/(Z|[+-]\d{2}(:?\d{2})?)$/i.test(s)) s = s.replace(' ', 'T') + 'Z';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function fmtTanggal(s) {
  const d = new Date(s + 'T00:00:00Z');
  return `${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}
export function fmtWaktu(iso) {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('id-ID', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' WIB';
}
export const namaBulan = (bulan) => {
  const [y, m] = bulan.split('-');
  return `${BULAN[Number(m) - 1]} ${y}`;
};

// ---------- Validasi input ----------
export function wajibTeks(v, label, { min = 1, max = 255 } = {}) {
  if (typeof v !== 'string') throw bad(`${label} wajib diisi`);
  const s = v.trim();
  if (s.length < min) throw bad(min > 1 ? `${label} minimal ${min} karakter` : `${label} wajib diisi`);
  if (s.length > max) throw bad(`${label} maksimal ${max} karakter`);
  return s;
}
export function opsiTeks(v, label, { max = 255 } = {}) {
  if (v == null) return null;
  if (typeof v !== 'string') throw bad(`${label} tidak valid`);
  const s = v.trim();
  if (!s) return null;
  if (s.length > max) throw bad(`${label} maksimal ${max} karakter`);
  return s;
}
export function wajibId(v, label = 'ID') {
  const n = typeof v === 'number' ? v : /^\d{1,10}$/.test(String(v ?? '').trim()) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw bad(`${label} tidak valid`);
  return n;
}
export function opsiId(v, label) {
  return v == null || v === '' ? null : wajibId(v, label);
}
export function wajibTanggal(v, label) {
  if (!isTanggal(v)) throw bad(`${label} harus berformat YYYY-MM-DD dan berupa tanggal yang valid`);
  return v;
}
export function wajibPilihan(v, label, daftar) {
  if (!daftar.includes(v)) throw bad(`${label} harus salah satu dari: ${daftar.join(', ')}`);
  return v;
}
export function boolean(v, label = 'Nilai') {
  if (v === true || v === 'true' || v === 'on' || v === '1' || v === 1) return true;
  if (v === false || v === 'false' || v === 'off' || v === '0' || v === 0) return false;
  throw bad(`${label} harus berupa true atau false`);
}
export function wajibBulan(v, label = 'Bulan') {
  if (!isBulan(v)) throw bad(`${label} harus berformat YYYY-MM`);
  return v;
}

// ---------- Templat HTML dengan escape otomatis ----------
class Mentah {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Mentah(String(s ?? ''));
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function render(v) {
  if (v instanceof Mentah) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v == null || v === false) return '';
  return esc(v);
}
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += render(v) + strings[i + 1]; });
  return new Mentah(out);
}
