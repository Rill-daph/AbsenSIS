// Inti HTTP: router, sesi cookie bertanda tangan, pemeriksaan peran, CSRF, header keamanan, penanganan galat.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, bad, unauthorized, forbidden } from './util.js';
import { tandatangani, periksaToken, acak, tokenCsrf, csrfValid, PembatasLaju } from './security.js';
import { parseMultipart } from './multipart.js';
import { ambilPengguna } from './services/auth.js';
import { halamanGalat } from './views/ui.js';

const PUBLIK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const METODE_TULIS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Pendaftar rute: r.get/post/put/patch/delete(path, peran, handler). peran: null=publik, '*'=semua yang login, atau ['guru','admin']. */
export function buatPendaftar() {
  const daftar = [];
  const tambah = (metode) => (p, peran, handler) => daftar.push({ metode, path: p, peran, handler, re: new RegExp('^' + p.replace(/:([a-zA-Z]+)/g, '(?<$1>[^/]+)') + '/?$') });
  return { daftar, get: tambah('GET'), post: tambah('POST'), put: tambah('PUT'), patch: tambah('PATCH'), delete: tambah('DELETE') };
}

function parseCookie(header = '') {
  const o = {};
  for (const bagian of header.split(';')) {
    const i = bagian.indexOf('=');
    if (i > 0) o[bagian.slice(0, i).trim()] = decodeURIComponent(bagian.slice(i + 1).trim());
  }
  return o;
}
function strCookie(nama, nilai, { maxAge, secure }) {
  return `${nama}=${encodeURIComponent(nilai)}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}${maxAge !== undefined ? `; Max-Age=${maxAge}` : ''}`;
}

async function bacaBody(req, batas) {
  const len = Number(req.headers['content-length'] || 0);
  if (len > batas) throw new AppError(413, 'Ukuran permintaan terlalu besar');
  const bagian = [];
  let n = 0;
  for await (const ch of req) {
    n += ch.length;
    if (n > batas) throw new AppError(413, 'Ukuran permintaan terlalu besar');
    bagian.push(ch);
  }
  return Buffer.concat(bagian);
}

