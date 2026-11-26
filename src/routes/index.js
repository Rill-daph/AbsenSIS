import { buatPendaftar } from '../app.js';
import * as auth from './auth.js';
import * as adminMaster from './admin-master.js';
import * as sesi from './sesi.js';
import * as absensi from './absensi.js';
import * as surat from './surat.js';
import * as rekap from './rekap.js';

export function semuaRute() {
  const r = buatPendaftar();
  for (const modul of [auth, adminMaster, sesi, absensi, surat, rekap]) modul.daftar(r);
  return r.daftar;
}
