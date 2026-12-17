import { bacaDump } from './baca-dump.js';
import {
    BATAS_OBAT_TEKS, bagianDariPemeriksaan, gabungPemeriksaan, petakanCpptRanap, petakanDiagnosis,
    petakanDisposisiPulang, petakanInterpretasiLab, petakanPasien, rapi, teksObat, waktuWib,
} from './pemetaan.js';

const UKURAN_KELOMPOK = 500;
const kelompok = (daftar) => Array.from({ length: Math.ceil(daftar.length / UKURAN_KELOMPOK) }, (_, i) => daftar.slice(i * UKURAN_KELOMPOK, (i + 1) * UKURAN_KELOMPOK));
const dorong = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };

/** Baca seluruh tabel yang dipetakan ke memori, diringkas per pasien dan per kunjungan. */
async function muat(jalur, kemajuan) {
    const d = {
        pasien: [], reg: [], periksa: new Map(), cppt: new Map(), kamarInap: new Map(), resumeRanap: new Map(),
        diagnosis: new Map(), prosedur: new Map(), tindakanRawat: new Map(), obat: new Map(), aturan: new Map(),
        resepRawat: new Map(), labDetail: new Map(), labPeriksa: new Map(), templateLab: new Map(), namaLab: new Map(),
        namaPenyakit: new Map(), namaIcd9: new Map(), namaPerawatan: new Map(), namaBarang: new Map(),
        encounter: new Map(), penjamin: new Map(),
        kel: new Map(), kec: new Map(), kab: new Map(), prop: new Map(), suku: new Map(), bahasa: new Map(),
    };
    const nama = (peta, kunci, kolom) => (r) => peta.set(r[kunci], r[kolom]);
    const tambahTindakan = (r) => dorong(d.tindakanRawat, r.no_rawat, {
        kode: r.kd_jenis_prw, dokter: r.kd_dokter, tgl: r.tgl_perawatan, jam: r.jam_rawat,
    });
    await bacaDump(jalur, {
        pasien: (r) => d.pasien.push(r),
        reg_periksa: (r) => d.reg.push(r),
        pemeriksaan_ralan: (r) => d.periksa.set(r.no_rawat, gabungPemeriksaan(d.periksa.get(r.no_rawat), r)),
        pemeriksaan_ranap: (r) => { const c = petakanCpptRanap(r); if (c) dorong(d.cppt, r.no_rawat, c); },
        kamar_inap: (r) => d.kamarInap.set(r.no_rawat, r),
        resume_pasien_ranap: (r) => d.resumeRanap.set(r.no_rawat, r),
        diagnosa_pasien: (r) => dorong(d.diagnosis, r.no_rawat, { kode: r.kd_penyakit, prioritas: Number(r.prioritas) }),
        prosedur_pasien: (r) => dorong(d.prosedur, r.no_rawat, { kode: r.kode, prioritas: Number(r.prioritas) }),
        rawat_jl_dr: tambahTindakan,
        rawat_jl_drpr: tambahTindakan,
        rawat_inap_dr: tambahTindakan,
        rawat_inap_pr: tambahTindakan,
        detail_pemberian_obat: (r) => dorong(d.obat, r.no_rawat, { kode: r.kode_brng, jumlah: Number(r.jml) || 0 }),
        resep_obat: nama(d.resepRawat, 'no_resep', 'no_rawat'),
        resep_dokter: (r) => d.aturan.set(`${r.no_resep}|${r.kode_brng}`, r),
        detail_periksa_lab: (r) => dorong(d.labDetail, r.no_rawat, r),
        periksa_lab: (r) => dorong(d.labPeriksa, r.no_rawat, r),
        template_laboratorium: (r) => d.templateLab.set(r.id_template, { nama: rapi(r.Pemeriksaan), satuan: rapi(r.satuan, 50) }),
        jns_perawatan_lab: nama(d.namaLab, 'kd_jenis_prw', 'nm_perawatan'),
        penyakit: nama(d.namaPenyakit, 'kd_penyakit', 'nm_penyakit'),
        icd9: nama(d.namaIcd9, 'kode', 'deskripsi_panjang'),
        jns_perawatan: nama(d.namaPerawatan, 'kd_jenis_prw', 'nm_perawatan'),
        jns_perawatan_inap: nama(d.namaPerawatan, 'kd_jenis_prw', 'nm_perawatan'),
        databarang: nama(d.namaBarang, 'kode_brng', 'nama_brng'),
        satu_sehat_encounter: nama(d.encounter, 'no_rawat', 'id_encounter'),
        penjab: nama(d.penjamin, 'kd_pj', 'png_jawab'),
        kelurahan: nama(d.kel, 'kd_kel', 'nm_kel'),
        kecamatan: nama(d.kec, 'kd_kec', 'nm_kec'),
        kabupaten: nama(d.kab, 'kd_kab', 'nm_kab'),
        propinsi: nama(d.prop, 'kd_prop', 'nm_prop'),
        suku_bangsa: nama(d.suku, 'id', 'nama_suku_bangsa'),
        bahasa_pasien: nama(d.bahasa, 'id', 'nama_bahasa'),
    }, kemajuan);
    // Aturan pakai diikat ke kunjungan lewat nomor resep.
    const aturanRawat = new Map();
    for (const r of d.aturan.values()) {
        const rawat = d.resepRawat.get(r.no_resep), aturan = rapi(r.aturan_pakai);
        if (rawat && aturan)
            aturanRawat.set(`${rawat}|${r.kode_brng}`, aturan);
    }
    d.aturanRawat = aturanRawat;
    return d;
}

