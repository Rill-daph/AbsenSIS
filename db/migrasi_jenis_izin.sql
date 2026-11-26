-- Hanya untuk database Neon lama yang dibuat dari skrip SEBELUM kolom jenis_izin ada.
-- (Bila Anda menjalankan db/schema_postgresql_neon.sql versi terbaru, JANGAN jalankan berkas ini.)
ALTER TABLE surat_izin ADD COLUMN jenis_izin VARCHAR(5) NOT NULL DEFAULT 'izin';
ALTER TABLE surat_izin ALTER COLUMN jenis_izin DROP DEFAULT;
ALTER TABLE surat_izin ADD CONSTRAINT ck_surat_jenis CHECK (jenis_izin IN ('izin','sakit'));
