import { html, fmtTanggal } from '../util.js';
import { layout, halamanJudul, kosong, attrs } from './ui.js';

const LABEL = { H: 'Hadir', I: 'Izin', S: 'Sakit', A: 'Alpa' };

function barisSiswa(s, status, terkunciSemua) {
  const mati = terkunciSemua || s.terkunci;
  return html`<div class="baris-absen ${s.terkunci ? 'terkunci' : ''}" data-siswa="${s.id_siswa}">
    <div class="siswa"><b>${s.nama_siswa}</b><small>NIS ${s.nis}${s.otomatis ? ' · otomatis dari surat izin yang disetujui' : ''}${s.id_surat && !s.otomatis ? ' · berdasar surat izin' : ''}${s.terkunci ? ' · terkunci (lewat batas koreksi)' : ''}</small></div>
    <div class="seg-grup" role="radiogroup" aria-label="Status kehadiran ${s.nama_siswa}">
      ${status.map((st) => html`<label class="seg"><input ${attrs({ type: 'radio', name: `st-${s.id_siswa}`, value: st.id_status, 'data-kode': st.kode, checked: s.id_status === st.id_status, disabled: mati })}><span class="s-${st.kode}"><b>${st.kode}</b> ${LABEL[st.kode] ?? st.nama_status}</span></label>`)}
    </div>
    <input ${attrs({ type: 'text', name: 'catatan', value: s.catatan ?? '', maxlength: 200, placeholder: s.tersimpan ? 'Alasan koreksi (wajib jika status diubah)' : 'Catatan (opsional)', 'aria-label': `Catatan untuk ${s.nama_siswa}`, disabled: mati })}>
  </div>`;
}

/** Dipakai guru (/guru/sesi/[id]/absensi) dan admin (/admin/absensi/[sesiId]). */
export function halamanAbsensi(c, { basis, data }) {
  const { sesi, status, siswa, sesi_mendatang: mendatang, koreksi_guru_terkunci: terkunci } = data;
  return layout(c, { judul: `Absensi ${sesi.nama_mapel}`, aktif: `/${basis}/sesi`, isi: html`
    ${halamanJudul(`Absensi: ${sesi.nama_mapel}`, html`<a class="tombol sekunder kecil" href="/${basis}/sesi?bulan=${sesi.tanggal.slice(0, 7)}">← Daftar sesi</a>`)}
    <p class="redup">${fmtTanggal(sesi.tanggal)}, ${sesi.jam_mulai}–${sesi.jam_selesai}${sesi.topik ? ` · ${sesi.topik}` : ''}${basis === 'admin' ? ` · Guru: ${sesi.nama_guru}` : ''}</p>
    ${mendatang ? html`<p class="peringatan">Sesi ini belum berlangsung, absensi belum dapat dicatat.</p>` : ''}
    ${terkunci ? html`<p class="info">Batas koreksi guru (7 hari) sudah lewat: data yang sudah tercatat terkunci. Anda masih dapat mengisi siswa yang belum tercatat. Koreksi lanjutan dilakukan admin.</p>` : ''}
    ${siswa.some((s) => s.otomatis) ? html`<p class="info">Siswa bertanda “otomatis” memiliki surat izin yang sudah disetujui; statusnya terisi otomatis dan akan tersimpan saat Anda menekan Simpan.</p>` : ''}
    ${siswa.length ? html`<form data-api="/api/sesi/${sesi.id_sesi}/absensi" data-method="PUT" data-absensi data-reload="1" novalidate>
      <div class="absen-list">${siswa.map((s) => barisSiswa(s, status, mendatang))}</div>
      <p class="galat" role="alert" hidden></p>
      <div class="bar-bawah">
        <button class="tombol" type="submit" ${attrs({ disabled: mendatang })}>Simpan absensi</button>
        <button class="tombol sekunder" type="button" data-tandai-hadir ${attrs({ disabled: mendatang })}>Tandai semua hadir</button>
        <small class="redup">“Tandai semua hadir” hanya mengisi siswa yang belum dipilih statusnya.</small>
      </div></form>` : kosong('Belum ada siswa aktif di kelas ini.')}` });
}