const samaTglLahir = (a, b) => {
    if (!a || !b)
        return true;
    const sa = a instanceof Date ? a.toISOString().slice(0, 10) : String(a).slice(0, 10);
    const sb = b instanceof Date ? b.toISOString().slice(0, 10) : String(b).slice(0, 10);
    return sa === sb;
};

async function imporPasien(d, peta, repo, akun, laporan, maju) {
    const sudah = await repo.peta('pasien');
    const ada = await repo.pasienAda();
    const idNik = new Map(ada.filter((p) => p.nik).map((p) => [p.nik, p]));
    const idJkn = new Map(ada.filter((p) => p.jkn_nomor_kartu).map((p) => [p.jkn_nomor_kartu, p]));
    const nomorTerpakai = new Set(ada.map((p) => p.nomor_rm.toLowerCase()));
    const nikBaru = new Map(), jknBaru = new Map(), baru = [], tautan = [], gabungKe = [];
    let urutanRm = 0;
    for (const r of d.pasien) {
        const kunci = r.no_rkm_medis;
        if (/^\d{1,7}$/.test(kunci))
            urutanRm = Math.max(urutanRm, Number(kunci));
        if (sudah.has(kunci)) {
            laporan.pasien.sudah_ada++;
            continue;
        }
        const penjamin = peta.penjamin[r.kd_pj] ?? 'umum';
        const data = petakanPasien(r, {
            penjamin, penjaminNama: d.penjamin.get(r.kd_pj), suku: d.suku.get(r.suku_bangsa), bahasa: d.bahasa.get(r.bahasa_pasien),
            wilayah: [d.kel.get(r.kd_kel), d.kec.get(r.kd_kec), d.kab.get(r.kd_kab), d.prop.get(r.kd_prop)],
        });
        if (!data) {
            laporan.pasien.dilewati++;
            continue;
        }
        const cocokNikAda = data.nik && idNik.get(data.nik);
        if (cocokNikAda && samaTglLahir(cocokNikAda.tanggal_lahir, data.tanggal_lahir)) {
            tautan.push({ kunci, id: cocokNikAda.id });
            laporan.pasien.ditautkan++;
            continue;
        }
        const cocokJknAda = data.jkn_nomor_kartu && idJkn.get(data.jkn_nomor_kartu);
        if (cocokJknAda && samaTglLahir(cocokJknAda.tanggal_lahir, data.tanggal_lahir)) {
            tautan.push({ kunci, id: cocokJknAda.id });
            laporan.pasien.ditautkan++;
            continue;
        }
        const cocokNikBaru = data.nik && nikBaru.get(data.nik);
        if (cocokNikBaru && samaTglLahir(cocokNikBaru.tanggal_lahir, data.tanggal_lahir)) {
            gabungKe.push({ kunci, targetKunci: cocokNikBaru.kunci });
            laporan.pasien.digabung++;
            continue;
        }
        const cocokJknBaru = data.jkn_nomor_kartu && jknBaru.get(data.jkn_nomor_kartu);
        if (cocokJknBaru && samaTglLahir(cocokJknBaru.tanggal_lahir, data.tanggal_lahir)) {
            gabungKe.push({ kunci, targetKunci: cocokJknBaru.kunci });
            laporan.pasien.digabung++;
            continue;
        }
        if (data.nik && (idNik.has(data.nik) || nikBaru.has(data.nik))) {
            data.nik = null;
            laporan.pasien.nik_ganda_dikosongkan++;
        }
        if (data.nik)
            nikBaru.set(data.nik, { kunci, tanggal_lahir: data.tanggal_lahir });
        if (data.jkn_nomor_kartu && !jknBaru.has(data.jkn_nomor_kartu))
            jknBaru.set(data.jkn_nomor_kartu, { kunci, tanggal_lahir: data.tanggal_lahir });
        if (nomorTerpakai.has(data.nomor_rm.toLowerCase())) {
            data.nomor_rm = `KZ-${data.nomor_rm}`.slice(0, 50);
            laporan.pasien.nomor_rm_diganti++;
            if (nomorTerpakai.has(data.nomor_rm.toLowerCase())) {
                laporan.pasien.dilewati++;
                continue;
            }
        }
        nomorTerpakai.add(data.nomor_rm.toLowerCase());
        baru.push({ kunci, data });
    }
    await repo.tautkanPasien(tautan);
    for (const t of tautan)
        sudah.set(t.kunci, t.id);
    let selesai = 0;
    for (const k of kelompok(baru)) {
        for (const [kunci, id] of await repo.simpanPasien(k, akun))
            sudah.set(kunci, id);
        selesai += k.length;
        laporan.pasien.baru = selesai;
        maju('pasien', selesai, baru.length);
    }
    const tautanGabung = gabungKe.map((g) => ({ kunci: g.kunci, id: sudah.get(g.targetKunci) })).filter((g) => g.id);
    await repo.tautkanPasien(tautanGabung);
    for (const g of tautanGabung)
        sudah.set(g.kunci, g.id);
    if (urutanRm)
        await repo.sesuaikanUrutanRm(urutanRm);
    return sudah;
}

