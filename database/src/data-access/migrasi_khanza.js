import { baca, tulis, pool } from '../koneksi.js';
/** Akses data impor SIMRS Khanza: tabel migrasi_peta dan migrasi_impor, serta sisipan massal (`baris` = larik nilai berurutan sesuai kolom). */
export const daftarPetaMigrasi = (jenis, koneksi = pool) => baca('SELECT `kunci`, `klira_id` FROM `migrasi_peta` WHERE `jenis` = ?', [jenis], koneksi);
export const tambahBanyakPetaMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `migrasi_peta` (`jenis`, `kunci`, `klira_id`) VALUES ?', [baris], koneksi);

export const daftarPasienUntukMigrasi = (koneksi = pool) => baca('SELECT `id`, `nomor_rm`, `nik`, `jkn_nomor_kartu`, `tanggal_lahir` FROM `pasien`', [], koneksi);
export const tambahBanyakPasienUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `pasien` (`nomor_rm`, `nik`, `nama`, `nomor_hp`, `ibu_kandung`, `tempat_lahir`, `tanggal_lahir`, `jenis_kelamin`, `agama`, `suku`, `bahasa`, `pekerjaan`, `pendidikan`, `status_kawin`, `alamat`, `jkn_nomor_kartu`, `asuransi_nama`, `asuransi_nomor_polis`, `status_identitas`, `jalur_identitas`, `dibuat_oleh`, `dibuat_pada`) VALUES ?', [baris], koneksi);
export const daftarPasienMenurutNomorRm = (nomor, koneksi = pool) => baca('SELECT `id`, `nomor_rm` FROM `pasien` WHERE `nomor_rm` IN (?)', [nomor], koneksi);
export const tambahBanyakWaliUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `wali_keluarga` (`pasien_id`, `hubungan`, `nama`, `kontak`, `dibuat_oleh`) VALUES ?', [baris], koneksi);

export const tambahBanyakKunjunganUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `kunjungan` (`id_layanan`, `pasien_id`, `jenis`, `status`, `tahap_layanan`, `lokasi_id`, `cara_pembayaran`, `keluhan_singkat`, `encounter_id`, `mulai`, `selesai`, `waktu_tutup`, `dibuat_oleh`, `dibuat_pada`) VALUES ?', [baris], koneksi);
export const daftarKunjunganMenurutIdLayanan = (idLayanan, koneksi = pool) => baca('SELECT `id`, `id_layanan` FROM `kunjungan` WHERE `id_layanan` IN (?)', [idLayanan], koneksi);
/** Trigger mencatat tahap "ditutup" berwaktu sekarang; untuk riwayat impor catatan itu menyesatkan statistik lama tahap. */
export const hapusRiwayatTahapUntukMigrasi = (kunjunganIds, koneksi = pool) => tulis('DELETE FROM `riwayat_tahap_layanan` WHERE `kunjungan_id` IN (?)', [kunjunganIds], koneksi);
export const tambahBanyakPesertaUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `peserta_kunjungan` (`kunjungan_id`, `pengguna_id`, `tipe`, `mulai`, `selesai`, `dibuat_oleh`) VALUES ?', [baris], koneksi);
export const tambahBanyakPengesahanUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `pengesahan_catatan` (`entitas`, `entitas_id`, `versi`, `pengguna_id`, `jenis_akun_nama`, `waktu`, `hash`, `dibuat_oleh`) VALUES ?', [baris], koneksi);
export const tambahBanyakPemulanganUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `pemulangan` (`kunjungan_id`, `disposisi`, `kondisi_pulang`, `diagnosis_akhir`, `ringkasan`, `tindak_lanjut`, `waktu`, `dibuat_oleh`) VALUES ?', [baris], koneksi);
export const tambahOrderLabUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `order_penunjang` (`kunjungan_id`, `pasien_id`, `jenis`, `master_pemeriksaan_id`, `kode_loinc`, `nama`, `prioritas`, `catatan`, `status`, `dibuat_oleh`, `dibuat_pada`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', baris, koneksi);
export const tambahBanyakHasilLabUntukMigrasi = (baris, koneksi = pool) => tulis('INSERT INTO `hasil_penunjang` (`order_id`, `nilai`, `satuan`, `rujukan_teks`, `interpretasi`, `catatan`, `dientri_oleh`, `dientri_pada`, `validator_id`, `divalidasi_pada`) VALUES ?', [baris], koneksi);

export async function cariPenggunaImpor(username, koneksi = pool) {
    return (await baca('SELECT `id` FROM `pengguna` WHERE `username` = ? LIMIT 1', [username], koneksi))[0] ?? null;
}
export async function tambahPenggunaImpor(nama, nik, username, hash, koneksi = pool) {
    return (await tulis('INSERT INTO `pengguna` (`nama`, `nik`, `username`, `kata_sandi_hash`, `aktif`, `wajib_ganti_kredensial`) VALUES (?, ?, ?, ?, 0, 1)', [nama, nik, username, hash], koneksi)).insertId;
}
export const daftarPenggunaUntukPetaDokter = (kecuali, koneksi = pool) => baca('SELECT `id`, `nama` FROM `pengguna` WHERE `aktif` = 1 AND `username` <> ? ORDER BY `nama`', [kecuali], koneksi);
export const daftarPoliUntukPetaMigrasi = (koneksi = pool) => baca("SELECT `id`, `nama`, `kategori_poli` FROM `lokasi` WHERE `jenis` = 'poli' ORDER BY `nama`", [], koneksi);

export const ubahUrutanNomorRmMinimal = (angka, koneksi = pool) => tulis('UPDATE `urutan_nomor_rm` SET `terakhir` = GREATEST(`terakhir`, ?)', [angka], koneksi);
export const tambahUrutanNomorRmBilaKosong = (angka, koneksi = pool) => tulis('INSERT INTO `urutan_nomor_rm` (`terakhir`) SELECT ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `urutan_nomor_rm`)', [angka], koneksi);

export async function tambahImporKhanza(berkas, dibuatOleh, koneksi = pool) {
    return (await tulis("INSERT INTO `migrasi_impor` (`berkas`, `status`, `dibuat_oleh`) VALUES (?, 'berjalan', ?)", [berkas, dibuatOleh], koneksi)).insertId;
}
export const selesaiImporKhanza = (id, status, laporan, koneksi = pool) => tulis('UPDATE `migrasi_impor` SET `status` = ?, `laporan` = ?, `selesai` = CURRENT_TIMESTAMP(3) WHERE `id` = ?', [status, laporan, id], koneksi);
export const daftarImporKhanza = (koneksi = pool) => baca('SELECT `id`, `berkas`, `status`, `laporan`, `mulai`, `selesai` FROM `migrasi_impor` ORDER BY `id` DESC LIMIT 10', [], koneksi);
