import { KATALOG_ENDPOINT, butuhBadan, contohBadan } from '@klira/shared';
import { buatAplikasiPcare } from '../../../../../../pengembangan/uji/dummy-integrasi/p-care/pcare.js';
import { mulaiDummy, tutupDummy, PORT_PCARE, URL_PCARE } from '../../../../../../pengembangan/uji/dummy-integrasi/uji-bantu.js';
import { KONFIG_PCARE_BAWAAN } from '../../../../../../pengembangan/uji/dummy-integrasi/p-care/pcare.js';

const { buatLayananUjiEndpoint } = await import("./layanan.js");
const { buatLayananPcare } = await import("../../pcare/domain/layanan.js");

const P = { id: 9 };
const PC = KONFIG_PCARE_BAWAAN;

/** Repositori memori (satu baris per lingkungan) yang meniru kolom kredensial. */
function repoMemori() {
    const baris = new Map();
    let urut = 0;
    return {
        daftar: async () => [...baris.values()],
        ambil: async (e) => baris.get(e) ?? null,
        ambilAktif: async () => [...baris.values()].find((k) => k.aktif) ?? null,
        tambah: async (d) => { urut += 1; baris.set(d.environment, { id: urut, aktif: false, diuji_pada: null, hasil_uji: null, ...d }); },
        ubah: async () => {},
        aktifkan: async (id) => { for (const k of baris.values()) k.aktif = k.id === id; },
        catatUji: async () => {},
    };
}
const audit = { catat: async () => {} };
const identitas = { enkripsi: (t) => `enc(${t})`, dekripsi: (t) => t.replace(/^enc\((.*)\)$/, '$1') };

let serverPc;
let l;
beforeAll(async () => {
    serverPc = await mulaiDummy(buatAplikasiPcare(), PORT_PCARE);
    const layananPcare = buatLayananPcare({ repo: repoMemori(), audit, ...identitas });
    await layananPcare.simpan(P, { environment: 'sandbox', cons_id: PC.consId, secret_key: PC.secretKey, user_key: PC.userKey, username: PC.username, password: PC.password, app_code: PC.appCode, service_name: PC.serviceName, base_url: URL_PCARE }, '::1');
    await layananPcare.aktifkan(P, 'sandbox', '::1');
    l = buatLayananUjiEndpoint({ layananSatusehat: {}, layananPcare, audit });
});
afterAll(() => tutupDummy(serverPc));

const nilaiAwal = (x) => Object.fromEntries(x.parameter.map((q) => [q.nama, q.contoh || 'ISI']));
const pesanRoute = /Jalur tidak ditemukan|Metode tidak didukung/;

describe('katalog terhadap service-dummy (klien dan layanan nyata)', () => {
    it.each(KATALOG_ENDPOINT.filter((x) => x.layanan === 'pcare').map((x) => [x.id, x]))('%s: jalur dikenali dummy (bukan 404 route/405) dan tidak ada galat jaringan', async (_id, x) => {
        const h = await l.kirim(P, { layanan: x.layanan, endpoint_id: x.id, parameter: nilaiAwal(x), ...(butuhBadan(x) ? { badan: contohBadan(x, nilaiAwal(x), {}) } : {}) }, '::1');
        expect(h.ok).toBe(true);
        expect(h.data.galat).toBeNull();
        const r = h.data.respons;
        expect(r.status).toBeGreaterThanOrEqual(200);
        expect(r.status).not.toBe(401);
        expect(r.terbaca).toBe(true);
        expect(r.gagal_dekripsi).toBe(false);
        expect(r.meta_data.message).not.toMatch(pesanRoute);
    });
});

describe('alur nyata lewat alat uji', () => {
    it('PCare: daftar lalu tambah kunjungan memakai contoh katalog; nomor kunjungan terbentuk', async () => {
        const kirim = (id, parameter = {}, badan) => l.kirim(P, { layanan: 'pcare', endpoint_id: id, parameter, ...(badan ? { badan: JSON.stringify(badan) } : {}) }, '::1');
        const contoh = (id) => KATALOG_ENDPOINT.find((x) => x.id === id).badan;
        const daftar = await kirim('pc-daftar-buat', {}, { ...contoh('pc-daftar-buat'), tglDaftar: '01-02-2027' });
        expect(daftar.data.respons).toMatchObject({ status: 201, meta_data: { code: 201 }, badan: { message: '001' } });
        const kunj = await kirim('pc-kunjungan-buat', {}, { ...contoh('pc-kunjungan-buat'), tglDaftar: '01-02-2027' });
        expect(kunj.data.respons).toMatchObject({ status: 201 });
        expect(kunj.data.respons.badan[0].message).toMatch(/^0114A0260102Y\d{6}$/);
    });

    it('galat validasi PCare (412) tampil apa adanya, bukan kegagalan alat', async () => {
        const h = await l.kirim(P, { layanan: 'pcare', endpoint_id: 'pc-daftar-buat', parameter: {}, badan: '{}' }, '::1');
        expect(h.data.respons).toMatchObject({ status: 412, meta_data: { code: 412 } });
    });
});
