import { buatKlienSatusehat, GalatIntegrasi, pesanOperationOutcome } from '../index.js';

const baseUrl = 'https://satusehat.test';
const FHIR = `${baseUrl}/fhir-r4/v1`;

const jawab = (badan, status = 200) => new Response(JSON.stringify(badan), { status });
const galatOutcome = (text, status) => jawab({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', details: { text } }] }, status);

/** `fetch` tiruan: token selalu berhasil; panggilan lain dijawab `tangani`. Semua panggilan dicatat di `panggilan`. */
function tiruan(tangani = () => jawab({})) {
    const panggilan = [];
    let nomorToken = 0;
    const fetchFn = async (url, init) => {
        panggilan.push({ url: String(url), ...init });
        if (String(url).includes('/oauth2/')) {
            nomorToken += 1;
            return jawab({ access_token: `token-${nomorToken}`, expires_in: '3599' });
        }
        return tangani(String(url), init);
    };
    return { fetchFn, panggilan, jumlahToken: () => nomorToken };
}

const klien = (ubah = {}) => buatKlienSatusehat({ baseUrl, clientId: 'cid', clientSecret: 'rahasia', organizationId: 'org-1', ...ubah });
const organisasi = () => jawab({ resourceType: 'Organization', id: 'org-1', name: 'Klinik Contoh' });

describe('konfigurasi', () => {
    it('menolak konfigurasi tidak lengkap', () => {
        expect(() => buatKlienSatusehat({ baseUrl })).toThrow(GalatIntegrasi);
    });
    it('menerima garis miring di akhir base_url', async () => {
        const t = tiruan(organisasi);
        await klien({ baseUrl: `${baseUrl}/`, fetchFn: t.fetchFn }).uji();
        expect(t.panggilan.map((x) => x.url)).toEqual([`${baseUrl}/oauth2/v1/accesstoken?grant_type=client_credentials`, `${FHIR}/Organization/org-1`]);
    });
});

describe('token dan uji koneksi', () => {
    it('mengirim kredensial sebagai form, lalu membaca Organization dengan Bearer', async () => {
        const t = tiruan(organisasi);
        expect(await klien({ fetchFn: t.fetchFn }).uji()).toEqual({ ok: true, organisasi: { id: 'org-1', nama: 'Klinik Contoh' } });
        expect(String(t.panggilan[0].body)).toBe('client_id=cid&client_secret=rahasia');
        expect(t.panggilan[1].headers.Authorization).toBe('Bearer token-1');
    });

    it('kredensial salah memberi GalatIntegrasi dengan pesan layanan', async () => {
        const galat = await klien({ fetchFn: async () => galatOutcome('Invalid client credentials', 401) }).uji().catch((e) => e);
        expect(galat).toBeInstanceOf(GalatIntegrasi);
        expect(galat).toMatchObject({ status: 401, layanan: 'satusehat', message: 'Invalid client credentials' });
    });

    it('Organization yang tidak ada memberi galat 404', async () => {
        const t = tiruan(() => galatOutcome('Tidak ditemukan', 404));
        expect((await klien({ fetchFn: t.fetchFn }).uji().catch((e) => e)).status).toBe(404);
    });

    it('token dipakai ulang, dan diminta ulang setelah habis', async () => {
        const t = tiruan(() => jawab({ resourceType: 'Bundle', total: 0 }));
        let waktu = 1_000_000;
        const k = klien({ fetchFn: t.fetchFn, sekarang: () => waktu });
        await k.cariPasienNik('1');
        await k.cariPasienNik('2');
        expect(t.jumlahToken()).toBe(1);
        waktu += 3600 * 1000;
        await k.cariPasienNik('1');
        expect(t.jumlahToken()).toBe(2);
    });

    it('token ditolak (401) memicu satu kali coba ulang dengan token baru', async () => {
        const t = tiruan((_url, init) => (init.headers.Authorization === 'Bearer token-1' ? galatOutcome('Token basi', 401) : jawab({ resourceType: 'Bundle' })));
        await klien({ fetchFn: t.fetchFn }).cariPasienNik('1');
        expect(t.jumlahToken()).toBe(2);
        expect(t.panggilan.filter((x) => x.url.startsWith(FHIR))).toHaveLength(2);
    });
});

describe('pencarian', () => {
    const pasien = (id, resmi = true) => ({ resource: { resourceType: 'Patient', id, identifier: [{ system: 'https://fhir.kemkes.go.id/id/nik' }, ...(resmi ? [{ system: 'https://fhir.kemkes.go.id/id/ihs-number', value: id }] : [])] } });

    it('hanya data beridentifier resmi yang dipakai, walau bukan entri pertama', async () => {
        const t = tiruan(() => jawab({ resourceType: 'Bundle', entry: [pasien('uuid-lain', false), pasien('P0001')] }));
        expect(await klien({ fetchFn: t.fetchFn }).cariPasienNik('1')).toMatchObject({ ditemukan: true, id: 'P0001' });
    });

    it('tanpa data resmi berarti tidak ditemukan; lebih dari satu data resmi ditandai ganda', async () => {
        const tanpa = tiruan(() => jawab({ resourceType: 'Bundle', entry: [pasien('uuid-lain', false)] }));
        expect(await klien({ fetchFn: tanpa.fetchFn }).cariPasienNik('1')).toEqual({ ditemukan: false, id: null, resource: null });
        const ganda = tiruan(() => jawab({ resourceType: 'Bundle', entry: [pasien('P1'), pasien('P2')] }));
        expect(await klien({ fetchFn: ganda.fetchFn }).cariPasienNik('1')).toMatchObject({ ditemukan: false, ganda: ['P1', 'P2'] });
    });

    it('pasien dan nakes dicari menurut identifier NIK', async () => {
        const t = tiruan((url) => jawab({ resourceType: 'Bundle', entry: [url.includes('/Patient?') ? pasien('X1') : { resource: { resourceType: 'Practitioner', id: 'X1', identifier: [{ system: 'https://fhir.kemkes.go.id/id/nakes-his-number' }] } }] }));
        const k = klien({ fetchFn: t.fetchFn });
        expect(await k.cariPasienNik('123')).toMatchObject({ ditemukan: true, id: 'X1', resource: { resourceType: 'Patient' } });
        expect(await k.cariNakesNik('456')).toMatchObject({ ditemukan: true, resource: { resourceType: 'Practitioner' } });
        expect(t.panggilan[1].url).toBe(`${FHIR}/Patient?identifier=${encodeURIComponent('https://fhir.kemkes.go.id/id/nik|123')}`);
    });
    it('NIK yang tidak ada memberi ditemukan=false', async () => {
        const t = tiruan(() => jawab({ resourceType: 'Bundle', total: 0 }));
        expect(await klien({ fetchFn: t.fetchFn }).cariPasienNik('1')).toEqual({ ditemukan: false, id: null, resource: null });
    });
    it('KFA: kode ada dan tidak ada', async () => {
        const t = tiruan((url) => jawab(url.endsWith('93000108') ? { result: { kfa_code: '93000108' } } : {}));
        const k = klien({ fetchFn: t.fetchFn });
        expect((await k.kfa('93000108')).kfa_code).toBe('93000108');
        expect(await k.kfa('00000000')).toBeNull();
    });
});

describe('menulis resource', () => {
    it('buat: id diambil dari data.patient_id (Patient) atau id resource', async () => {
        const t = tiruan((url) => jawab(url.endsWith('/Patient') ? { success: true, data: { patient_id: 'P1' } } : { resourceType: 'Location', id: 'L1' }, 201));
        const k = klien({ fetchFn: t.fetchFn });
        expect((await k.buat({ resourceType: 'Patient' })).id).toBe('P1');
        expect((await k.buat({ resourceType: 'Location' })).id).toBe('L1');
    });

    it('buat tanpa id di respons dianggap galat', async () => {
        const t = tiruan(() => jawab({ resourceType: 'Location' }));
        await expect(klien({ fetchFn: t.fetchFn }).buat({ resourceType: 'Location' })).rejects.toThrow(/tidak mengembalikan id/);
    });

    it('galat validasi membawa rincian pesan layanan', async () => {
        const t = tiruan(() => galatOutcome('NIK harus 16 digit', 400));
        const galat = await klien({ fetchFn: t.fetchFn }).buat({ resourceType: 'Patient' }).catch((e) => e);
        expect(galat).toMatchObject({ status: 400, rincian: ['NIK harus 16 digit'] });
    });

    it('ubah mengirim PUT ke id resource', async () => {
        const t = tiruan(() => jawab({ resourceType: 'Encounter', id: 'E1', status: 'finished' }));
        await klien({ fetchFn: t.fetchFn }).ubah({ resourceType: 'Encounter', id: 'E1', status: 'finished' });
        expect(t.panggilan[1]).toMatchObject({ method: 'PUT', url: `${FHIR}/Encounter/E1` });
    });

    it('kirimBundle mengembalikan {tipe,id} per entri', async () => {
        const t = tiruan(() => jawab({ entry: [{ response: { location: 'Encounter/e-1/_history/1' } }, { response: { location: 'Condition/c-1/_history/1' } }] }));
        const hasil = await klien({ fetchFn: t.fetchFn }).kirimBundle({ resourceType: 'Bundle', type: 'transaction', entry: [{}, {}] });
        expect(hasil).toEqual([{ tipe: 'Encounter', id: 'e-1' }, { tipe: 'Condition', id: 'c-1' }]);
        expect(t.panggilan[1]).toMatchObject({ method: 'POST', url: FHIR });
    });

    it('kirimBundle membaca bentuk respons SATUSEHAT: resourceType, resourceID, dan location berupa URL lengkap', async () => {
        const t = tiruan(() => jawab({ entry: [{ response: { location: `${FHIR}/Encounter/e-1/_history/MTcx`, resourceType: 'Encounter', resourceID: 'e-1', status: '201 Created' } }] }));
        expect(await klien({ fetchFn: t.fetchFn }).kirimBundle({ resourceType: 'Bundle', entry: [{}] })).toEqual([{ tipe: 'Encounter', id: 'e-1' }]);
    });

    it('kirimBundle: tanpa resourceID, id diambil dari location (URL lengkap, dengan atau tanpa _history)', async () => {
        const t = tiruan(() => jawab({ entry: [{ response: { location: `${FHIR}/Encounter/e-1/_history/MTcx` } }, { response: { location: `${FHIR}/Condition/c-1` } }] }));
        expect(await klien({ fetchFn: t.fetchFn }).kirimBundle({ resourceType: 'Bundle', entry: [{}, {}] })).toEqual([{ tipe: 'Encounter', id: 'e-1' }, { tipe: 'Condition', id: 'c-1' }]);
    });

    it('kirimBundle menolak entri tanpa id', async () => {
        const t = tiruan(() => jawab({ entry: [{ response: { status: '201 Created' } }] }));
        await expect(klien({ fetchFn: t.fetchFn }).kirimBundle({ resourceType: 'Bundle', entry: [{}] })).rejects.toThrow(/tidak lengkap/);
    });

    it('kirimBundle memakai batas waktu lebih panjang daripada panggilan biasa', async () => {
        const batas = [];
        const asli = AbortSignal.timeout;
        AbortSignal.timeout = (ms) => { batas.push(ms); return asli.call(AbortSignal, ms); };
        try {
            const t = tiruan(() => jawab({ entry: [{ response: { resourceType: 'Encounter', resourceID: 'e' } }] }));
            await klien({ fetchFn: t.fetchFn, batasWaktuMs: 4000 }).kirimBundle({ entry: [{}] });
        }
        finally {
            AbortSignal.timeout = asli;
        }
        expect(batas).toEqual([4000, 90000]);
    });

    it('kirimBundle menolak respons yang jumlah entrinya tidak cocok', async () => {
        const t = tiruan(() => jawab({ entry: [] }));
        await expect(klien({ fetchFn: t.fetchFn }).kirimBundle({ resourceType: 'Bundle', entry: [{}] })).rejects.toThrow(/tidak lengkap/);
    });
});

describe('kirimMentah (alat uji endpoint)', () => {
    it('FHIR: mengembalikan status dan badan apa adanya, termasuk galat 404', async () => {
        const t = tiruan(() => galatOutcome('Tidak ada', 404));
        const h = await klien({ fetchFn: t.fetchFn }).kirimMentah({ metode: 'GET', jalur: '/Patient/tidak-ada' });
        expect(h).toMatchObject({ status: 404, url: `${FHIR}/Patient/tidak-ada`, badan: { resourceType: 'OperationOutcome' } });
    });
    it('KFA memakai jalur /kfa-v2', async () => {
        const t = tiruan();
        const h = await klien({ fetchFn: t.fetchFn }).kirimMentah({ metode: 'GET', dasar: 'kfa', jalur: '/products?code=1' });
        expect(h.url).toBe(`${baseUrl}/kfa-v2/products?code=1`);
    });
});

describe('galat jaringan', () => {
    it('jaringan putus ditandai jaringan=true tanpa membocorkan rincian', async () => {
        const fetchFn = async () => { throw new TypeError('fetch failed: ECONNREFUSED 10.0.0.5:443'); };
        const galat = await klien({ fetchFn }).uji().catch((e) => e);
        expect(galat).toBeInstanceOf(GalatIntegrasi);
        expect(galat.jaringan).toBe(true);
        expect(galat.message).toMatch(/tidak dapat dihubungi/);
        expect(galat.message).not.toContain('10.0.0.5');
    });

    it('respons yang bukan JSON dianggap galat', async () => {
        const fetchFn = async () => new Response('<html>gateway</html>', { status: 200 });
        const galat = await klien({ fetchFn }).uji().catch((e) => e);
        expect(galat).toBeInstanceOf(GalatIntegrasi);
    });
});

describe('pesanOperationOutcome', () => {
    it('mengambil details.text, diagnostics, atau display', () => {
        expect(pesanOperationOutcome({ resourceType: 'OperationOutcome', issue: [{ details: { text: 'a' } }, { diagnostics: 'b' }, { details: { coding: [{ display: 'c' }] } }, {}] })).toEqual(['a', 'b', 'c']);
        expect(pesanOperationOutcome({ resourceType: 'Patient' })).toEqual([]);
        expect(pesanOperationOutcome(null)).toEqual([]);
    });
});
