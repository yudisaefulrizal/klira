import { randomBytes } from 'node:crypto';
import * as db from '@klira/db';
import { bacaVersi, tulisIsi } from '../../klinis/data-access/repositori.js';
import { hashIsi } from '../../rekam-medis/domain/pengesahan.js';

/**
 * Akun penanda data impor: nonaktif dan kata sandinya acak, sehingga tidak dapat dipakai masuk. Pengesahan catatan impor
 * atas nama akun ini agar tidak ada dokter yang tampak mengesahkan catatan yang tidak ia sahkan di Klira.
 */
export const AKUN_IMPOR = { username: 'impor-khanza', nama: 'Impor SIMRS Khanza', nik: '9999999999999999', label: 'Impor data (bukan tanda tangan)' };

export class RepositoriMigrasiKhanzaMysql {
    poli() {
        return db.daftarPoliUntukPetaMigrasi();
    }
    pengguna() {
        return db.daftarPenggunaUntukPetaDokter(AKUN_IMPOR.username);
    }
    async akunImpor() {
        const ada = await db.cariPenggunaImpor(AKUN_IMPOR.username);
        return ada?.id ?? db.tambahPenggunaImpor(AKUN_IMPOR.nama, AKUN_IMPOR.nik, AKUN_IMPOR.username, await db.hashKataSandi(randomBytes(32).toString('hex')));
    }
    async peta(jenis) {
        return new Map((await db.daftarPetaMigrasi(jenis)).map((b) => [b.kunci, b.klira_id]));
    }
    pasienAda() {
        return db.daftarPasienUntukMigrasi();
    }
    /** Tautan pasien Khanza ke pasien yang sudah ada di Klira. */
    async tautkanPasien(pasangan) {
        if (pasangan.length)
            await db.tambahBanyakPetaMigrasi(pasangan.map((p) => ['pasien', p.kunci, p.id]));
    }
    /** Satu kelompok pasien dalam satu transaksi; mengembalikan Map kunci Khanza -> id Klira. */
    simpanPasien(daftar, akun) {
        return db.transaksi(async (tx) => {
            await db.tambahBanyakPasienUntukMigrasi(daftar.map(({ data: d }) => [
                d.nomor_rm, d.nik, d.nama, d.nomor_hp, d.ibu_kandung, d.tempat_lahir, d.tanggal_lahir, d.jenis_kelamin, d.agama, d.suku, d.bahasa,
                d.pekerjaan, d.pendidikan, d.status_kawin, d.alamat, d.jkn_nomor_kartu, d.asuransi_nama, d.asuransi_nomor_polis,
                d.nik ? 'lengkap' : 'sementara', d.nik ? 'nik' : 'tanpa_identitas', akun, d.dibuat_pada ?? new Date(),
            ]), tx);
            const idRm = new Map((await db.daftarPasienMenurutNomorRm(daftar.map((x) => x.data.nomor_rm), tx)).map((b) => [b.nomor_rm.toLowerCase(), b.id]));
            const hasil = new Map(daftar.map((x) => [x.kunci, idRm.get(x.data.nomor_rm.toLowerCase())]));
            const wali = daftar.filter((x) => x.data.wali).map((x) => [hasil.get(x.kunci), x.data.wali.hubungan, x.data.wali.nama, null, akun]);
            if (wali.length)
                await db.tambahBanyakWaliUntukMigrasi(wali, tx);
            await db.tambahBanyakPetaMigrasi([...hasil].map(([kunci, id]) => ['pasien', kunci, id]), tx);
            return hasil;
        });
    }
    /** Satu kelompok kunjungan beserta catatan klinis dan pengesahannya dalam satu transaksi. */
    simpanKunjungan(daftar, akun) {
        return db.transaksi(async (tx) => {
            await db.tambahBanyakKunjunganUntukMigrasi(daftar.map((k) => [
                k.idLayanan, k.pasienId, k.jenis, 'finished', 'ditutup', k.lokasiId, k.caraPembayaran, k.keluhan, k.encounterId,
                k.mulai, k.mulai, k.mulai, akun, k.mulai,
            ]), tx);
            const id = new Map((await db.daftarKunjunganMenurutIdLayanan(daftar.map((k) => k.idLayanan), tx)).map((b) => [b.id_layanan, b.id]));
            await db.hapusRiwayatTahapUntukMigrasi([...id.values()], tx);
            const peserta = [], pengesahan = [], pemulangan = [];
            for (const k of daftar) {
                const kunjunganId = id.get(k.idLayanan);
                if (k.dokterId)
                    peserta.push([kunjunganId, k.dokterId, 'ATND', k.mulai, k.mulai, akun]);
                for (const [bagian, isi] of k.bagian) {
                    // Alergi disimpan sendiri: penulis bagian keperawatan akan mengisi "tidak nyeri" yang tidak ada di data asal.
                    if (bagian === 'keperawatan')
                        await db.tambahPemeriksaan({ kunjungan_id: kunjunganId, versi: 1, dibuat_oleh: akun, jenis: 'ralan', bagian, alergi: isi.alergi }, tx);
                    else
                        await tulisIsi(tx, bagian, isi, kunjunganId, 1, akun, k.mulai);
                    pengesahan.push([bagian, kunjunganId, 1, akun, AKUN_IMPOR.label, k.mulai, hashIsi(await bacaVersi(tx, bagian, kunjunganId, 1)), akun]);
                }
                for (const c of k.cppt ?? []) {
                    const { id: cpptId } = await db.tambahPemeriksaan({ kunjungan_id: kunjunganId, jenis: 'cppt', bagian: 'cppt', versi: 1, ...c, dibuat_oleh: akun }, tx);
                    pengesahan.push(['cppt', cpptId, 1, akun, AKUN_IMPOR.label, c.dibuat_pada, hashIsi({ ...c, jenis: 'cppt' }), akun]);
                }
                if (k.pemulangan) {
                    const p = k.pemulangan;
                    pemulangan.push([kunjunganId, p.disposisi, p.kondisi_pulang, p.diagnosis_akhir, p.ringkasan, p.tindak_lanjut, p.waktu, akun]);
                }
                if (k.lab?.length) {
                    const hasilLab = [];
                    for (const l of k.lab) {
                        const res = await db.tambahOrderLabUntukMigrasi([kunjunganId, k.pasienId, 'lab', null, null, l.nama, 'rutin', null, 'divalidasi', akun, l.waktu], tx);
                        hasilLab.push([res.insertId, l.nilai, l.satuan, l.rujukan, l.interpretasi, l.catatan, akun, l.waktu, akun, l.waktu]);
                    }
                    await db.tambahBanyakHasilLabUntukMigrasi(hasilLab, tx);
                }
            }
            if (peserta.length)
                await db.tambahBanyakPesertaUntukMigrasi(peserta, tx);
            if (pemulangan.length)
                await db.tambahBanyakPemulanganUntukMigrasi(pemulangan, tx);
            if (pengesahan.length)
                await db.tambahBanyakPengesahanUntukMigrasi(pengesahan, tx);
            await db.tambahBanyakPetaMigrasi(daftar.map((k) => ['kunjungan', k.kunci, id.get(k.idLayanan)]), tx);
        });
    }
    async sesuaikanUrutanRm(angka) {
        await db.tambahUrutanNomorRmBilaKosong(angka);
        await db.ubahUrutanNomorRmMinimal(angka);
    }
    mulaiImpor(berkas, oleh) {
        return db.tambahImporKhanza(berkas, oleh);
    }
    selesaiImpor(id, status, laporan) {
        return db.selesaiImporKhanza(id, status, JSON.stringify(laporan));
    }
    async riwayat() {
        return (await db.daftarImporKhanza()).map((r) => ({ ...r, laporan: r.laporan ? JSON.parse(r.laporan) : null }));
    }
}
