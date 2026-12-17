import { GalatIntegrasi } from '@klira/integrasi';

const { buatSinkronIhs, BATAS_WAKTU_PENDAFTARAN_MS, pasienBaruFhir } = await import("./pasien.js");

const P = { id: 3 };

/** Repositori memori satu pasien. */
function buat({ pasien = { id: 9, nik: '9999000000000001', ihs_number: null }, klien, aktif = true } = {}) {
    const state = pasien ? { ...pasien } : null;
    const catatan = [];
    const panggilanKlien = [];
    const sinkron = buatSinkronIhs({
        repo: {
            pasienUntukSinkron: async (id) => (state && id === state.id ? { ...state } : null),
            isiIhs: async (_id, ihs) => { state.ihs_number = ihs; },
        },
        klienAktif: async (opsi) => { panggilanKlien.push([opsi]); return aktif ? { environment: 'sandbox', organizationId: 'org', klien } : null; },
        audit: { catat: async (e) => void catatan.push(e) },
    });
    return { sinkron, state, catatan, panggilanKlien };
}
const klienTetap = (hasil) => ({ cariPasienNik: async () => hasil });
const ketemu = klienTetap({ ditemukan: true, id: 'P02478375538', resource: {} });
const tidakKetemu = klienTetap({ ditemukan: false, id: null, resource: null });

describe('buatSinkronIhs (repositori dan klien tiruan)', () => {
    it('mengisi IHS Number, mencatat audit, dan memakai batas waktu pendek', async () => {
        const { sinkron, state, catatan, panggilanKlien } = buat({ klien: ketemu });
        const h = await sinkron(P, 9, { alamat: '::1' });
        expect(h).toMatchObject({ status: 'terhubung', ihs_number: 'P02478375538' });
        expect(state.ihs_number).toBe('P02478375538');
        expect(catatan).toEqual([expect.objectContaining({ aksi: 'perbaikan', entitas: 'pasien', entitas_id: 9, alamat: '::1' })]);
        expect(panggilanKlien[0]).toEqual([{ batasWaktuMs: BATAS_WAKTU_PENDAFTARAN_MS }]);
        expect(BATAS_WAKTU_PENDAFTARAN_MS).toBeLessThanOrEqual(5000);
    });

    it('NIK tidak dikirim ke audit', async () => {
        const { sinkron, catatan } = buat({ klien: ketemu });
        await sinkron(P, 9);
        expect(JSON.stringify(catatan)).not.toContain('9999000000000001');
    });

    it('sudah punya IHS Number: tidak memanggil SATUSEHAT', async () => {
        const klien = { cariPasienNik: jest_fn() };
        const { sinkron } = buat({ pasien: { id: 9, nik: '9999000000000001', ihs_number: 'P1' }, klien });
        expect(await sinkron(P, 9)).toMatchObject({ status: 'sudah', ihs_number: 'P1' });
        expect(klien.cariPasienNik.dipanggil).toBe(0);
    });

    it('tanpa NIK dilewati; belum dikonfigurasi dilewati', async () => {
        expect(await buat({ pasien: { id: 9, nik: null, ihs_number: null }, klien: ketemu }).sinkron(P, 9)).toMatchObject({ status: 'dilewati', alasan: 'tanpa_nik' });
        expect(await buat({ klien: ketemu, aktif: false }).sinkron(P, 9)).toMatchObject({ status: 'dilewati', alasan: 'belum_dikonfigurasi' });
    });

    it('pasien tidak ada dilewati dengan alasan khusus', async () => {
        expect(await buat({ pasien: null, klien: ketemu }).sinkron(P, 9)).toMatchObject({ status: 'dilewati', alasan: 'pasien_tidak_ada' });
    });

    it('NIK tidak ditemukan: status tidak_ditemukan dan IHS Number tetap kosong', async () => {
        const { sinkron, state } = buat({ klien: tidakKetemu });
        expect(await sinkron(P, 9)).toMatchObject({ status: 'tidak_ditemukan' });
        expect(state.ihs_number).toBeNull();
    });

    it('NIK dengan lebih dari satu IHS Number resmi: tidak diisi, pesan menyebut ganda', async () => {
        const { sinkron, state } = buat({ klien: { cariPasienNik: async () => ({ ditemukan: false, id: null, resource: null, ganda: ['P1', 'P2'] }) } });
        expect(await sinkron(P, 9)).toMatchObject({ status: 'tidak_ditemukan', pesan: expect.stringMatching(/lebih dari satu/) });
        expect(state.ihs_number).toBeNull();
    });

    it('galat integrasi menjadi status gagal dengan pesan layanan; galat lain tidak dibocorkan; tidak pernah melempar', async () => {
        const a = buat({ klien: { cariPasienNik: async () => { throw new GalatIntegrasi('SATUSEHAT tidak dapat dihubungi.', { layanan: 'satusehat', jaringan: true }); } } });
        expect(await a.sinkron(P, 9)).toEqual({ status: 'gagal', pesan: 'Pencarian di SATUSEHAT gagal: SATUSEHAT tidak dapat dihubungi.' });
        const b = buat({ klien: { cariPasienNik: async () => { throw new Error('ER_ACCESS_DENIED root@10.0.0.9'); } } });
        const h = await b.sinkron(P, 9);
        expect(h.status).toBe('gagal');
        expect(JSON.stringify(h)).not.toContain('10.0.0.9');
    });

    it('paksa: mencari ulang walau ada; ditemukan menimpa, tidak ditemukan mengosongkan, gagal membiarkan', async () => {
        const ada = { id: 9, nik: '9999000000000001', ihs_number: 'LAMA' };
        const a = buat({ pasien: ada, klien: ketemu });
        await a.sinkron(P, 9, { paksa: true });
        expect(a.state.ihs_number).toBe('P02478375538');
        const b = buat({ pasien: ada, klien: tidakKetemu });
        await b.sinkron(P, 9, { paksa: true });
        expect(b.state.ihs_number).toBeNull();
        const c = buat({ pasien: ada, klien: { cariPasienNik: async () => { throw new GalatIntegrasi('x', { layanan: 'satusehat' }); } } });
        await c.sinkron(P, 9, { paksa: true });
        expect(c.state.ihs_number).toBe('LAMA');
    });

    it('nikBerubah: IHS Number lama dihapus lebih dulu walau pencarian gagal', async () => {
        const { sinkron, state, catatan } = buat({ pasien: { id: 9, nik: '9999000000000002', ihs_number: 'MILIK-NIK-LAMA' }, klien: { cariPasienNik: async () => { throw new GalatIntegrasi('x', { layanan: 'satusehat', jaringan: true }); } } });
        const h = await sinkron(P, 9, { nikBerubah: true, paksa: true });
        expect(h.status).toBe('gagal');
        expect(state.ihs_number).toBeNull();
        expect(catatan[0].keterangan).toMatch(/NIK berubah/);
    });
});