/** Susun satu kunjungan dari reg_periksa; null bila tidak layak diimpor. */
export function susunKunjungan(r, d, peta, pasienId) {
    const rawat = r.no_rawat;
    const mulai = waktuWib(r.tgl_registrasi, r.jam_reg);
    if (!mulai)
        return null;
    const bagian = bagianDariPemeriksaan(d.periksa.get(rawat));
    const diagnosis = petakanDiagnosis(d.diagnosis.get(rawat) ?? [], d.namaPenyakit);
    if (diagnosis.length)
        bagian.push(['diagnosis', { item: diagnosis }]);
    const prosedur = [...new Set([...(d.prosedur.get(rawat) ?? [])].sort((a, b) => a.prioritas - b.prioritas).map((x) => x.kode))];
    const itemTindakan = [
        ...prosedur.map((kode) => ({ kode: kode.slice(0, 20), nama: (rapi(d.namaIcd9.get(kode)) ?? kode).slice(0, 500), performer_id: null, mulai: mulai.toISOString(), selesai: null })),
        ...(d.tindakanRawat?.get(rawat) ?? []).map((t) => ({
            kode: String(t.kode ?? '').slice(0, 20),
            nama: (rapi(d.namaPerawatan?.get(t.kode)) ?? t.kode ?? '-').slice(0, 500),
            performer_id: peta.dokter[t.dokter] ?? null,
            mulai: (waktuWib(t.tgl, t.jam) ?? mulai).toISOString(),
            selesai: null,
        })),
    ];
    if (itemTindakan.length)
        bagian.push(['tindakan', { item: itemTindakan }]);
    const obat = (d.obat.get(rawat) ?? []).map((o) => ({ ...o, nama: rapi(d.namaBarang.get(o.kode)) ?? o.kode, aturan: d.aturanRawat.get(`${rawat}|${o.kode}`) }));
    if (obat.length)
        bagian.push(['obat_poli', { isi: teksObat(obat) }]);
    const cppt = [...(d.cppt?.get(rawat) ?? [])].sort((a, b) => a.dibuat_pada - b.dibuat_pada);
    const lab = (d.labDetail?.get(rawat) ?? []).map((l) => {
        const tmpl = d.templateLab?.get(l.id_template);
        const nilai = rapi(l.nilai, 200);
        if (!nilai)
            return null;
        return {
            nama: (tmpl?.nama ?? rapi(d.namaLab?.get(l.kd_jenis_prw)) ?? l.kd_jenis_prw ?? 'Pemeriksaan Lab').slice(0, 200),
            nilai,
            satuan: tmpl?.satuan ?? null,
            rujukan: rapi(l.nilai_rujukan, 200),
            interpretasi: petakanInterpretasiLab(l.keterangan),
            catatan: rapi(l.keterangan, 1000),
            waktu: waktuWib(l.tgl_periksa, l.jam) ?? mulai,
        };
    }).filter(Boolean);
    const ki = d.kamarInap?.get(rawat), res = d.resumeRanap?.get(rawat);
    const waktuKeluar = ki ? waktuWib(ki.tgl_keluar, ki.jam_keluar) : null;
    const pemulangan = ki && waktuKeluar ? {
        disposisi: petakanDisposisiPulang(res?.cara_keluar ?? ki.stts_pulang),
        kondisi_pulang: (rapi(res?.keadaan ?? ki.stts_pulang) ?? '-').slice(0, 300),
        diagnosis_akhir: (rapi(res?.diagnosa_utama ?? ki.diagnosa_akhir ?? ki.diagnosa_awal) ?? '-').slice(0, 500),
        ringkasan: rapi([res?.jalannya_penyakit, res?.pemeriksaan_penunjang, res?.hasil_laborat, res?.tindakan_dan_operasi].filter(Boolean).join('\n')) ?? '-',
        tindak_lanjut: rapi([res?.dilanjutkan, res?.ket_dilanjutkan, res?.edukasi, res?.obat_pulang].filter(Boolean).join('\n')) ?? null,
        waktu: waktuKeluar,
    } : null;
    // Pendaftaran yang belum dilayani dan tidak punya catatan apa pun belum menjadi riwayat; impor berikutnya mengambilnya.
    if (r.stts === 'Belum' && !bagian.length && !cppt.length && !lab.length && !pemulangan)
        return null;
    const poli = peta.poli[r.kd_poli] ?? {};
    return {
        kunci: rawat, idLayanan: `KZ-${rawat}`.slice(0, 30), pasienId, mulai, bagian, cppt, lab, pemulangan,
        jenis: r.status_lanjut === 'Ranap' ? 'IMP' : poli.lab ? 'LAB' : 'AMB',
        lokasiId: poli.lokasi_id ?? null, caraPembayaran: peta.penjamin[r.kd_pj] ?? 'umum',
        keluhan: d.periksa.get(rawat)?.subjek?.slice(0, 500) ?? null, encounterId: rapi(d.encounter.get(rawat), 100),
        dokterId: peta.dokter[r.kd_dokter] ?? null,
    };
}

