-- Resource SATUSEHAT yang sudah terkirim per kunjungan: {kunci: {tipe, id, sidik, badan, dihapus?}}.
-- Dipakai untuk mengirim perubahan sesudah terkirim (PUT yang berubah, POST yang baru, entered-in-error yang dihapus).
ALTER TABLE `kunjungan` ADD COLUMN `satusehat_terkirim` JSON NULL;
