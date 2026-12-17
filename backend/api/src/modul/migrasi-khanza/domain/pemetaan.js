import { MAKS_NARASI, nomorWhatsapp, TANDA_VITAL } from '@klira/shared';

/** Pemetaan murni baris Khanza ke bentuk data Klira. Nilai yang tidak sah menjadi null; tidak ada nilai yang dikarang. */
const KOSONG = new Set(['', '-', '--', '.', '0000-00-00']);
export const rapi = (v, maks) => {
    const t = (v ?? '').trim();
    if (KOSONG.has(t))
        return null;
    return maks ? t.slice(0, maks) : t;
};
export function tanggalSah(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? ''))
        return null;
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '1880-01-01' ? v : null;
}
/** Tanggal dan jam Khanza (WIB) menjadi Date UTC. */
export function waktuWib(tanggal, jam) {
    if (!tanggalSah(tanggal))
        return null;
    const d = new Date(`${tanggal}T${/^\d{2}:\d{2}:\d{2}$/.test(jam ?? '') ? jam : '00:00:00'}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
}
export const nikSah = (v) => {
    const t = (v ?? '').trim();
    return /^\d{16}$/.test(t) && !/^(\d)\1{15}$/.test(t) && !t.endsWith('000000000000') ? t : null;
};
const AGAMA = { islam: 'Islam', kristen: 'Kristen', protestan: 'Kristen', katolik: 'Katolik', katholik: 'Katolik', hindu: 'Hindu', budha: 'Buddha', buddha: 'Buddha', konghucu: 'Konghucu', lainnya: 'Lainnya' };
const KAWIN = { 'belum menikah': 'Belum kawin', menikah: 'Kawin', janda: null, duda: null, 'jomblo': 'Belum kawin' };
export const nomorHp = (v) => {
    const t = (v ?? '').trim();
    return /^(\+?62|0)8[\d\s.-]{7,}$/.test(t) ? nomorWhatsapp(t) : null;
};

/** `penjamin` (hasil peta penjab): umum, jkn, atau asuransi. `wilayah`: nama kelurahan, kecamatan, kabupaten, provinsi. */
export function petakanPasien(r, { penjamin, penjaminNama, wilayah = [], bahasa, suku, pekerjaanNama }) {
    const nomorRm = rapi(r.no_rkm_medis, 50);
    const nama = rapi(r.nm_pasien, 200);
    const tanggalLahir = tanggalSah(r.tgl_lahir);
    const jenisKelamin = { L: 'laki_laki', P: 'perempuan' }[r.jk];
    if (!nomorRm || !nama || !tanggalLahir || !jenisKelamin)
        return null;
    const alamat = [rapi(r.alamat), ...wilayah.map((w) => rapi(w))].filter(Boolean).join(', ').slice(0, 1000) || null;
    const peserta = rapi(r.no_peserta, 50);
    const hubungan = rapi(r.keluarga, 100);
    const namaWali = rapi(r.namakeluarga, 200);
    return {
        nomor_rm: nomorRm, nik: nikSah(r.no_ktp), nama, nomor_hp: nomorHp(r.no_tlp), ibu_kandung: rapi(r.nm_ibu, 200),
        tempat_lahir: rapi(r.tmp_lahir, 100), tanggal_lahir: tanggalLahir, jenis_kelamin: jenisKelamin,
        agama: AGAMA[(r.agama ?? '').trim().toLowerCase()] ?? rapi(r.agama, 50), suku: rapi(suku, 100), bahasa: rapi(bahasa, 100),
        pekerjaan: rapi(pekerjaanNama ?? r.pekerjaan, 100), pendidikan: rapi(r.pnd, 100),
        status_kawin: KAWIN[(r.stts_nikah ?? '').trim().toLowerCase()] ?? null, alamat,
        jkn_nomor_kartu: /^\d{13}$/.test(peserta ?? '') && penjamin !== 'asuransi' ? peserta : null,
        asuransi_nama: penjamin === 'asuransi' ? rapi(penjaminNama, 100) : null,
        asuransi_nomor_polis: penjamin === 'asuransi' ? peserta : null,
        wali: namaWali && hubungan && !/^diri\s*sendiri$/i.test(hubungan) && namaWali.toLowerCase() !== nama.toLowerCase() ? { hubungan, nama: namaWali } : null,
        dibuat_pada: waktuWib(r.tgl_daftar, '00:00:00'),
    };
}

const RENTANG = Object.fromEntries(TANDA_VITAL.filter((t) => t.min !== undefined).map((t) => [t.kunci, t]));
function angka(v, kunci, bulat) {
    const t = (v ?? '').trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t))
        return null;
    const x = bulat ? Math.round(Number(t)) : Math.round(Number(t) * 10) / 10;
    const r = RENTANG[kunci];
    return x > 0 && (!r || (x >= r.min && x <= r.max)) ? x : null;
}
const KESADARAN_KHANZA = { 'compos mentis': 'compos_mentis', apatis: 'apatis', somnolence: 'somnolen', somnolen: 'somnolen', sopor: 'sopor', coma: 'koma', koma: 'koma' };
const TANPA_ALERGI = /^(tidak( ada)?|tdk( ada)?|t\.?a\.?k|disangkal|nihil|no|-+|0)\.?$/i;
const SOAP = { subjek: 'keluhan', objek: 'pemeriksaan', asesmen: 'penilaian', plan: 'rtl', instruksi: 'instruksi', evaluasi: 'evaluasi' };

/** Gabungkan baris pemeriksaan_ralan ke satu ringkasan; panggil berurutan per baris. Nilai terisi dari waktu terbaru menang. */
export function gabungPemeriksaan(lama = { waktu: {} }, r) {
    const waktu = `${r.tgl_perawatan} ${r.jam_rawat}`;
    const isi = (kunci, nilai) => {
        if (nilai === null || (lama.waktu[kunci] ?? '') > waktu)
            return;
        lama[kunci] = nilai;
        lama.waktu[kunci] = waktu;
    };
    const tensi = /^\s*(\d{2,3})\s*\/\s*(\d{2,3})/.exec(r.tensi ?? '');
    isi('sistolik', tensi ? angka(tensi[1], 'sistolik', true) : null);
    isi('diastolik', tensi ? angka(tensi[2], 'diastolik', true) : null);
    isi('suhu', angka(r.suhu_tubuh, 'suhu'));
    isi('nadi', angka(r.nadi, 'nadi', true));
    isi('respirasi', angka(r.respirasi, 'respirasi', true));
    isi('tinggi_badan', angka(r.tinggi, 'tinggi_badan'));
    isi('berat_badan', angka(r.berat, 'berat_badan'));
    isi('lingkar_perut', angka(r.lingkar_perut, 'lingkar_perut'));
    isi('spo2', angka(r.spo2, 'spo2', true));
    isi('gcs', angka(r.gcs, 'gcs', true));
    for (const [bagian, asal] of Object.entries(SOAP))
        isi(bagian, rapi(r[asal]));
    const alergi = rapi(r.alergi, 500);
    isi('alergi', alergi && !TANPA_ALERGI.test(alergi) ? alergi : null);
    // Kesadaran punya nilai bawaan di Khanza; baru bermakna bila ada pengukuran lain di baris yang sama.
    isi('kesadaran', KESADARAN_KHANZA[(r.kesadaran ?? '').trim().toLowerCase()] ?? null);
    return lama;
}
const VITAL = ['suhu', 'sistolik', 'diastolik', 'nadi', 'respirasi', 'tinggi_badan', 'berat_badan', 'lingkar_perut', 'spo2', 'gcs'];
/** Ringkasan pemeriksaan menjadi daftar bagian klinis Klira yang benar-benar berisi. */
export function bagianDariPemeriksaan(p) {
    if (!p)
        return [];
    const hasil = [];
    if (VITAL.some((k) => p[k] !== undefined))
        hasil.push(['tanda_vital', Object.fromEntries([...VITAL, 'kesadaran'].map((k) => [k, p[k] ?? null]))]);
    for (const bagian of Object.keys(SOAP))
        if (p[bagian])
            hasil.push([bagian, { isi: p[bagian] }]);
    if (p.alergi)
        hasil.push(['keperawatan', { alergi: p.alergi }]);
    return hasil;
}

/** Diagnosis satu kunjungan: urut prioritas, kode ganda dibuang, hanya yang pertama menjadi utama. */
export function petakanDiagnosis(daftar, namaPenyakit) {
    const kode = [...new Set([...daftar].sort((a, b) => a.prioritas - b.prioritas).map((d) => d.kode))];
    return kode.map((k, i) => ({ kode: k.slice(0, 20), nama: (rapi(namaPenyakit.get(k)) ?? k).slice(0, 500), peran: i === 0 ? 'utama' : 'penyerta', snomed: null }));
}
/** Riwayat obat menjadi teks "Nama x jumlah (aturan pakai)". Teks panjang tidak dipotong agar tidak ada obat yang hilang. */
export function teksObat(daftar) {
    const total = new Map();
    for (const o of daftar)
        total.set(o.kode, (total.get(o.kode) ?? { ...o, jumlah: 0 }));
    for (const o of daftar)
        total.get(o.kode).jumlah += o.jumlah;
    return [...total.values()].map((o) => `${o.nama} x ${o.jumlah}${o.aturan ? ` (${o.aturan})` : ''}`).join('\n');
}
export const BATAS_OBAT_TEKS = MAKS_NARASI.obat_poli;

const bersihNama = (s) => (s ?? '').toLowerCase().replace(/\b(dr|drg|dokter|sp\.?\s*[a-z]+|s\.?ked|m\.?kes)\b\.?/g, '').replace(/[^a-z]/g, '');
/** Saran awal pemetaan; operator tetap dapat mengubahnya sebelum impor. */
export function sarankanPoli(poli, lokasi) {
    const t = `${poli.kode} ${poli.nama}`.toLowerCase();
    const kategori = /gigi/.test(t) ? 'gigi' : /kia|kandungan|kebidanan|anak/.test(t) ? 'kia' : /igd|ugd|darurat/.test(t) ? 'ugd' : /umum|umu/.test(t) ? 'umum' : null;
    return kategori ? lokasi.find((l) => l.kategori_poli === kategori)?.id ?? null : null;
}
export const poliLab = (poli) => /\blab/i.test(`${poli.kode} ${poli.nama}`);
export function sarankanPenjamin(p) {
    const t = `${p.kode} ${p.nama}`;
    return /bpj|jkn|kis\b/i.test(t) ? 'jkn' : /asuransi/i.test(t) ? 'asuransi' : 'umum';
}
export function sarankanDokter(dokter, pengguna) {
    const n = bersihNama(dokter.nama);
    return n ? pengguna.find((u) => bersihNama(u.nama) === n)?.id ?? null : null;
}

const DISPOSISI_PULANG = [
    [/meninggal.*(<|kurang|48|< 48)/i, 'exp-lt48h'],
    [/meninggal/i, 'exp-gt48h'],
    [/paksa|aps|sendiri/i, 'aadvice'],
    [/rujuk|pindah/i, 'other-hcf'],
    [/sembuh|membaik|izin|pulang|sehat/i, 'home'],
];

/** Petakan status pulang Khanza ke enum disposisi Klira. */
export function petakanDisposisiPulang(stts) {
    const t = rapi(stts) ?? '';
    return DISPOSISI_PULANG.find(([re]) => re.test(t))?.[1] ?? 'oth';
}

/** Petakan satu baris pemeriksaan_ranap menjadi objek CPPT untuk tabel pemeriksaan. */
export function petakanCpptRanap(r) {
    const waktu = waktuWib(r.tgl_perawatan, r.jam_rawat);
    if (!waktu)
        return null;
    const g = gabungPemeriksaan(undefined, r);
    const subjek = g.subjek ?? null, objek = g.objek ?? null, asesmen = g.asesmen ?? null, plan = g.plan ?? null;
    if (!subjek && !objek && !asesmen && !plan && !g.instruksi && !g.evaluasi && VITAL.every((k) => g[k] === undefined))
        return null;
    return {
        dibuat_pada: waktu,
        subjek: subjek ?? '-',
        objek: objek ?? '-',
        asesmen: asesmen ?? '-',
        plan: plan ?? '-',
        instruksi: g.instruksi ?? null,
        evaluasi: g.evaluasi ?? null,
        suhu: g.suhu ?? null,
        tensi_sistol: g.sistolik ?? null,
        tensi_diastol: g.diastolik ?? null,
        nadi: g.nadi ?? null,
        respirasi: g.respirasi ?? null,
        tinggi: g.tinggi_badan ?? null,
        berat: g.berat_badan ?? null,
        lingkar_perut: g.lingkar_perut ?? null,
        spo2: g.spo2 ?? null,
        gcs: g.gcs ?? null,
        kesadaran: g.kesadaran ?? null,
        alergi: g.alergi ?? null,
    };
}

/** Petakan keterangan hasil lab Khanza ke interpretasi Klira. */
export function petakanInterpretasiLab(ket) {
    const t = (ket ?? '').trim().toLowerCase();
    if (/kritis|critical/.test(t))
        return 'kritis';
    if (/^(h|high|tinggi|\+)$/.test(t) || /tinggi/.test(t))
        return 'tinggi';
    if (/^(l|low|rendah|-)$/.test(t) || /rendah/.test(t))
        return 'rendah';
    return 'normal';
}
