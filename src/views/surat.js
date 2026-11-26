import { html, fmtTanggal, fmtWaktu } from '../util.js';
import { layout, halamanJudul, tabel, kosong, field, pilih, formulir, lencanaVerif, attrs } from './ui.js';

const JENIS = { izin: 'Izin', sakit: 'Sakit' };
const periode = (s) => (s.tanggal_mulai === s.tanggal_selesai ? fmtTanggal(s.tanggal_mulai) : `${fmtTanggal(s.tanggal_mulai)} s.d. ${fmtTanggal(s.tanggal_selesai)}`);
const ukuran = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// ---------------- Siswa ----------------
export function halamanSuratSaya(c, { daftar }) {
  return layout(c, { judul: 'Surat Izin Saya', aktif: '/siswa/surat', isi: html`
    ${halamanJudul('Surat Izin Saya', html`<a class="tombol" href="/siswa/surat/baru">+ Ajukan surat</a>`)}
    ${daftar.length ? tabel(['Diajukan', 'Jenis', 'Periode', 'Alasan', 'Status', 'Catatan verifikator', 'Aksi'], daftar.map((s) => html`<tr>
      <td>${fmtWaktu(s.diunggah_pada)}</td><td>${JENIS[s.jenis_izin]}</td><td>${periode(s)}</td><td>${s.alasan}</td>
      <td>${lencanaVerif(s.status_verifikasi)}${s.diverifikasi_pada ? html`<br><small>${fmtWaktu(s.diverifikasi_pada)}</small>` : ''}</td><td>${s.catatan_verifikasi ?? '-'}</td>
      <td class="aksi"><a class="tombol kecil sekunder" target="_blank" rel="noopener" href="/api/surat/${s.id_surat}/berkas">Lihat berkas</a>
        ${s.status_verifikasi === 'menunggu' ? html`<button class="tombol kecil bahaya" type="button" data-hapus="/api/surat/${s.id_surat}" data-konfirmasi="Batalkan pengajuan surat ini? Berkas yang diunggah ikut dihapus.">Batalkan</button>` : ''}</td></tr>`))
      : kosong('Anda belum pernah mengajukan surat izin.')}` });
}

export function halamanSuratBaru(c, { hariIni, minTanggal, maksMB }) {
  return layout(c, { judul: 'Ajukan Surat Izin', aktif: '/siswa/surat/baru', isi: html`
    ${halamanJudul('Ajukan Surat Izin')}
    <p class="info">Unggah foto/pindaian surat (PDF, JPG, atau PNG, maksimal ${maksMB} MB). Surat dapat berlaku surut paling lama 7 hari. Setelah disetujui admin, absensi pada tanggal tersebut otomatis menjadi Izin/Sakit.</p>
    ${formulir('/api/surat', { redirect: '/siswa/surat', multipart: true }, html`
      ${field('Jenis surat', pilih('jenis_izin', [['sakit', 'Sakit'], ['izin', 'Izin']], 'sakit', { wajib: true }))}
      ${field('Tanggal mulai', html`<input ${attrs({ type: 'date', name: 'tanggal_mulai', value: hariIni, min: minTanggal, required: true })}>`)}
      ${field('Tanggal selesai', html`<input ${attrs({ type: 'date', name: 'tanggal_selesai', value: hariIni, min: minTanggal, required: true })}>`)}
      ${field('Alasan', html`<textarea ${attrs({ name: 'alasan', required: true, maxlength: 500, rows: 3 })}></textarea>`, 'Maksimal 500 karakter.')}
      ${field('Berkas surat', html`<input ${attrs({ type: 'file', name: 'berkas', required: true, accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' })}>`)}
      <button class="tombol" type="submit">Kirim pengajuan</button>`)}` });
}

