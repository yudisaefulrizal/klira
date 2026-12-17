import { GalatIntegrasi } from '../galat.js';

const LAYANAN = 'satusehat';
const URL_NIK = 'https://fhir.kemkes.go.id/id/nik';
/** Identifier resmi dari SATUSEHAT; data buatan pihak lain dengan NIK yang sama tidak memilikinya (teruji di sandbox, 26 Nov 2026). */
const IDENTIFIER_RESMI = {
    Patient: 'https://fhir.kemkes.go.id/id/ihs-number',
    Practitioner: 'https://fhir.kemkes.go.id/id/nakes-his-number',
};
const BATAS_WAKTU_MS = 30000;
/** Token dianggap habis sedikit sebelum waktunya agar tidak terpakai saat sudah kedaluwarsa di server. */
const MARGIN_TOKEN_MS = 60000;
/** Bundle kunjungan bisa diproses lebih dari 30 detik di sandbox dan tetap tersimpan walau dijawab 502 (teruji 26 Nov 2026). */
const BATAS_WAKTU_BUNDLE_MS = 90000;

/** Pesan dari OperationOutcome: details.text, lalu diagnostics, lalu details.coding[0].display. */
export function pesanOperationOutcome(badan) {
    if (!badan || badan.resourceType !== 'OperationOutcome' || !Array.isArray(badan.issue))
        return [];
    return badan.issue
        .map((i) => i.details?.text ?? i.diagnostics ?? i.details?.coding?.[0]?.display)
        .filter(Boolean)
        .map(String);
}

/**
 * {tipe, id} satu entri respons transaksi, atau null. SATUSEHAT mengisi `resourceType` dan `resourceID`;
 * cadangannya `location`, berupa URL lengkap atau jalur relatif, dengan atau tanpa `/_history/{versi}`.
 */
function sumberDariRespons(r) {
    if (r?.resourceType && r.resourceID)
        return { tipe: r.resourceType, id: r.resourceID };
    const cocok = /(?:^|\/)([A-Z][A-Za-z]+)\/([^/]+)(?:\/_history\/[^/]+)?$/.exec(r?.location ?? '');
    return cocok ? { tipe: cocok[1], id: cocok[2] } : null;
}

const tanpaGarisAkhir = (url) => url.replace(/\/+$/, '');

/**
 * Klien SATUSEHAT (OAuth2 client_credentials + FHIR R4).
 * `fetchFn` dan `sekarang` dapat diganti untuk uji. Tidak ada keadaan selain token yang disimpan di memori.
 */
