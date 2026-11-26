-- =====================================================================
-- SISTEM ABSENSI SATU KELAS (3NF) - PostgreSQL / Neon (database: neondb)
-- Jalankan di Neon SQL Editor atau dengan psql. Tidak perlu CREATE DATABASE
-- karena Neon sudah menyediakan database neondb.
-- =====================================================================

BEGIN;

-- (Opsional) reset total. Hapus tanda komentar bila perlu mengulang dari nol.
-- DROP TABLE IF EXISTS absensi, surat_izin, sesi_pertemuan, mata_pelajaran,
--                      pengguna, status_kehadiran, guru, siswa CASCADE;

-- ---------------------------------------------------------------------
-- 1. TABEL MASTER
-- ---------------------------------------------------------------------
CREATE TABLE siswa (
  id_siswa       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nis            VARCHAR(20)  NOT NULL,
  nama_siswa     VARCHAR(100) NOT NULL,
  jenis_kelamin  CHAR(1)      NOT NULL,
  aktif          BOOLEAN      NOT NULL DEFAULT TRUE,
  CONSTRAINT uq_siswa_nis UNIQUE (nis),
  CONSTRAINT ck_siswa_jk  CHECK (jenis_kelamin IN ('L','P'))
);

CREATE TABLE guru (
  id_guru    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nip        VARCHAR(25),
  nama_guru  VARCHAR(100) NOT NULL,
  CONSTRAINT uq_guru_nip UNIQUE (nip)
);

CREATE TABLE status_kehadiran (
  id_status    SMALLINT PRIMARY KEY,
  kode         CHAR(1)     NOT NULL,
  nama_status  VARCHAR(20) NOT NULL,
  CONSTRAINT uq_status_kode UNIQUE (kode)
);

CREATE TABLE mata_pelajaran (
  id_mapel    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama_mapel  VARCHAR(100) NOT NULL,
  id_guru     INT NOT NULL,
  CONSTRAINT uq_mapel_nama UNIQUE (nama_mapel),
  CONSTRAINT fk_mapel_guru FOREIGN KEY (id_guru) REFERENCES guru (id_guru)
);

-- ---------------------------------------------------------------------
-- 2. AKUN PENGGUNA
-- ---------------------------------------------------------------------
CREATE TABLE pengguna (
  id_pengguna    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username       VARCHAR(50)  NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,
  peran          VARCHAR(10)  NOT NULL,
  id_siswa       INT,
  id_guru        INT,
  CONSTRAINT uq_pengguna_username UNIQUE (username),
  CONSTRAINT uq_pengguna_siswa    UNIQUE (id_siswa),
  CONSTRAINT uq_pengguna_guru     UNIQUE (id_guru),
  CONSTRAINT fk_pengguna_siswa FOREIGN KEY (id_siswa) REFERENCES siswa (id_siswa),
  CONSTRAINT fk_pengguna_guru  FOREIGN KEY (id_guru)  REFERENCES guru  (id_guru),
  CONSTRAINT ck_pengguna_peran CHECK (
       (peran = 'siswa' AND id_siswa IS NOT NULL AND id_guru IS NULL)
    OR (peran = 'guru'  AND id_guru  IS NOT NULL AND id_siswa IS NULL)
    OR (peran = 'admin' AND id_siswa IS NULL     AND id_guru IS NULL)
  )
);

-- ---------------------------------------------------------------------
-- 3. SESI PERTEMUAN
-- ---------------------------------------------------------------------
CREATE TABLE sesi_pertemuan (
  id_sesi      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_mapel     INT  NOT NULL,
  tanggal      DATE NOT NULL,
  jam_mulai    TIME NOT NULL,
  jam_selesai  TIME NOT NULL,
  topik        VARCHAR(200),
  CONSTRAINT uq_sesi UNIQUE (id_mapel, tanggal, jam_mulai),
  CONSTRAINT fk_sesi_mapel FOREIGN KEY (id_mapel) REFERENCES mata_pelajaran (id_mapel),
  CONSTRAINT ck_sesi_jam CHECK (jam_selesai > jam_mulai)
);

