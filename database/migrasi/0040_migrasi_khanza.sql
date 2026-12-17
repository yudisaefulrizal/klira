-- Impor data SIMRS Khanza: peta kunci Khanza ke id Klira (impor ulang tidak menggandakan data) dan riwayat impor.
CREATE TABLE `migrasi_peta` (
    `jenis` VARCHAR(20) NOT NULL,
    `kunci` VARCHAR(40) NOT NULL,
    `klira_id` INTEGER NOT NULL,

    PRIMARY KEY (`jenis`, `kunci`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `migrasi_impor` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `berkas` VARCHAR(255) NOT NULL,
    `status` VARCHAR(20) NOT NULL,
    `laporan` LONGTEXT NULL,
    `dibuat_oleh` INTEGER NULL,
    `mulai` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `selesai` DATETIME(3) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