describe('bayi baru lahir (NIK ibu)', () => {
    const bayi = { id: 9, nik: null, ihs_number: null, jalur_identitas: 'bayi', nik_ibu: '9204014804000002', nama: 'Bayi Ny. Claudia', jenis_kelamin: 'perempuan', tanggal_lahir: '2026-11-23', alamat: 'Jl. Mawar 1', kode_wilayah: '32.73.01.1001' };

    it('Patient memakai NIK ibu, kode wilayah berjenjang, dan kelahiran tunggal 0', () => {
        const r = pasienBaruFhir(bayi);
        expect(r.identifier).toEqual([{ use: 'official', system: 'https://fhir.kemkes.go.id/id/nik-ibu', value: '9204014804000002' }]);
        expect(r).toMatchObject({ gender: 'female', birthDate: '2026-11-23', multipleBirthInteger: 0 });
        expect(r.address[0].extension[0].extension).toEqual([
            { url: 'province', valueCode: '32' }, { url: 'city', valueCode: '3273' }, { url: 'district', valueCode: '327301' }, { url: 'village', valueCode: '3273011001' },
        ]);
        expect(pasienBaruFhir({ ...bayi, kode_wilayah: null })).toBeNull();
    });

    it('belum ada di SATUSEHAT: didaftarkan lalu IHS Number disimpan', async () => {
        const dikirim = [];
        const klien = { cariBayiNikIbu: async () => [{ id: 'LAIN', nama: 'Bayi Ny. Claudia', tanggal_lahir: '2026-11-20' }], daftarPasien: async (r) => { dikirim.push(r); return { id: 'P-BAYI' }; } };
        const { sinkron, state, catatan } = buat({ pasien: bayi, klien });
        expect(await sinkron(P, 9)).toMatchObject({ status: 'terhubung', ihs_number: 'P-BAYI', pesan: expect.stringMatching(/didaftarkan/) });
        expect(state.ihs_number).toBe('P-BAYI');
        expect(dikirim).toHaveLength(1);
        expect(catatan[0].keterangan).toMatch(/Bayi \(NIK ibu\) didaftarkan/);
        expect(JSON.stringify(catatan)).not.toContain('9204014804000002');
    });

    it('sudah ada (nama dan tanggal lahir cocok): tidak didaftarkan ulang; duplikat tanpa ID dicari ulang', async () => {
        const ada = { cariBayiNikIbu: async () => [{ id: 'P-ADA', nama: 'bayi ny. claudia ', tanggal_lahir: '2026-11-23' }], daftarPasien: async () => { throw new Error('tidak boleh'); } };
        expect(await buat({ pasien: bayi, klien: ada }).sinkron(P, 9)).toMatchObject({ status: 'terhubung', ihs_number: 'P-ADA' });
        let cari = 0;
        const telat = { cariBayiNikIbu: async () => (++cari > 1 ? [{ id: 'P-TELAT', nama: 'Bayi Ny. Claudia', tanggal_lahir: '2026-11-23' }] : []), daftarPasien: async () => ({ duplikat: true }) };
        expect(await buat({ pasien: bayi, klien: telat }).sinkron(P, 9)).toMatchObject({ status: 'terhubung', ihs_number: 'P-TELAT' });
        const hilang = { cariBayiNikIbu: async () => [], daftarPasien: async () => ({ duplikat: true }) };
        expect(await buat({ pasien: bayi, klien: hilang }).sinkron(P, 9)).toMatchObject({ status: 'tidak_ditemukan', pesan: expect.stringMatching(/sudah terdaftar/) });
    });

    it('WNA berpaspor: dicari menurut nama, tanggal lahir, jenis kelamin (hanya data berpaspor); didaftarkan bila belum ada', async () => {
        const wna = { ...bayi, jalur_identitas: 'paspor', nik_ibu: null, nomor_paspor: 'X123', nama: 'John Doe' };
        expect(pasienBaruFhir(wna).identifier[0]).toEqual({ use: 'official', system: 'https://fhir.kemkes.go.id/id/paspor', value: 'X123' });
        const PASPOR = 'https://fhir.kemkes.go.id/id/paspor';
        const ada = { cariPasienDemografi: async (q) => { expect(q).toEqual({ nama: 'John Doe', tanggalLahir: '2026-11-23', gender: 'female' }); return [{ id: 'P-WNI', nama: 'John Doe', sistem: ['https://fhir.kemkes.go.id/id/nik'] }, { id: 'P-WNA', nama: 'john doe', sistem: [PASPOR] }]; }, daftarPasien: async () => { throw new Error('tidak boleh'); } };
        expect(await buat({ pasien: wna, klien: ada }).sinkron(P, 9)).toMatchObject({ status: 'terhubung', ihs_number: 'P-WNA' });
        const baru = { cariPasienDemografi: async () => [], daftarPasien: async () => ({ id: 'P-WNA-BARU' }) };
        expect(await buat({ pasien: wna, klien: baru }).sinkron(P, 9)).toMatchObject({ status: 'terhubung', ihs_number: 'P-WNA-BARU' });
    });

    it('tanpa desa/kelurahan dilewati; pasien tanpa NIK selain bayi tetap dilewati', async () => {
        expect(await buat({ pasien: { ...bayi, kode_wilayah: '' }, klien: {} }).sinkron(P, 9)).toMatchObject({ status: 'dilewati', alasan: 'tanpa_wilayah' });
        expect(await buat({ pasien: { ...bayi, jalur_identitas: 'tanpa_identitas' }, klien: {} }).sinkron(P, 9)).toMatchObject({ status: 'dilewati', alasan: 'tanpa_nik' });
    });
});

/** Penghitung panggilan sederhana tanpa ketergantungan jest di berkas ini. */
function jest_fn() {
    const f = async () => { f.dipanggil += 1; return { ditemukan: false }; };
    f.dipanggil = 0;
    return f;
}
