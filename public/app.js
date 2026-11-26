'use strict';
(function () {
  var csrf = (document.querySelector('meta[name=csrf-token]') || {}).content || '';

  function toast(pesan, galat) {
    var wadah = document.getElementById('toast');
    if (!wadah) return;
    var el = document.createElement('div');
    el.className = 't' + (galat ? ' err' : '');
    el.textContent = pesan;
    wadah.appendChild(el);
    setTimeout(function () { el.remove(); }, galat ? 6000 : 3500);
  }

  var flash = sessionStorage.getItem('flash');
  if (flash) { sessionStorage.removeItem('flash'); toast(flash); }

  function panggil(metode, url, badan, multipart) {
    var opsi = { method: metode, headers: { 'X-CSRF-Token': csrf, 'Accept': 'application/json' }, credentials: 'same-origin' };
    if (badan !== undefined) {
      if (multipart) opsi.body = badan;
      else { opsi.headers['Content-Type'] = 'application/json'; opsi.body = JSON.stringify(badan); }
    }
    return fetch(url, opsi).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { ok: r.ok, status: r.status, data: data }; });
    });
  }
  window.panggilApi = panggil;

  function tampilGalat(form, data) {
    var kotak = form.querySelector('.galat');
    var teks = (data && data.pesan) || 'Terjadi kesalahan. Silakan coba lagi.';
    if (data && data.rincian && Array.isArray(data.rincian)) teks += ' ' + data.rincian.join(' ');
    if (kotak) { kotak.textContent = teks; kotak.hidden = false; kotak.scrollIntoView({ block: 'nearest' }); }
    else toast(teks, true);
  }

  function ambilNilai(form) {
    var obj = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled) return;
      if (el.type === 'checkbox') obj[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) obj[el.name] = el.value; }
      else if (el.type !== 'submit' && el.type !== 'button' && el.type !== 'file') obj[el.name] = el.value;
    });
    return obj;
  }

  function selesai(form, data) {
    if (data && data.pesan) sessionStorage.setItem('flash', data.pesan);
    var tujuan = form.getAttribute('data-redirect');
    if (tujuan) location.href = tujuan;
    else location.reload();
  }

  /** Susun payload absensi: hanya baris yang statusnya dipilih dan tidak terkunci. */
  function itemAbsensi(form) {
    var items = [];
    form.querySelectorAll('.baris-absen').forEach(function (baris) {
      var dipilih = baris.querySelector('input[type=radio]:checked:not(:disabled)');
      if (!dipilih) return;
      var cat = baris.querySelector('input[name=catatan]');
      var item = { id_siswa: Number(baris.getAttribute('data-siswa')), id_status: Number(dipilih.value) };
      if (cat && !cat.disabled) item.catatan = cat.value;
      items.push(item);
    });
    return items;
  }

  document.addEventListener('submit', function (e) {
    var form = e.target.closest('form[data-api]');
    if (!form) return;
    e.preventDefault();
    var pesanKonfirmasi = form.getAttribute('data-konfirmasi');
    if (pesanKonfirmasi && !window.confirm(pesanKonfirmasi)) return;
    var tombol = form.querySelector('button[type=submit]');
    var kotak = form.querySelector('.galat');
    if (kotak) kotak.hidden = true;
    var metode = form.getAttribute('data-method') || 'POST';
    var multipart = form.getAttribute('enctype') === 'multipart/form-data';
    var badan;
    if (form.hasAttribute('data-absensi')) {
      badan = { items: itemAbsensi(form) };
      if (!badan.items.length) { tampilGalat(form, { pesan: 'Pilih status kehadiran minimal untuk satu siswa.' }); return; }
    } else if (multipart) badan = new FormData(form);
    else badan = ambilNilai(form);
    if (tombol) tombol.disabled = true;
    panggil(metode, form.getAttribute('data-api'), badan, multipart).then(function (h) {
      if (h.ok) selesai(form, h.data);
      else { if (tombol) tombol.disabled = false; tampilGalat(form, h.data); }
    }).catch(function () {
      if (tombol) tombol.disabled = false;
      tampilGalat(form, { pesan: 'Tidak dapat terhubung ke server. Periksa koneksi Anda.' });
    });
  });

  document.addEventListener('click', function (e) {
    var el = e.target.closest('button');
    if (!el) return;

    if (el.hasAttribute('data-tandai-hadir')) {
      var form = el.closest('form');
      form.querySelectorAll('.baris-absen').forEach(function (baris) {
        if (baris.querySelector('input[type=radio]:checked')) return; // jangan menimpa yang sudah terisi/terkunci
        var h = baris.querySelector('input[type=radio][data-kode=H]:not(:disabled)');
        if (h) h.checked = true;
      });
      toast('Siswa yang belum diisi ditandai Hadir. Klik Simpan untuk menyimpan.');
      return;
    }

    var hapus = el.getAttribute('data-hapus');
    if (hapus) {
      var konf = el.getAttribute('data-konfirmasi');
      if (konf && !window.confirm(konf)) return;
      el.disabled = true;
      panggil('DELETE', hapus).then(function (h) {
        if (h.ok) { sessionStorage.setItem('flash', h.data.pesan || 'Berhasil dihapus'); location.reload(); return; }
        el.disabled = false;
        // Sesi yang sudah punya absensi: minta konfirmasi lalu ulangi dengan ?konfirmasi=1
        if (h.status === 409 && h.data.rincian && h.data.rincian.perlu_konfirmasi) {
          if (window.confirm(h.data.pesan + '\n\nLanjutkan menghapus?')) {
            panggil('DELETE', hapus + '?konfirmasi=1').then(function (h2) {
              if (h2.ok) { sessionStorage.setItem('flash', h2.data.pesan || 'Berhasil dihapus'); location.reload(); }
              else toast(h2.data.pesan || 'Gagal menghapus', true);
            });
          }
        } else toast(h.data.pesan || 'Gagal menghapus', true);
      });
    }
  });
})();
