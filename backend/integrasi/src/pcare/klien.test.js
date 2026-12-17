import { createCipheriv, createHash } from 'node:crypto';
import LZString from './lz-string.js';
import { buatKlienPcare, GalatIntegrasi } from '../index.js';
import { buatAuthorization, buatSignature, dekripsiRespons } from './kripto.js';

const K = { baseUrl: 'https://pcare.uji', serviceName: 'pcare-rest', consId: '2112121', secretKey: '1a2b1a2b1a2b', userKey: '1a2b3c1a2b3c', username: 'username-pcare', password: 'password-pcare', appCode: '012' };
const URL_PCARE = K.baseUrl;

function enkripsiRespon(data, consId, secretKey, timestamp) {
    const kunci = createHash('sha256').update(`${consId}${secretKey}${timestamp}`).digest();
    const iv = kunci.subarray(0, 16);
    const cipher = createCipheriv('aes-256-cbc', kunci, iv);
    const lz = LZString.compressToEncodedURIComponent(JSON.stringify(data));
    return Buffer.concat([cipher.update(lz, 'utf8'), cipher.final()]).toString('base64');
}

const RESPON_RUTE = {
    '/kesadaran': { list: [{ kdSadar: '01', nmSadar: 'Compos mentis' }] },
    '/peserta/0000039043765': { noKartu: '0000039043765', nama: 'BUDI CONTOH', aktif: true },
    '/peserta/nik/3201010101800001': { noKartu: '0000039043765', nama: 'BUDI CONTOH', aktif: true },
    '/poli/fktp/0/100': { list: [{ kdPoli: '001', nmPoli: 'Poli Umum' }] },
    '/dokter/0/100': { list: [{ kdDokter: '123123', nmDokter: 'dr. Contoh' }] },
    '/tindakan/kdTkp/10/0/100': { list: [{ kdTindakan: '10102', nmTindakan: 'Perawatan luka' }] },
    '/diagnosa/A09/0/20': { list: [{ kdDiag: 'A09', nmDiag: 'Diarrhoea' }] },
    '/obat/dpho/Paracetamol/0/20': { list: [{ kdObat: '00000001', nmObat: 'Paracetamol' }] },
    '/statuspulang/rawatInap/false': { list: [{ kdStatusPulang: '4', nmStatusPulang: 'Berobat Jalan' }] },
};

const fetchTiruan = async (url, init = {}) => {
    const h = init.headers ?? {};
    const path = url.replace(`${K.baseUrl}/${K.serviceName}`, '');
    const ts = h['X-Timestamp'];
    if (h['user_key'] !== K.userKey)
        return new Response(JSON.stringify({ metaData: { code: 401, message: 'user_key tidak sah' } }), { status: 401 });
    if (h['X-Signature'] !== buatSignature(K.consId, ts, K.secretKey))
        return new Response(JSON.stringify({ metaData: { code: 401, message: 'Signature tidak sah' } }), { status: 401 });
    if (path === '/peserta/9999999999999')
        return new Response(JSON.stringify({ metaData: { code: 204, message: 'Tidak ada' }, response: null }), { status: 200 });
    if (init.method === 'POST' && path === '/pendaftaran') {
        const body = JSON.parse(init.body);
        if (body.noKartu === '0000039043767')
            return new Response(JSON.stringify({ metaData: { code: 412, message: 'Validasi' }, response: enkripsiRespon([{ field: 'noKartu', message: 'Tidak aktif' }], K.consId, K.secretKey, ts) }), { status: 412 });
        return new Response(JSON.stringify({ metaData: { code: 201, message: 'CREATED' }, response: enkripsiRespon({ message: 'A1' }, K.consId, K.secretKey, ts) }), { status: 201 });
    }
    if (init.method === 'POST' && path === '/kunjungan/v1')
        return new Response(JSON.stringify({ metaData: { code: 201, message: 'CREATED' }, response: enkripsiRespon([{ field: 'noKunjungan', message: '0114A0262411Y000001' }], K.consId, K.secretKey, ts) }), { status: 201 });
    if (init.method === 'POST' && path === '/tindakan/kunjungan')
        return new Response(JSON.stringify({ metaData: { code: 201, message: 'CREATED' }, response: enkripsiRespon([{ field: 'kdTindakanSK', message: '101' }], K.consId, K.secretKey, ts) }), { status: 201 });
    if (init.method === 'POST' && path === '/obat/kunjungan')
        return new Response(JSON.stringify({ metaData: { code: 201, message: 'CREATED' }, response: enkripsiRespon([{ field: 'kdObatSK', message: '201' }], K.consId, K.secretKey, ts) }), { status: 201 });
    const data = RESPON_RUTE[path];
    if (!data)
        return new Response(JSON.stringify({ metaData: { code: 404, message: 'Not Found' } }), { status: 404 });
    return new Response(JSON.stringify({ metaData: { code: 200, message: 'OK' }, response: enkripsiRespon(data, K.consId, K.secretKey, ts) }), { status: 200 });
};

