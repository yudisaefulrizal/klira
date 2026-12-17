import { barisKoneksi, ringkasKirimKunjungan, ringkasStatusIhs, ujiBerhasil } from './keadaan-satusehat.js';

const dto = { environment: 'sandbox', base_url: 'https://stg', organization_id: 'org-1', client_id: 'cid', client_secret_terisi: true };

describe('barisKoneksi', () => {
    it('menampilkan penanda rahasia, bukan nilainya', () => {
        expect(barisKoneksi(dto).map(([, v]) => v)).toEqual(['Sandbox (uji coba)', 'https://stg', 'org-1', 'cid', 'Terisi']);
    });
    it('isian kosong ditandai belum diisi', () => {
        const kosong = { ...dto, organization_id: null, client_id: '', client_secret_terisi: false };
        expect(barisKoneksi(kosong).slice(2).map(([, v]) => v)).toEqual(['Belum diisi', 'Belum diisi', 'Belum diisi']);
    });
});

describe('ujiBerhasil', () => {
    it('menurut awalan teks', () => {
        expect(ujiBerhasil('Terhubung ke Klinik X.')).toBe(true);
        expect(ujiBerhasil('Uji koneksi gagal: Invalid client id or secret')).toBe(false);
        expect(ujiBerhasil(null)).toBe(false);
    });
});

describe('ringkasStatusIhs', () => {
    it('hanya yang butuh perhatian yang ditampilkan', () => {
        expect(ringkasStatusIhs(undefined)).toBeNull();
        expect(ringkasStatusIhs({ status: 'sudah' })).toBeNull();
        expect(ringkasStatusIhs({ status: 'dilewati', alasan: 'belum_dikonfigurasi', pesan: 'x' })).toBeNull();
    });
    it('terhubung hijau; tidak ditemukan kuning; gagal merah; tanpa NIK kuning', () => {
        expect(ringkasStatusIhs({ status: 'terhubung', ihs_number: 'P1' })).toMatchObject({ nada: 'hijau' });
        expect(ringkasStatusIhs({ status: 'tidak_ditemukan', pesan: 'NIK pasien tidak ditemukan di SATUSEHAT.' })).toEqual({ nada: 'kuning', teks: 'NIK pasien tidak ditemukan di SATUSEHAT.' });
        expect(ringkasStatusIhs({ status: 'gagal', pesan: 'Pencarian di SATUSEHAT gagal: x' })).toEqual({ nada: 'merah', teks: 'Pencarian di SATUSEHAT gagal: x' });
        expect(ringkasStatusIhs({ status: 'dilewati', alasan: 'tanpa_nik', pesan: 'Pasien tanpa NIK tidak dapat dicari di SATUSEHAT.' })).toMatchObject({ nada: 'kuning' });
    });
});

describe('ringkasKirimKunjungan', () => {
    it('berhasil, dipulihkan, dan peringatan', () => {
        expect(ringkasKirimKunjungan({ encounter_id: 'E1' })).toBe('Kunjungan berhasil dikirim ke SATUSEHAT (Encounter/E1).');
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', dipulihkan: true })).toMatch(/sudah ada di SATUSEHAT/);
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', peringatan: ['Spesimen Hb belum terkirim: x'] })).toMatch(/Spesimen Hb belum terkirim/);
    });
    it('sinkron ulang: tidak berubah, rincian perubahan, dan kiriman lama tanpa rincian', () => {
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', diperbarui: true, tidak_berubah: true })).toBe('Tidak ada perubahan sejak kiriman terakhir ke SATUSEHAT.');
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', diperbarui: true, jumlah_diubah: 2, jumlah_baru: 1, jumlah_dihapus: 0 })).toBe('Perubahan terkirim ke SATUSEHAT (2 diperbarui, 1 ditambah).');
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', sudah_ada: true })).toMatch(/tidak dapat dikirim/);
        expect(ringkasKirimKunjungan({ encounter_id: 'E1', sudah_ada: true, dipulihkan: true })).toMatch(/ID Encounter\/E1 disimpan/);
    });
});
