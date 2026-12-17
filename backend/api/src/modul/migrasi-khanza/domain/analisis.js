import { bacaDump } from './baca-dump.js';
import { nikSah, petakanPasien, rapi, tanggalSah } from './pemetaan.js';

const ISI_TABEL = ['pemeriksaan_ralan', 'pemeriksaan_ranap', 'kamar_inap', 'diagnosa_pasien', 'prosedur_pasien', 'rawat_jl_dr', 'rawat_inap_dr', 'detail_pemberian_obat', 'detail_periksa_lab'];
/** Tabel berisi yang sengaja tidak diimpor; ditampilkan apa adanya agar operator tahu apa yang tertinggal. */
const TIDAK_DIIMPOR = {
    billing: 'Rincian tagihan', jurnal: 'Jurnal akuntansi', riwayat_barang_medis: 'Mutasi stok obat', databarang: null,
};

/** Ringkasan isi dump untuk layar pemetaan: jumlah, rentang tanggal, poli, penjamin, dan dokter beserta jumlah kunjungannya. */
export async function analisisDump(jalur, kemajuan) {
    const jumlah = { pasien: 0, kunjungan: 0, batal: 0 };
    for (const t of [...ISI_TABEL, ...Object.keys(TIDAK_DIIMPOR)])
        jumlah[t] = 0;
    const master = { poli: new Map(), penjamin: new Map(), dokter: new Map() };
    const pakai = { poli: new Map(), penjamin: new Map(), dokter: new Map() };
    const mutu = { pasien_tanpa_nik: 0, nik_ganda: 0, pasien_tidak_lengkap: 0 };
    const nik = new Set();
    let dari = null, sampai = null;
    const tambah = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
    const penerima = {
        pasien(r) {
            jumlah.pasien++;
            if (!petakanPasien(r, { penjamin: 'umum' }))
                mutu.pasien_tidak_lengkap++;
            const n = nikSah(r.no_ktp);
            if (!n)
                mutu.pasien_tanpa_nik++;
            else if (nik.has(n))
                mutu.nik_ganda++;
            else
                nik.add(n);
        },
        reg_periksa(r) {
            jumlah.kunjungan++;
            if (r.stts === 'Batal')
                jumlah.batal++;
            const t = tanggalSah(r.tgl_registrasi);
            if (t) {
                if (!dari || t < dari)
                    dari = t;
                if (!sampai || t > sampai)
                    sampai = t;
            }
            tambah(pakai.poli, r.kd_poli);
            tambah(pakai.penjamin, r.kd_pj);
            tambah(pakai.dokter, r.kd_dokter);
        },
        poliklinik: (r) => master.poli.set(r.kd_poli, r.nm_poli),
        penjab: (r) => master.penjamin.set(r.kd_pj, r.png_jawab),
        dokter: (r) => master.dokter.set(r.kd_dokter, r.nm_dokter),
    };
    for (const t of [...ISI_TABEL, ...Object.keys(TIDAK_DIIMPOR)])
        penerima[t] = () => { jumlah[t]++; };
    const { database } = await bacaDump(jalur, penerima, kemajuan);
    const daftar = (jenis) => [...pakai[jenis]].map(([kode, n]) => ({ kode, nama: rapi(master[jenis].get(kode)) ?? kode, jumlah: n })).sort((a, b) => b.jumlah - a.jumlah);
    return {
        database, dari, sampai, jumlah, mutu,
        poli: daftar('poli'), penjamin: daftar('penjamin'), dokter: daftar('dokter'),
        tidak_diimpor: Object.entries(TIDAK_DIIMPOR).filter(([t, label]) => label && jumlah[t]).map(([t, label]) => ({ label, jumlah: jumlah[t] })),
    };
}