export function buatKlienSatusehat({ baseUrl, clientId, clientSecret, organizationId, fetchFn = globalThis.fetch, sekarang = Date.now, batasWaktuMs = BATAS_WAKTU_MS }) {
    if (!baseUrl || !clientId || !clientSecret || !organizationId)
        throw new GalatIntegrasi('Konfigurasi SATUSEHAT belum lengkap (base_url, client_id, client_secret, organization_id).', { layanan: LAYANAN });
    const dasar = tanpaGarisAkhir(baseUrl);
    const dasarUrl = dasar;
    const fhir = `${dasar}/fhir-r4/v1`;
    let tokenCache = null;

    async function kirim(url, init, batas = batasWaktuMs) {
        let respons;
        try {
            respons = await fetchFn(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(batas) });
        }
        catch {
            throw new GalatIntegrasi('SATUSEHAT tidak dapat dihubungi. Coba lagi sebentar lagi.', { layanan: LAYANAN, jaringan: true });
        }
        const teks = await respons.text();
        let badan = null;
        try {
            badan = teks ? JSON.parse(teks) : null;
        }
        catch {
            badan = null;
        }
        return { status: respons.status, ok: respons.ok, badan };
    }

    async function token(paksa = false) {
        if (!paksa && tokenCache && tokenCache.habisPada > sekarang())
            return tokenCache.nilai;
        const { status, ok, badan } = await kirim(`${dasar}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret }),
        });
        if (!ok || !badan?.access_token) {
            const rincian = pesanOperationOutcome(badan);
            throw new GalatIntegrasi(rincian[0] ?? 'SATUSEHAT menolak kredensial.', { layanan: LAYANAN, status, rincian });
        }
        const detik = Number(badan.expires_in);
        tokenCache = { nilai: badan.access_token, habisPada: sekarang() + (Number.isFinite(detik) ? detik : 0) * 1000 - MARGIN_TOKEN_MS };
        return tokenCache.nilai;
    }

    /** Panggilan FHIR bertoken; satu kali coba ulang bila token ditolak (401). */
    async function minta(metode, jalur, badan, batas) {
        const jalankan = async (paksaToken) => kirim(`${fhir}${jalur}`, {
            method: metode,
            headers: { Authorization: `Bearer ${await token(paksaToken)}`, ...(badan === undefined ? {} : { 'Content-Type': 'application/json' }) },
            body: badan === undefined ? undefined : JSON.stringify(badan),
        }, batas);
        let hasil = await jalankan(false);
        if (hasil.status === 401) {
            tokenCache = null;
            hasil = await jalankan(true);
        }
        if (!hasil.ok) {
            const rincian = pesanOperationOutcome(hasil.badan);
            throw new GalatIntegrasi(rincian[0] ?? `SATUSEHAT menolak permintaan (HTTP ${hasil.status}).`, { layanan: LAYANAN, status: hasil.status, rincian });
        }
        if (hasil.badan === null)
            throw new GalatIntegrasi('Respons SATUSEHAT tidak dapat dibaca.', { layanan: LAYANAN, status: hasil.status });
        return hasil.badan;
    }

    /**
     * Permintaan apa adanya untuk alat uji endpoint: tidak melempar untuk status non-2xx, mengembalikan badan respons mentah.
     * `dasar`: 'fhir' (/fhir-r4/v1) atau 'kfa' (/kfa-v2). Token diurus otomatis, termasuk coba ulang sekali bila 401.
     */
    async function kirimMentah({ metode, dasar: jenis = 'fhir', jalur, badan }) {
        const awal = jenis === 'kfa' ? `${dasarUrl}/kfa-v2` : fhir;
        const url = `${awal}${jalur}`;
        const jalankan = async (paksa) => kirim(url, {
            method: metode,
            headers: { Authorization: `Bearer ${await token(paksa)}`, ...(badan === undefined ? {} : { 'Content-Type': 'application/json' }) },
            body: badan === undefined ? undefined : JSON.stringify(badan),
        });
        let hasil = await jalankan(false);
        if (hasil.status === 401) {
            tokenCache = null;
            hasil = await jalankan(true);
        }
        return { status: hasil.status, url, badan: hasil.badan };
    }

    async function cariMenurutNik(tipe, nik) {
        const bundel = await minta('GET', `/${tipe}?identifier=${encodeURIComponent(`${URL_NIK}|${nik}`)}`);
        // Satu NIK bisa mengembalikan banyak data; hanya yang beridentifier resmi yang dipakai. Lebih dari satu: tidak ditebak.
        const resmi = (bundel.entry ?? []).map((e) => e.resource).filter((r) => r?.identifier?.some((i) => i.system === IDENTIFIER_RESMI[tipe]));
        if (resmi.length === 1)
            return { ditemukan: true, id: resmi[0].id, resource: resmi[0] };
        return { ditemukan: false, id: null, resource: null, ...(resmi.length > 1 ? { ganda: resmi.map((r) => r.id) } : {}) };
    }

    return {
        token,
        kirimMentah,
        /** Uji kredensial: ambil token lalu baca Organization fasyankes. */
        async uji() {
            await token(true);
            const organisasi = await minta('GET', `/Organization/${encodeURIComponent(organizationId)}`);
            return { ok: true, organisasi: { id: organisasi.id, nama: organisasi.name ?? null } };
        },
        cariPasienNik: (nik) => cariMenurutNik('Patient', nik),
        /** Daftar id resource yang identifier-nya `system|value` (mis. Encounter menurut nomor kunjungan klinik). */
        async cariIdentifier(tipe, system, value) {
            const bundel = await minta('GET', `/${tipe}?identifier=${encodeURIComponent(`${system}|${value}`)}`);
            return (bundel.entry ?? []).map((e) => e.resource?.id).filter(Boolean);
        },
        cariNakesNik: (nik) => cariMenurutNik('Practitioner', nik),
        /** Id Location aktif fasyankes yang namanya sama persis (pencarian SATUSEHAT juga mengembalikan nama yang mirip). */
        async cariLokasi(nama) {
            const q = new URLSearchParams({ organization: organizationId, name: nama });
            const bundel = await minta('GET', `/Location?${q}`);
            const sama = (teks) => String(teks ?? '').trim().toLowerCase();
            return (bundel.entry ?? []).map((e) => e.resource)
                .filter((r) => r?.id && r.status === 'active' && sama(r.name) === sama(nama))
                .map((r) => r.id);
        },
        /**
         * Pasien menurut nama, tanggal lahir, dan jenis kelamin (pencarian menurut paspor tidak diizinkan SATUSEHAT).
         * Hasil: yang ber-IHS Number resmi beserta sistem identifier-nya (nilai paspor disamarkan).
         */
        async cariPasienDemografi({ nama, tanggalLahir, gender }) {
            const q = new URLSearchParams({ name: nama, birthdate: tanggalLahir, gender });
            const bundel = await minta('GET', `/Patient?${q}`);
            return (bundel.entry ?? []).map((e) => e.resource)
                .filter((r) => r?.resourceType === 'Patient' && (r.identifier ?? []).some((i) => i.system === IDENTIFIER_RESMI.Patient))
                .map((r) => ({ id: r.id, nama: r.name?.[0]?.text ?? null, sistem: (r.identifier ?? []).map((i) => i.system) }));
        },
        /** Bayi baru lahir yang terdaftar dengan NIK ibu (hanya yang ber-IHS Number resmi). */
        async cariBayiNikIbu(nikIbu) {
            const bundel = await minta('GET', `/Patient?identifier=${encodeURIComponent(`https://fhir.kemkes.go.id/id/nik-ibu|${nikIbu}`)}`);
            return (bundel.entry ?? []).map((e) => e.resource)
                .filter((r) => r?.id && (r.identifier ?? []).some((i) => i.system === IDENTIFIER_RESMI.Patient))
                .map((r) => ({ id: r.id, nama: r.name?.[0]?.text ?? null, tanggal_lahir: r.birthDate ?? null, kelahiran_ke: r.multipleBirthInteger ?? null }));
        },
        /** Daftarkan Patient baru. Ditolak duplikat (RuleNumber 20002, tanpa ID): `{ duplikat: true }`. */
        async daftarPasien(resource) {
            const h = await kirimMentah({ metode: 'POST', jalur: '/Patient', badan: resource });
            if (h.status < 300 && h.badan?.id)
                return { id: h.badan.id };
            const rincian = pesanOperationOutcome(h.badan);
            if (h.status === 400 && (h.badan?.issue ?? []).some((i) => i.code === 'duplicate'))
                return { duplikat: true };
            throw new GalatIntegrasi(rincian[0] ?? `SATUSEHAT menolak pendaftaran pasien (HTTP ${h.status}).`, { layanan: LAYANAN, status: h.status, rincian });
        },
        baca: (tipe, id) => minta('GET', `/${tipe}/${encodeURIComponent(id)}`),
        /** `lama`: validasi resource tertentu (mis. Specimen) di SATUSEHAT bisa lebih dari 20 detik. */
        async buat(resource, { lama = false } = {}) {
            const badan = await minta('POST', `/${resource.resourceType}`, resource, lama ? Math.max(batasWaktuMs, BATAS_WAKTU_BUNDLE_MS) : undefined);
            // Patient dijawab dengan {success, data.patient_id}; resource lain dengan resource beserta id.
            const id = badan.data?.patient_id ?? badan.create_patient?.data?.patient_id ?? badan.id;
            if (!id)
                throw new GalatIntegrasi('SATUSEHAT tidak mengembalikan id resource.', { layanan: LAYANAN });
            return { id, resource: badan };
        },
        async ubah(resource) {
            return minta('PUT', `/${resource.resourceType}/${encodeURIComponent(resource.id)}`, resource);
        },
        /** Kirim Bundle transaksi. Hasil: daftar {tipe, id} sesuai urutan entri. */
        async kirimBundle(bundel) {
            const badan = await minta('POST', '', bundel, Math.max(batasWaktuMs, BATAS_WAKTU_BUNDLE_MS));
            const entri = (badan.entry ?? []).map((e) => sumberDariRespons(e.response));
            if (entri.length !== (bundel.entry ?? []).length || entri.includes(null))
                throw new GalatIntegrasi('Respons Bundle SATUSEHAT tidak lengkap.', { layanan: LAYANAN });
            return entri;
        },
        /** Detail produk KFA menurut kode; null bila tidak ada. */
        async kfa(kode) {
            const hasil = await kirim(`${dasar}/kfa-v2/products?identifier=kfa&code=${encodeURIComponent(kode)}`, { method: 'GET', headers: { Authorization: `Bearer ${await token()}` } });
            if (!hasil.ok)
                throw new GalatIntegrasi('KFA menolak permintaan.', { layanan: LAYANAN, status: hasil.status, rincian: pesanOperationOutcome(hasil.badan) });
            return hasil.badan?.result ?? null;
        },
    };
}
