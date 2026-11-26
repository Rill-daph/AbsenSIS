import { bad } from './util.js';

/** Parser multipart/form-data minimal (cukup untuk satu berkas + beberapa field teks). */
export function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!m) throw bad('Permintaan multipart tidak valid');
  const pemisah = Buffer.from('--' + (m[1] || m[2]));
  const fields = {};
  const files = {};
  let pos = buf.indexOf(pemisah);
  let bagian = 0;
  while (pos !== -1) {
    pos += pemisah.length;
    if (buf.slice(pos, pos + 2).toString() === '--') break;
    if (buf.slice(pos, pos + 2).toString() === '\r\n') pos += 2;
    const akhirHeader = buf.indexOf('\r\n\r\n', pos);
    if (akhirHeader === -1) throw bad('Permintaan multipart tidak valid');
    const header = buf.slice(pos, akhirHeader).toString('utf8');
    const mulai = akhirHeader + 4;
    const berikut = buf.indexOf(Buffer.concat([Buffer.from('\r\n'), pemisah]), mulai);
    if (berikut === -1) throw bad('Permintaan multipart tidak valid');
    const isi = buf.slice(mulai, berikut);
    if (++bagian > 20) throw bad('Terlalu banyak bagian pada formulir');

    const cd = /content-disposition:[^\r\n]*/i.exec(header)?.[0] || '';
    const nama = /\bname="([^"]*)"/i.exec(cd)?.[1];
    const namaBerkas = /\bfilename="([^"]*)"/i.exec(cd)?.[1];
    const tipe = /content-type:\s*([^\r\n;]+)/i.exec(header)?.[1]?.trim().toLowerCase();
    if (nama) {
      if (namaBerkas !== undefined) files[nama] = { filename: namaBerkas, contentType: tipe || '', data: isi };
      else fields[nama] = isi.toString('utf8');
    }
    pos = berikut + 2; // lewati CRLF sebelum pemisah berikutnya
  }
  return { fields, files };
}