const dasar = { baseUrl: URL_PCARE, serviceName: K.serviceName, consId: K.consId, secretKey: K.secretKey, userKey: K.userKey, username: K.username, password: K.password, appCode: K.appCode, fetchFn: fetchTiruan };
const klien = (ubah = {}) => buatKlienPcare({ ...dasar, ...ubah });

describe('konfigurasi', () => {
    it('menolak konfigurasi tidak lengkap', () => {
        expect(() => buatKlienPcare({ ...dasar, userKey: '' })).toThrow(GalatIntegrasi);
    });
    it('serviceName dan baseUrl dengan garis miring berlebih tetap benar', async () => {
        const h = await klien({ baseUrl: `${URL_PCARE}/`, serviceName: `/${K.serviceName}/` }).kirimMentah({ metode: 'GET', jalur: '/kesadaran' });
        expect(h.status).toBe(200);
    });
});

describe('kirimMentah', () => {
    it('GET: respons terenkripsi didekripsi menjadi objek', async () => {
        const h = await klien().kirimMentah({ metode: 'GET', jalur: '/peserta/0000039043765' });
        expect(h).toMatchObject({ status: 200, terbaca: true, gagalDekripsi: false, metaData: { code: 200, message: 'OK' } });
        expect(h.response.nama).toBe('BUDI CONTOH');
        expect(h.url).toBe(`${URL_PCARE}/${K.serviceName}/peserta/0000039043765`);
    });

    it('204: response null tanpa dekripsi', async () => {
        const h = await klien().kirimMentah({ metode: 'GET', jalur: '/peserta/9999999999999' });
        expect(h).toMatchObject({ terbaca: true, metaData: { code: 204 }, response: null });
    });

    it('POST (teks biasa) dan galat validasi 412 tidak melempar dan membawa rincian terdekripsi', async () => {
        const h = await klien().kirimMentah({ metode: 'POST', jalur: '/pendaftaran', badan: { noKartu: '0000039043767', tglDaftar: '14-11-2026', kdPoli: '001', keluhan: 'x', kunjSakit: true, sistole: 1, diastole: 1, beratBadan: 1, tinggiBadan: 1, respRate: 1, heartRate: 1 } });
        expect(h.status).toBe(412);
        expect(h.metaData.code).toBe(412);
        expect(h.response[0]).toMatchObject({ field: 'noKartu' });
    });

    it('kredensial salah: 401 dengan metaData, bukan lemparan', async () => {
        const h = await klien({ secretKey: 'salah' }).kirimMentah({ metode: 'GET', jalur: '/kesadaran' });
        expect(h).toMatchObject({ status: 401, terbaca: true, metaData: { code: 401 } });
    });

    it('timestamp baru setiap permintaan', async () => {
        const stempel = [];
        const fetchFn = (url, init) => { stempel.push(init.headers['X-Timestamp']); return fetchTiruan(url, init); };
        let waktu = 1_700_000_000_000;
        const k = klien({ fetchFn, sekarang: () => waktu });
        await k.kirimMentah({ metode: 'GET', jalur: '/kesadaran' }).catch(() => {});
        waktu += 5000;
        await k.kirimMentah({ metode: 'GET', jalur: '/kesadaran' }).catch(() => {});
        expect(stempel).toEqual(['1700000000', '1700000005']);
    });

    it('badan bukan JSON ditandai tidak terbaca', async () => {
        const fetchFn = async () => new Response('<html>gateway</html>', { status: 502 });
        const h = await klien({ fetchFn }).kirimMentah({ metode: 'GET', jalur: '/kesadaran' });
        expect(h).toMatchObject({ status: 502, terbaca: false, metaData: null });
    });

    it('isi tidak dapat didekripsi ditandai gagalDekripsi dengan isi mentah', async () => {
        const fetchFn = async () => new Response(JSON.stringify({ metaData: { code: 200, message: 'OK' }, response: 'bukan-base64-terenkripsi' }), { status: 200 });
        const h = await klien({ fetchFn }).kirimMentah({ metode: 'GET', jalur: '/kesadaran' });
        expect(h).toMatchObject({ gagalDekripsi: true, response: 'bukan-base64-terenkripsi' });
    });

    it('jaringan putus: GalatIntegrasi jaringan tanpa rincian internal', async () => {
        const fetchFn = async () => { throw new TypeError('fetch failed ECONNREFUSED 10.0.0.5'); };
        const galat = await klien({ fetchFn }).kirimMentah({ metode: 'GET', jalur: '/kesadaran' }).catch((e) => e);
        expect(galat).toBeInstanceOf(GalatIntegrasi);
        expect(galat.jaringan).toBe(true);
        expect(galat.message).not.toContain('10.0.0.5');
    });
});

describe('uji', () => {
    it('berhasil dengan kredensial benar', async () => {
        expect(await klien().uji()).toEqual({ ok: true });
    });
    it('gagal dengan pesan layanan bila kredensial salah', async () => {
        const galat = await klien({ userKey: 'salah' }).uji().catch((e) => e);
        expect(galat).toBeInstanceOf(GalatIntegrasi);
        expect(galat.status).toBe(401);
        expect(galat.message).toMatch(/user_key/);
    });
});

