-- NIK ibu untuk pasien bayi baru lahir (jalur identitas 'bayi'): identitas bayi di SATUSEHAT memakai NIK ibu.
ALTER TABLE `pasien` ADD COLUMN `nik_ibu` VARCHAR(16) NULL AFTER `nomor_kitas`;