async function imporKunjungan(d, peta, repo, akun, idPasien, laporan, maju) {
    const sudah = await repo.peta('kunjungan');
    const calon = [];
    for (const r of d.reg) {
        if (sudah.has(r.no_rawat))
            laporan.kunjungan.sudah_ada++;
        else if (r.stts === 'Batal' || !idPasien.has(r.no_rkm_medis))
            laporan.kunjungan.dilewati++;
        else
            calon.push(r);
    }
    let diproses = 0;
    for (const k of kelompok(calon)) {
        const daftar = [];
        for (const r of k) {
            const kunjungan = susunKunjungan(r, d, peta, idPasien.get(r.no_rkm_medis));
            if (kunjungan)
                daftar.push(kunjungan);
            else
                laporan.kunjungan.dilewati++;
        }
        if (daftar.length)
            await repo.simpanKunjungan(daftar, akun);
        for (const x of daftar) {
            laporan.kunjungan.baru++;
            laporan.catatan_klinis += x.bagian.length;
            laporan.cppt += x.cppt.length;
            laporan.lab += x.lab.length;
            if (x.pemulangan)
                laporan.pemulangan++;
            if (x.bagian.some(([b, isi]) => b === 'obat_poli' && isi.isi.length > BATAS_OBAT_TEKS))
                laporan.obat_teks_panjang++;
        }
        diproses += k.length;
        maju('kunjungan', diproses, calon.length);
    }
}

export const laporanKosong = () => ({
    pasien: { baru: 0, ditautkan: 0, digabung: 0, sudah_ada: 0, dilewati: 0, nik_ganda_dikosongkan: 0, nomor_rm_diganti: 0 },
    kunjungan: { baru: 0, sudah_ada: 0, dilewati: 0 }, catatan_klinis: 0, cppt: 0, lab: 0, pemulangan: 0, obat_teks_panjang: 0,
});

/** Jalankan impor. `maju(fase, selesai, total)` melaporkan kemajuan; `laporan` diisi bertahap sehingga tetap berguna bila gagal. */
export async function imporDump({ jalur, peta, repo, laporan, maju }) {
    maju('membaca', 0, 0);
    const d = await muat(jalur, (byte) => maju('membaca', byte, 0));
    const akun = await repo.akunImpor();
    const idPasien = await imporPasien(d, peta, repo, akun, laporan, maju);
    await imporKunjungan(d, peta, repo, akun, idPasien, laporan, maju);
    return laporan;
}
