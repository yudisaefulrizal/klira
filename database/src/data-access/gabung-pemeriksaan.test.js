import { describe, it, expect } from '@jest/globals';
import { gabungPemeriksaan } from './gabung-pemeriksaan.js';

describe('gabungPemeriksaan', () => {
    it('menggabungkan versi terbaru tiap bagian; pencatat mengikuti pengisi tanda vital', () => {
        const hasil = gabungPemeriksaan([
            { id: 1, bagian: 'tanda_vital', versi: 1, suhu: 36, plan: null, dibuat_oleh: 5 },
            { id: 2, bagian: 'tanda_vital', versi: 2, suhu: 37.8, plan: null, dibuat_oleh: 5 },
            { id: 3, bagian: 'plan', versi: 1, suhu: null, plan: 'Istirahat', dibuat_oleh: 3 },
            { id: 4, bagian: 'evaluasi', versi: 1, suhu: null, plan: null, dibuat_oleh: 3 },
        ]);
        expect(hasil).toMatchObject({ suhu: 37.8, plan: 'Istirahat', dibuat_oleh: 5 });
    });

    it('tanpa baris pemeriksaan: undefined', () => {
        expect(gabungPemeriksaan([])).toBeUndefined();
    });
});