export function buatHandler(ctx, daftarRute) {
  const { config } = ctx;
  ctx.pembatasLogin ??= new PembatasLaju({ maks: 5, jendelaMs: 15 * 60 * 1000 });

  async function layani(req, res) {
    const url = new URL(req.url, 'http://lokal');
    const metode = req.method === 'HEAD' ? 'GET' : req.method;
    const cookies = parseCookie(req.headers.cookie);
    const cookieKeluar = [];
    const adaApi = url.pathname.startsWith('/api/');

    const c = {
      ctx, req, res, url, metode, cookies, params: {}, query: Object.fromEntries(url.searchParams),
      user: null, input: {}, files: {}, isForm: false,
      ip: (config.trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress || '?',
      setCookie: (nama, nilai, opsi = {}) => cookieKeluar.push(strCookie(nama, nilai, { secure: config.cookieSecure, ...opsi })),
      hapusCookie: (nama) => cookieKeluar.push(strCookie(nama, '', { secure: config.cookieSecure, maxAge: 0 })),
    };
    const kirim = (status, tipe, isi, header = {}) => {
      res.writeHead(status, { 'Content-Type': tipe, ...amanHeader(), ...header, ...(cookieKeluar.length ? { 'Set-Cookie': cookieKeluar } : {}) });
      res.end(req.method === 'HEAD' ? undefined : isi);
    };
    c.json = (status, data) => kirim(status, 'application/json; charset=utf-8', JSON.stringify(data), { 'Cache-Control': 'no-store' });
    c.html = (status, teks) => kirim(status, 'text/html; charset=utf-8', String(teks), { 'Cache-Control': 'no-store' });
    c.redirect = (lokasi, status = 303) => kirim(status, 'text/plain; charset=utf-8', '', { Location: lokasi, 'Cache-Control': 'no-store' });
    c.berkas = (status, tipe, buffer, header) => kirim(status, tipe, buffer, header);
    c.mulaiSesi = (user) => {
      const nonce = acak();
      const exp = Math.floor(ctx.now().getTime() / 1000) + config.sessionHours * 3600;
      c.setCookie('sesi', tandatangani(config.authSecret, { u: user.id_pengguna, n: nonce, v: user.pv, exp }), { maxAge: config.sessionHours * 3600 });
      c.hapusCookie('anon');
      c.nonce = nonce;
      c.csrf = tokenCsrf(config.authSecret, nonce);
    };
    c.akhiriSesi = () => c.hapusCookie('sesi');

    try {
      // ---- Berkas statis ----
      if (metode === 'GET' && url.pathname.startsWith('/static/')) {
        const nama = path.basename(url.pathname);
        const p = path.join(PUBLIK, nama);
        if (!MIME[path.extname(nama)] || !fs.existsSync(p)) throw new AppError(404, 'Berkas tidak ditemukan');
        return kirim(200, MIME[path.extname(nama)], fs.readFileSync(p), { 'Cache-Control': 'public, max-age=300' });
      }

      // ---- Cocokkan rute ----
      let rute = null;
      let adaPathCocok = false;
      for (const r of daftarRute) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        adaPathCocok = true;
        if (r.metode === metode) { rute = r; c.params = { ...m.groups }; break; }
      }
      if (!rute) throw new AppError(adaPathCocok ? 405 : 404, adaPathCocok ? 'Metode tidak diizinkan' : 'Halaman tidak ditemukan');

      // ---- Sesi login ----
      const nowSec = Math.floor(ctx.now().getTime() / 1000);
      const sesi = periksaToken(config.authSecret, cookies.sesi, nowSec);
      if (sesi) {
        const u = await ambilPengguna(ctx, sesi.u);
        if (u && u.aktif && u.pv === sesi.v) { c.user = u; c.nonce = sesi.n; }
        else c.akhiriSesi();
      }
      if (!c.nonce) {
        c.nonce = cookies.anon || acak();
        if (!cookies.anon) c.setCookie('anon', c.nonce, {});
      }
      c.csrf = tokenCsrf(config.authSecret, c.nonce);

      // ---- Otorisasi berbasis peran (selalu di server) ----
      if (rute.peran) {
        if (!c.user) {
          if (adaApi) throw unauthorized();
          return c.redirect('/login' + (metode === 'GET' ? `?next=${encodeURIComponent(url.pathname + url.search)}` : ''));
        }
        if (rute.peran !== '*' && !rute.peran.includes(c.user.peran)) throw forbidden();
      }

      // ---- Body + CSRF untuk metode yang mengubah data ----
      if (METODE_TULIS.has(metode)) {
        const origin = req.headers.origin;
        if (origin && req.headers.host) {
          let hostOrigin = '';
          try { hostOrigin = new URL(origin).host; } catch { /* diabaikan */ }
          if (hostOrigin !== req.headers.host) throw forbidden('Permintaan lintas situs ditolak');
        }
        const ct = (req.headers['content-type'] || '').toLowerCase();
        const batas = ct.startsWith('multipart/form-data') ? config.maxUploadBytes + 200 * 1024 : 256 * 1024;
        let buf;
        try { buf = await bacaBody(req, batas); } catch (e) {
          if (e.status === 413 && ct.startsWith('multipart/form-data')) throw new AppError(413, `Ukuran berkas melebihi batas ${Math.round(config.maxUploadBytes / 1048576)} MB`);
          throw e;
        }
        if (buf.length) {
          if (ct.startsWith('application/json')) {
            try { c.input = JSON.parse(buf.toString('utf8')); } catch { throw bad('Isi permintaan bukan JSON yang valid'); }
            if (c.input === null || typeof c.input !== 'object' || Array.isArray(c.input)) c.input = { _bukanObjek: true };
          } else if (ct.startsWith('application/x-www-form-urlencoded')) {
            c.input = Object.fromEntries(new URLSearchParams(buf.toString('utf8')));
            c.isForm = true;
          } else if (ct.startsWith('multipart/form-data')) {
            const { fields, files } = parseMultipart(buf, req.headers['content-type']);
            c.input = fields; c.files = files;
          } else throw new AppError(415, 'Jenis konten tidak didukung');
        }
        const token = req.headers['x-csrf-token'] || c.input._csrf;
        if (!csrfValid(config.authSecret, c.nonce, token)) throw forbidden('Token keamanan tidak valid atau kedaluwarsa. Muat ulang halaman lalu coba lagi.');
        delete c.input._csrf;
      }

      return await rute.handler(c);
    } catch (e) {
      const status = e instanceof AppError ? e.status : 500;
      if (!(e instanceof AppError)) console.error('[galat]', req.method, req.url, e);
      const pesan = e instanceof AppError ? e.message : 'Terjadi kesalahan pada server. Silakan coba lagi.';
      if (status === 413) res.setHeader('Connection', 'close');
      if (adaApi) return c.json(status, { pesan, ...(e.rincian ? { rincian: e.rincian } : {}) });
      return c.html(status, halamanGalat(c, status, pesan));
    }
  }
  return layani;
}

function amanHeader() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  };
}