// ---------------- Admin ----------------
const TAB = [['menunggu', 'Menunggu'], ['disetujui', 'Disetujui'], ['ditolak', 'Ditolak'], ['', 'Semua']];
export function halamanDaftarSuratAdmin(c, { daftar, status }) {
  return layout(c, { judul: 'Verifikasi Surat Izin', aktif: '/admin/surat', isi: html`
    ${halamanJudul('Surat Izin')}
    <nav class="menu" aria-label="Filter status">${TAB.map(([v, l]) => html`<a href="/admin/surat${v ? `?status=${v}` : '?status='}" ${attrs({ 'aria-current': (status || '') === v ? 'page' : undefined })}>${l}</a>`)}</nav>
    ${daftar.length ? tabel(['Diajukan', 'Siswa', 'Jenis', 'Periode', 'Status', 'Aksi'], daftar.map((s) => html`<tr>
      <td>${fmtWaktu(s.diunggah_pada)}</td><td>${s.nama_siswa}<br><small>${s.nis}</small></td><td>${JENIS[s.jenis_izin]}</td><td>${periode(s)}</td><td>${lencanaVerif(s.status_verifikasi)}</td>
      <td><a class="tombol kecil" href="/admin/surat/${s.id_surat}">${s.status_verifikasi === 'menunggu' ? 'Tinjau' : 'Lihat'}</a></td></tr>`))
      : kosong(status === 'menunggu' ? 'Tidak ada surat yang menunggu verifikasi. 🎉' : 'Tidak ada surat pada filter ini.')}` });
}

export function halamanTinjauSurat(c, { surat, pratinjau }) {
  const gambar = surat.tipe_mime.startsWith('image/');
  const berkas = `/api/surat/${surat.id_surat}/berkas`;
  return layout(c, { judul: `Surat #${surat.id_surat}`, aktif: '/admin/surat', isi: html`
    ${halamanJudul(`Surat #${surat.id_surat}`, html`<a class="tombol sekunder kecil" href="/admin/surat?status=menunggu">← Daftar surat</a>`)}
    <section class="kartu"><dl class="rinci">
      <dt>Siswa</dt><dd>${surat.nama_siswa} (${surat.nis})</dd>
      <dt>Jenis</dt><dd>${JENIS[surat.jenis_izin]}</dd>
      <dt>Periode</dt><dd>${periode(surat)}</dd>
      <dt>Alasan</dt><dd>${surat.alasan}</dd>
      <dt>Diajukan</dt><dd>${fmtWaktu(surat.diunggah_pada)}</dd>
      <dt>Status</dt><dd>${lencanaVerif(surat.status_verifikasi)}${surat.diverifikasi_pada ? ` pada ${fmtWaktu(surat.diverifikasi_pada)}` : ''}</dd>
      ${surat.catatan_verifikasi ? html`<dt>Catatan</dt><dd>${surat.catatan_verifikasi}</dd>` : ''}
      <dt>Berkas</dt><dd>${surat.nama_file_asli} · ${ukuran(surat.ukuran_byte)}</dd></dl></section>
    <section class="kartu"><h2>Berkas surat</h2>
      ${gambar ? html`<img class="pratinjau" src="${berkas}" alt="Pratinjau surat ${surat.nama_siswa}">` : html`<p>Berkas PDF dibuka di tab baru.</p>`}
      <p><a class="tombol sekunder" target="_blank" rel="noopener" href="${berkas}">Buka berkas</a> <a class="tombol sekunder" href="${berkas}?unduh=1">Unduh</a></p></section>
    ${surat.status_verifikasi === 'menunggu' ? html`
      <section class="kartu"><h2>Keputusan</h2>
        ${pratinjau ? html`<p class="info">Jika disetujui: <b>${pratinjau.sesi_terdampak}</b> sesi yang sudah berlangsung akan diisi ${JENIS[surat.jenis_izin]}${pratinjau.dilewati_hadir ? `; ${pratinjau.dilewati_hadir} sesi dilewati karena sudah dicatat Hadir oleh guru` : ''}${pratinjau.sesi_mendatang ? `; ${pratinjau.sesi_mendatang} sesi mendatang akan terisi otomatis saat absensinya dibuka` : ''}.</p>` : ''}
        ${formulir(`/api/admin/surat/${surat.id_surat}/keputusan`, { redirect: '/admin/surat?status=menunggu', kelas: 'form' }, html`
          ${field('Keputusan', pilih('keputusan', [['disetujui', 'Setujui'], ['ditolak', 'Tolak']], 'disetujui', { wajib: true }))}
          ${field('Catatan (wajib jika ditolak)', html`<textarea ${attrs({ name: 'catatan', maxlength: 300, rows: 3 })}></textarea>`)}
          <button class="tombol" type="submit">Simpan keputusan</button>`)}</section>` : ''}` });
}