-- ---------------------------------------------------------------------
-- 4. SURAT IZIN (metadata berkas; file fisik disimpan di storage/server)
-- ---------------------------------------------------------------------
CREATE TABLE surat_izin (
  id_surat            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_siswa            INT          NOT NULL,
  jenis_izin          VARCHAR(5)   NOT NULL,
  tanggal_mulai       DATE         NOT NULL,
  tanggal_selesai     DATE         NOT NULL,
  alasan              VARCHAR(500) NOT NULL,
  nama_file_asli      VARCHAR(255) NOT NULL,
  path_file           VARCHAR(500) NOT NULL,
  tipe_mime           VARCHAR(50)  NOT NULL,
  ukuran_byte         INT          NOT NULL,
  diunggah_pada       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  status_verifikasi   VARCHAR(10)  NOT NULL DEFAULT 'menunggu',
  diverifikasi_oleh   INT,
  diverifikasi_pada   TIMESTAMPTZ,
  catatan_verifikasi  VARCHAR(300),
  CONSTRAINT uq_surat_path        UNIQUE (path_file),
  CONSTRAINT uq_surat_id_siswa    UNIQUE (id_surat, id_siswa),
  CONSTRAINT fk_surat_siswa       FOREIGN KEY (id_siswa) REFERENCES siswa (id_siswa),
  CONSTRAINT fk_surat_verifikator FOREIGN KEY (diverifikasi_oleh) REFERENCES pengguna (id_pengguna),
  CONSTRAINT ck_surat_jenis   CHECK (jenis_izin IN ('izin','sakit')),
  CONSTRAINT ck_surat_tanggal CHECK (tanggal_selesai >= tanggal_mulai),
  CONSTRAINT ck_surat_mime    CHECK (tipe_mime IN ('application/pdf','image/jpeg','image/png')),
  CONSTRAINT ck_surat_ukuran  CHECK (ukuran_byte BETWEEN 1 AND 2097152),   -- maks 2 MB
  CONSTRAINT ck_surat_status  CHECK (status_verifikasi IN ('menunggu','disetujui','ditolak')),
  CONSTRAINT ck_surat_verif   CHECK (status_verifikasi = 'menunggu' OR diverifikasi_oleh IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- 5. ABSENSI
-- FK komposit (id_surat, id_siswa) memastikan surat yang dipakai benar-benar
-- milik siswa yang sama. Bila id_surat NULL, pemeriksaan ini dilewati.
-- ---------------------------------------------------------------------
CREATE TABLE absensi (
  id_absensi    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sesi       INT      NOT NULL,
  id_siswa      INT      NOT NULL,
  id_status     SMALLINT NOT NULL,
  id_surat      INT,
  dicatat_pada  TIMESTAMPTZ NOT NULL DEFAULT now(),
  catatan       VARCHAR(200),
  CONSTRAINT uq_absensi UNIQUE (id_sesi, id_siswa),
  CONSTRAINT fk_absensi_sesi   FOREIGN KEY (id_sesi)   REFERENCES sesi_pertemuan (id_sesi) ON DELETE CASCADE,
  CONSTRAINT fk_absensi_siswa  FOREIGN KEY (id_siswa)  REFERENCES siswa (id_siswa),
  CONSTRAINT fk_absensi_status FOREIGN KEY (id_status) REFERENCES status_kehadiran (id_status),
  CONSTRAINT fk_absensi_surat  FOREIGN KEY (id_surat, id_siswa) REFERENCES surat_izin (id_surat, id_siswa)
);

-- ---------------------------------------------------------------------
-- 6. INDEKS (PostgreSQL TIDAK membuat indeks otomatis untuk kolom FK)
-- ---------------------------------------------------------------------
CREATE INDEX idx_mapel_guru      ON mata_pelajaran (id_guru);
CREATE INDEX idx_sesi_tanggal    ON sesi_pertemuan (tanggal);
CREATE INDEX idx_absensi_siswa   ON absensi (id_siswa);
CREATE INDEX idx_absensi_status  ON absensi (id_status);
CREATE INDEX idx_absensi_surat   ON absensi (id_surat) WHERE id_surat IS NOT NULL;
CREATE INDEX idx_surat_siswa     ON surat_izin (id_siswa);
CREATE INDEX idx_surat_menunggu  ON surat_izin (diunggah_pada) WHERE status_verifikasi = 'menunggu';

-- =====================================================================
-- DATA AWAL WAJIB: STATUS KEHADIRAN
-- =====================================================================
INSERT INTO status_kehadiran (id_status, kode, nama_status) VALUES
  (1, 'H', 'Hadir'),
  (2, 'I', 'Izin'),
  (3, 'S', 'Sakit'),
  (4, 'A', 'Alpa');

-- =====================================================================
-- DATA CONTOH (OPSIONAL, untuk uji query; jalankan hanya pada DB baru)
-- =====================================================================
INSERT INTO guru (nip, nama_guru) VALUES ('198001012005011001', 'Budi Santoso');

INSERT INTO siswa (nis, nama_siswa, jenis_kelamin) VALUES
  ('2026001', 'Adi Pratama',  'L'),
  ('2026002', 'Bunga Lestari','P'),
  ('2026003', 'Citra Dewi',   'P');

INSERT INTO mata_pelajaran (nama_mapel, id_guru) VALUES ('Matematika', 1);

INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai, topik) VALUES
  (1, '2026-09-14', '07:00', '08:30', 'Aljabar dasar'),
  (1, '2026-09-15', '07:00', '08:30', 'Persamaan linear'),
  (1, '2026-09-16', '07:00', '08:30', 'Pertidaksamaan');

INSERT INTO surat_izin (id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan,
                        nama_file_asli, path_file, tipe_mime, ukuran_byte)
VALUES (2, 'sakit', '2026-09-15', '2026-09-16', 'Demam, istirahat sesuai anjuran dokter',
        'surat_dokter.pdf', 'uploads/surat/2026/09/9f1c2a7e.pdf', 'application/pdf', 150000);

INSERT INTO absensi (id_sesi, id_siswa, id_status, id_surat) VALUES
  (1, 1, 1, NULL), (1, 2, 1, NULL), (1, 3, 1, NULL),
  (2, 1, 1, NULL), (2, 2, 3, 1),    (2, 3, 4, NULL),
  (3, 1, 1, NULL), (3, 2, 3, 1),    (3, 3, 1, NULL);

-- =====================================================================
-- QUERY REKAP KEHADIRAN PER SISWA PER BULAN
-- =====================================================================

-- A. Semua bulan, hanya dari data absensi yang sudah tercatat (dibuat VIEW)
CREATE OR REPLACE VIEW v_rekap_kehadiran_bulanan AS
SELECT s.nis,
       s.nama_siswa,
       to_char(sp.tanggal, 'YYYY-MM')                          AS bulan,
       COUNT(*) FILTER (WHERE st.kode = 'H')                   AS hadir,
       COUNT(*) FILTER (WHERE st.kode = 'I')                   AS izin,
       COUNT(*) FILTER (WHERE st.kode = 'S')                   AS sakit,
       COUNT(*) FILTER (WHERE st.kode = 'A')                   AS alpa,
       COUNT(*)                                                AS total_tercatat,
       ROUND(100.0 * COUNT(*) FILTER (WHERE st.kode = 'H')
             / NULLIF(COUNT(*), 0), 1)                         AS persen_hadir
FROM absensi a
JOIN siswa            s  ON s.id_siswa   = a.id_siswa
JOIN sesi_pertemuan   sp ON sp.id_sesi   = a.id_sesi
JOIN status_kehadiran st ON st.id_status = a.id_status
GROUP BY s.id_siswa, s.nis, s.nama_siswa, to_char(sp.tanggal, 'YYYY-MM');

COMMIT;

SELECT * FROM v_rekap_kehadiran_bulanan ORDER BY bulan, nama_siswa;

-- B. Satu bulan tertentu, mencakup SEMUA siswa aktif dan sesi yang belum diabsen
--    Ganti tanggal 1 pada dua tempat di bawah dengan bulan yang diinginkan.
SELECT s.nis,
       s.nama_siswa,
       COUNT(*) FILTER (WHERE st.kode = 'H')       AS hadir,
       COUNT(*) FILTER (WHERE st.kode = 'I')       AS izin,
       COUNT(*) FILTER (WHERE st.kode = 'S')       AS sakit,
       COUNT(*) FILTER (WHERE st.kode = 'A')       AS alpa,
       COUNT(*) FILTER (WHERE a.id_absensi IS NULL) AS belum_dicatat,
       COUNT(*)                                    AS total_sesi,
       ROUND(100.0 * COUNT(*) FILTER (WHERE st.kode = 'H')
             / NULLIF(COUNT(*), 0), 1)             AS persen_hadir
FROM siswa s
CROSS JOIN sesi_pertemuan sp
LEFT JOIN absensi a           ON a.id_siswa = s.id_siswa AND a.id_sesi = sp.id_sesi
LEFT JOIN status_kehadiran st ON st.id_status = a.id_status
WHERE s.aktif
  AND sp.tanggal >= DATE '2026-09-01'
  AND sp.tanggal <  DATE '2026-09-01' + INTERVAL '1 month'
GROUP BY s.id_siswa, s.nis, s.nama_siswa
ORDER BY s.nama_siswa;

-- C. Daftar surat izin yang masih menunggu verifikasi
--    (waktu ditampilkan dalam WIB; Neon menyimpan dan menampilkan UTC secara default)
SELECT si.id_surat, s.nama_siswa, si.jenis_izin, si.tanggal_mulai, si.tanggal_selesai,
       si.alasan, si.path_file,
       si.diunggah_pada AT TIME ZONE 'Asia/Jakarta' AS diunggah_wib
FROM surat_izin si
JOIN siswa s ON s.id_siswa = si.id_siswa
WHERE si.status_verifikasi = 'menunggu'
ORDER BY si.diunggah_pada;
