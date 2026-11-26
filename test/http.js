import http from 'node:http';
import { buatHandler, buatPendaftar } from '../src/app.js';
import { semuaRute } from '../src/routes/index.js';
import { SANDI } from './helpers.js';

export async function mulaiServer(env, { rute = semuaRute() } = {}) {
  const server = http.createServer(buatHandler(env.ctx, rute));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, tutup: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }), buatKlien: () => buatKlien(base) };
}

export function buatKlien(base) {
  const jar = {};
  let token = '';
  const simpan = (res) => {
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pasang, ...attr] = sc.split(';');
      const i = pasang.indexOf('=');
      const nama = pasang.slice(0, i).trim(), nilai = decodeURIComponent(pasang.slice(i + 1));
      if (attr.some((a) => /max-age=0/i.test(a)) || nilai === '') delete jar[nama]; else jar[nama] = nilai;
    }
  };
  const kuki = () => Object.entries(jar).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
  const k = {
    jar,
    get token() { return token; },
    async req(metode, path, { json, form, multipart, headers = {}, csrf = true, rawBody, tipe } = {}) {
      const h = { ...headers };
      if (kuki()) h.cookie = kuki();
      if (csrf && token && !('x-csrf-token' in h)) h['x-csrf-token'] = token;
      let body;
      if (json !== undefined) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
      else if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
      else if (multipart) body = multipart;
      else if (rawBody !== undefined) { body = rawBody; h['content-type'] = tipe; }
      const res = await fetch(base + path, { method: metode, headers: h, body, redirect: 'manual' });
      simpan(res);
      const ct = res.headers.get('content-type') || '';
      const buf = Buffer.from(await res.arrayBuffer());
      let data = null, teks = '';
      if (ct.includes('json')) data = JSON.parse(buf.toString('utf8'));
      else if (ct.startsWith('text/')) teks = buf.toString('utf8');
      return { status: res.status, data, teks, buf, headers: res.headers, lokasi: res.headers.get('location') };
    },
    get: (p, o) => k.req('GET', p, o),
    post: (p, o) => k.req('POST', p, o),
    put: (p, o) => k.req('PUT', p, o),
    patch: (p, o) => k.req('PATCH', p, o),
    delete: (p, o) => k.req('DELETE', p, o),
    /** Ambil token CSRF terbaru dari halaman (publik: /login, saat login: /akun/sandi). */
    async segarkanCsrf() {
      const r = await k.get(Object.keys(jar).includes('sesi') ? '/akun/sandi' : '/login');
      const m = /name="csrf-token" content="([^"]+)"/.exec(r.teks);
      token = m ? m[1] : '';
      return token;
    },
    async login(username, sandi = SANDI) {
      await k.segarkanCsrf();
      const r = await k.post('/api/auth/login', { json: { username, password: sandi } });
      if (r.status === 200) await k.segarkanCsrf();
      return r;
    },
  };
  return k;
}

export { buatPendaftar };
