import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, PANJANG = 64;

/** Hash sandi dengan scrypt (bawaan Node, tanpa dependensi). Format: scrypt$N$r$p$salt$hash (base64). */
export async function hashSandi(sandi) {
  const salt = crypto.randomBytes(16);
  const kunci = await scrypt(sandi, salt, PANJANG, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${kunci.toString('base64')}`;
}

export async function cocokSandi(sandi, hash) {
  try {
    const [skema, n, r, p, salt, kunci] = String(hash).split('$');
    if (skema !== 'scrypt') return false;
    const target = Buffer.from(kunci, 'base64');
    const hasil = await scrypt(sandi, Buffer.from(salt, 'base64'), target.length, { N: Number(n), r: Number(r), p: Number(p) });
    return hasil.length === target.length && crypto.timingSafeEqual(hasil, target);
  } catch {
    return false;
  }
}

let dummy;
/** Dipakai agar waktu respons login sama untuk username yang tidak ada. */
export async function hashPalsu() {
  dummy ??= await hashSandi('hash-palsu-untuk-penyamaran-waktu');
  return dummy;
}

// ---------- Token bertanda tangan (cookie sesi) ----------
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export function tandatangani(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(secret, body)}`;
}
export function periksaToken(secret, token, nowSec) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(hmac(secret, body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p.exp !== 'number' || p.exp < nowSec) return null;
    return p;
  } catch {
    return null;
  }
}

// ---------- CSRF ----------
export const acak = (n = 16) => crypto.randomBytes(n).toString('base64url');
export const tokenCsrf = (secret, nonce) => hmac(secret, 'csrf|' + nonce);
export function csrfValid(secret, nonce, token) {
  if (typeof token !== 'string' || !nonce) return false;
  const a = Buffer.from(token), b = Buffer.from(tokenCsrf(secret, nonce));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Pembatas laju (in-memory) ----------
export class PembatasLaju {
  constructor({ maks = 5, jendelaMs = 15 * 60 * 1000 } = {}) {
    this.maks = maks; this.jendelaMs = jendelaMs; this.peta = new Map();
  }
  _bersih(kunci, now) {
    const e = this.peta.get(kunci);
    if (e && now - e.mulai > this.jendelaMs) { this.peta.delete(kunci); return undefined; }
    return e;
  }
  /** Mengembalikan detik tunggu bila diblokir, atau 0 bila boleh. */
  diblokir(kunci, now) {
    const e = this._bersih(kunci, now);
    return e && e.jumlah >= this.maks ? Math.ceil((this.jendelaMs - (now - e.mulai)) / 1000) : 0;
  }
  gagal(kunci, now) {
    const e = this._bersih(kunci, now) ?? { jumlah: 0, mulai: now };
    e.jumlah += 1;
    this.peta.set(kunci, e);
  }
  reset(kunci) { this.peta.delete(kunci); }
}
