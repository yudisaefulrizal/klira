import { butirAlergi, jenisSpesimen, kodeAlergi, kuantitasObat, kuantitasUcum } from './terminologi.js';

describe('kuantitasUcum (satuan hasil lab)', () => {
    it('satuan lazim dipetakan ke kode UCUM', () => {
        expect(kuantitasUcum(13.5, 'g/dL')).toEqual({ value: 13.5, unit: 'g/dL', system: 'http://unitsofmeasure.org', code: 'g/dL' });
        expect(kuantitasUcum(250, 'ribu/uL').code).toBe('10*3/uL');
        expect(kuantitasUcum(4.5, 'juta/µL').code).toBe('10*6/uL');
        expect(kuantitasUcum(10, 'mm/jam').code).toBe('mm/h');
    });
    it('satuan tidak dikenal: null', () => {
        expect(kuantitasUcum(1, 'kotak')).toBeNull();
        expect(kuantitasUcum(1, '')).toBeNull();
    });
});

describe('kuantitasObat (jumlah obat diserahkan)', () => {
    it('satuan kemasan ke kode bentuk sediaan HL7', () => {
        expect(kuantitasObat(10, 'tablet')).toEqual({ value: 10, unit: 'Tablet', system: 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm', code: 'TAB' });
        expect(kuantitasObat(1, 'Kapsul').code).toBe('CAP');
        expect(kuantitasObat(1, 'botol sirup').code).toBe('SYRUP');
        expect(kuantitasObat(1, 'Tetes mata').code).toBe('OPDROP');
        expect(kuantitasObat(1, 'tetes').code).toBe('DROP');
        expect(kuantitasObat(1, 'Infus').code).toBe('IVSOL');
        expect(kuantitasObat(1, 'bedak').code).toBe('TOPPWD');
        expect(kuantitasObat(1, 'krim vagina').code).toBe('VAGCRM');
        expect(kuantitasObat(1, 'larutan').code).toBe('SOL');
        expect(kuantitasObat(60, 'mL')).toEqual({ value: 60, unit: 'mL', system: 'http://unitsofmeasure.org', code: 'mL' });
        expect(kuantitasObat(500, 'mg').code).toBe('mg');
    });
    it('satuan yang tidak diterima SATUSEHAT atau tidak dikenal: null', () => {
        for (const s of ['botol', 'injeksi', 'ampul', 'vial', '', null])
            expect(kuantitasObat(1, s)).toBeNull();
    });
});

describe('jenisSpesimen', () => {
    it('jenis spesimen ke SNOMED, yang khusus didahulukan', () => {
        expect(jenisSpesimen('Darah vena').coding[0].code).toBe('122555007');
        expect(jenisSpesimen('darah').coding[0].code).toBe('119297000');
        expect(jenisSpesimen('Urin pagi').coding[0].code).toBe('122575003');
    });
    it('tidak dikenal atau kosong: null', () => {
        expect(jenisSpesimen('swab')).toBeNull();
        expect(jenisSpesimen(null)).toBeNull();
    });
});

describe('kodeAlergi', () => {
    it('butir utuh di kamus ke SNOMED, sinonim dan awalan "alergi" dikenali', () => {
        expect(kodeAlergi('Udang')).toEqual({ kategori: 'food', coding: { system: 'http://snomed.info/sct', code: '227151004', display: 'Prawns' } });
        expect(kodeAlergi('alergi terhadap Parasetamol').coding.code).toBe('387517004');
        expect(kodeAlergi('kacang tanah').coding.code).toBe('256349002');
        expect(kodeAlergi('debu').kategori).toBe('environment');
    });
    it('tidak cocok utuh: null (tidak ditebak)', () => {
        for (const t of ['amoksisilin ruam', 'obat warung', 'tidak tahu', '', null])
            expect(kodeAlergi(t)).toBeNull();
    });
    it('butirAlergi memisah baris, koma, titik koma', () => {
        expect(butirAlergi('telur, udang;\nsusu ')).toEqual(['telur', 'udang', 'susu']);
    });
});