describe('kripto', () => {
    it('signature dan authorization berbentuk sesuai', () => {
        expect(buatSignature('2112121', '1700000000', '1a2b1a2b1a2b')).toMatch(/^[A-Za-z0-9+/]{43}=$/);
        expect(buatAuthorization('u', 'p', '012')).toBe(`Basic ${Buffer.from('u:p:012').toString('base64')}`);
    });
    it('dekripsi menolak timestamp yang salah', async () => {
        const t = String(Math.floor(Date.now() / 1000));
        const res = await fetchTiruan(`${URL_PCARE}/${K.serviceName}/kesadaran`, { headers: { 'X-cons-id': K.consId, 'X-Timestamp': t, 'X-Signature': buatSignature(K.consId, t, K.secretKey), user_key: K.userKey, 'X-Authorization': buatAuthorization(K.username, K.password, K.appCode) } });
        const { response } = await res.json();
        expect(dekripsiRespons(response, K.consId, K.secretKey, t).list[0].kdSadar).toBe('01');
        expect(() => dekripsiRespons(response, K.consId, K.secretKey, String(Number(t) + 1))).toThrow();
    });
});

describe('layanan pcare (peserta, referensi, dan alur pelayanan)', () => {
    it('cekPeserta berdasarkan noka dan nik, serta 204 saat tidak ditemukan', async () => {
        const k = klien();
        const byNoka = await k.cekPeserta('0000039043765');
        expect(byNoka.ok).toBe(true);
        expect(byNoka.data.nama).toBe('BUDI CONTOH');

        const byNik = await k.cekPeserta('3201010101800001', 'nik');
        expect(byNik.ok).toBe(true);
        expect(byNik.data.noKartu).toBe('0000039043765');

        const kosong = await k.cekPeserta('9999999999999');
        expect(kosong).toMatchObject({ ok: true, kode: 204, data: null });
    });

    it('referensi poli, dokter, tindakan, diagnosa, obat, statusPulang, kesadaran', async () => {
        const k = klien();
        const [poli, dokter, tindakan, diag, obat, pulang, sadar] = await Promise.all([
            k.referensiPoli(), k.referensiDokter(), k.referensiTindakan('10'),
            k.referensiDiagnosa('A09'), k.referensiObat('Paracetamol'),
            k.referensiStatusPulang(false), k.referensiKesadaran(),
        ]);
        expect(poli.ok && poli.data.list.length > 0).toBe(true);
        expect(dokter.ok && dokter.data.list.length > 0).toBe(true);
        expect(tindakan.ok && tindakan.data.list.length > 0).toBe(true);
        expect(diag.ok && diag.data.list.length > 0).toBe(true);
        expect(obat.ok && obat.data.list.length > 0).toBe(true);
        expect(pulang.ok && pulang.data.list.length > 0).toBe(true);
        expect(sadar.ok && sadar.data.list.length > 0).toBe(true);
    });

    it('alur lengkap: kirimPendaftaran -> kirimKunjungan -> kirimTindakan -> kirimObat', async () => {
        const k = klien();
        const tgl = '24-11-2026';
        const daftar = await k.kirimPendaftaran({
            noKartu: '0000039043765', tglDaftar: tgl, kdPoli: '001', keluhan: 'Demam 2 hari',
            kunjSakit: true, sistole: 120, diastole: 80, beratBadan: 65, tinggiBadan: 170, respRate: 20, heartRate: 80, kdTkp: '10',
        });
        expect(daftar.ok).toBe(true);
        expect(daftar.noUrut).toBeTruthy();

        const kunj = await k.kirimKunjungan({
            noKunjungan: null, noKartu: '0000039043765', tglDaftar: tgl, kdPoli: '001', keluhan: 'Demam 2 hari',
            kdSadar: '01', sistole: 120, diastole: 80, beratBadan: 65, tinggiBadan: 170, respRate: 20, heartRate: 80,
            lingkarPerut: 80, kdStatusPulang: '4', tglPulang: tgl, kdDokter: '123123', kdDiag1: 'J06.9', kdTkp: '10',
        });
        expect(kunj.ok).toBe(true);
        expect(kunj.noKunjungan).toMatch(/Y\d{6}$/);

        const tind = await k.kirimTindakan({ kdKunjungan: kunj.noKunjungan, kdTindakan: '10102', biaya: 50000, keterangan: 'Rawat luka', hasil: 0 });
        expect(tind.ok).toBe(true);
        expect(tind.kdTindakanSK).toBeTruthy();

        const obt = await k.kirimObat({ kdKunjungan: kunj.noKunjungan, racikan: false, kdObat: '00000001', signa1: 3, signa2: 1, jmlObat: 10 });
        expect(obt.ok).toBe(true);
        expect(obt.kdObatSK).toBeTruthy();
    });
});
