import { jest } from '@jest/globals';
import { buatLayananKirimSatusehat } from './kunjungan.js';

/** Klien tiruan: memberi id berurutan untuk Location dan setiap entri Bundle. */
const klien = () => ({
    cariPasienNik: async () => ({ ditemukan: false }),
    cariNakesNik: async () => ({ ditemukan: false }),
    buat: async () => ({ id: 'LOC-1' }),
    cariIdentifier: async () => [],
    kirimBundle: async (bundel) => bundel.entry.map((e, i) => ({ tipe: e.resource.resourceType, id: `${e.resource.resourceType}-${i}` })),
});

function buatMock(kunjOverride = {}, klienKustom = klien()) {
    const tersimpan = { encounter: [], practitioner: [], location: [] };
    const repo = {
        ambilKunjunganUntukSatusehat: jest.fn(async () => ({
            id: 10, jenis: 'AMB', status: 'finished', tahap_layanan: 'ditutup',
            mulai: new Date('2026-11-24T03:00:00.000Z'), selesai: new Date('2026-11-24T04:00:00.000Z'), waktu_tutup: new Date('2026-11-24T04:00:00.000Z'),
            encounter_id: null, lokasi_id: 1, lokasi_nama: 'Poli Umum 1', ihs_location_id: null,
            pasien_id: 2, pasien_nama: 'BUDI SANTOSO', pasien_nik: '3201010101800001', pasien_ihs: 'P02478375538',
            dokter_id: 3, dokter_nama: 'dr. Ahmad', dokter_nik: '3201010101750001', ihs_practitioner_id: '10009880728',
            pemeriksaan: { suhu: 36.8, tensi_sistol: 120, tensi_diastol: 80, nadi: 80, respirasi: 20, dibuat_pada: new Date('2026-11-24T03:30:00.000Z') },
            diagnosis: [{ kode_icd10: 'A09', nama: 'Diarrhoea and gastroenteritis of presumed infectious origin', peran: 'utama', urutan: 1 }],
            tindakan: [],
            obat: [],
            penunjang: [],
            odontogram: null,
            ugd: null,
            kia: null,
            ...kunjOverride,
        })),
        simpanIhsPasien: jest.fn(async () => {}),
        catatEncounterSatusehat: jest.fn(async (id, encId) => { tersimpan.encounter.push({ id, encId }); }),
        catatIhsPractitioner: jest.fn(async (id, ihs) => { tersimpan.practitioner.push({ id, ihs }); }),
        catatIhsLocation: jest.fn(async (id, ihs) => { tersimpan.location.push({ id, ihs }); }),
        catatTerkirimSatusehat: jest.fn(async (id, peta) => { tersimpan.terkirim = peta; }),
    };
    const audit = { catat: jest.fn(async () => {}) };
    const layanan = buatLayananKirimSatusehat({ klienAktif: async () => ({ environment: 'sandbox', organizationId: 'org-1', klien: klienKustom }), audit, repo });
    return { layanan, repo, tersimpan };
}

describe('layanan kirim SATUSEHAT', () => {
    it('membuat Location otomatis bila belum ada, lalu mengirim Bundle Encounter + Condition + Observation TTV + Composition', async () => {
        const { layanan, tersimpan } = buatMock();
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h.ok).toBe(true);
        expect(h.data.encounter_id).toBeTruthy();
        expect(h.data.jumlah_resource).toBe(8); // 1 Encounter + 1 Condition + 5 Observation TTV + 1 Composition
        expect(tersimpan.location).toHaveLength(1);
        expect(tersimpan.encounter[0]).toEqual({ id: 10, encId: h.data.encounter_id });
    });

    it('mengirim Medication/Request/Dispense (KFA) dan Lab (ServiceRequest/Specimen/Observation/DiagnosticReport)', async () => {
        const { layanan } = buatMock({
            pemeriksaan: { suhu: 37.2, alergi: 'Penisilin', dibuat_pada: new Date('2026-11-24T03:30:00.000Z') },
            obat: [{ id: 1, status_resep: 'diserahkan', waktu_resep: new Date('2026-11-24T03:40:00.000Z'), waktu_siap: new Date('2026-11-24T03:50:00.000Z'), aturan_pakai: '3x1', jumlah: 10, kfa_kode: '91000001', kfa_nama: 'Paracetamol 500 mg', nama_tampil: 'Paracetamol', satuan: 'tablet' }],
            penunjang: [{ id: 1, jenis: 'lab', kode_loinc: '718-7', nama: 'Hemoglobin', status: 'selesai', dibuat_pada: new Date('2026-11-24T03:20:00.000Z'), nilai: '13.5', satuan: 'g/dL', jenis_spesimen: 'Darah vena', divalidasi_pada: new Date('2026-11-24T03:45:00.000Z') }],
        });
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h.ok).toBe(true);
        const tipe = h.data.resources.map((r) => r.tipe);
        expect(tipe).toEqual(expect.arrayContaining([
            'Encounter', 'Condition',
            'Medication', 'MedicationRequest', 'MedicationDispense',
            'ServiceRequest', 'Specimen', 'Observation', 'DiagnosticReport',
            'Composition',
        ]));
    });

    it('memenuhi aturan sandbox: identifier Encounter, issued dan performer Observation, satuan UCUM', async () => {
        let bundel;
        const { layanan } = buatMock({ id_layanan: 'RJ-001' }, { ...klien(), kirimBundle: async (b) => { bundel = b; return klien().kirimBundle(b); } });
        expect((await layanan.kirimKunjungan({ id: 1 }, 10)).ok).toBe(true);
        const sumber = bundel.entry.map((e) => e.resource);
        expect(sumber[0].identifier).toEqual([{ system: 'http://sys-ids.kemkes.go.id/encounter/org-1', value: 'RJ-001' }]);
        const obs = sumber.filter((r) => r.resourceType === 'Observation');
        expect(obs.every((o) => o.issued && o.performer?.[0]?.reference === 'Practitioner/10009880728')).toBe(true);
        expect(obs.map((o) => o.valueQuantity.code)).toEqual(['Cel', 'mm[Hg]', 'mm[Hg]', '/min', '/min']);
    });

    it('tanda vital dicatat atas nama pengisinya (mis. perawat); tidak ditemukan atau gagal dicari: atas nama dokter', async () => {
        const performerTtv = async (pemeriksa, klienKustom = klien()) => {
            let bundel;
            const { layanan, tersimpan } = buatMock({ pemeriksaan: { suhu: 37, dibuat_pada: new Date('2026-11-24T03:30:00.000Z'), ...pemeriksa } }, { ...klienKustom, kirimBundle: async (b) => { bundel = b; return klien().kirimBundle(b); } });
            expect((await layanan.kirimKunjungan({ id: 1 }, 10)).ok).toBe(true);
            return { ref: bundel.entry.find((e) => e.resource.resourceType === 'Observation').resource.performer[0].reference, tersimpan };
        };
        expect((await performerTtv({ pemeriksa_id: 7, pemeriksa_ihs: 'N-PERAWAT' })).ref).toBe('Practitioner/N-PERAWAT');
        const dicari = await performerTtv({ pemeriksa_id: 7, pemeriksa_nik: '3201010101900001' }, { ...klien(), cariNakesNik: async () => ({ ditemukan: true, id: 'N-BARU' }) });
        expect(dicari.ref).toBe('Practitioner/N-BARU');
        expect(dicari.tersimpan.practitioner).toEqual([{ id: 7, ihs: 'N-BARU' }]);
        expect((await performerTtv({ pemeriksa_id: 7, pemeriksa_nik: '3201010101900001' })).ref).toBe('Practitioner/10009880728');
        expect((await performerTtv({ pemeriksa_id: 7, pemeriksa_nik: '1' }, { ...klien(), cariNakesNik: async () => { throw new Error('putus'); } })).ref).toBe('Practitioner/10009880728');
    });

    it('alergi di kamus dikirim sebagai AllergyIntolerance SNOMED; teks lengkap tetap di Composition yang di-escape', async () => {
        let bundel;
        const { layanan } = buatMock({ id_layanan: 'RJ-9', pemeriksaan: { suhu: 37, alergi: 'Amoksisilin <ruam>, Udang; alergi telur\nAmoxicillin', dibuat_pada: new Date('2026-11-24T03:30:00.000Z') } }, { ...klien(), kirimBundle: async (b) => { bundel = b; return klien().kirimBundle(b); } });
        expect((await layanan.kirimKunjungan({ id: 1 }, 10)).ok).toBe(true);
        const sumber = bundel.entry.map((e) => e.resource);
        const alergi = sumber.filter((r) => r.resourceType === 'AllergyIntolerance');
        // "Amoksisilin <ruam>" tidak cocok utuh, jadi tidak ditebak; "Amoxicillin" cocok.
        expect(alergi.map((a) => [a.category[0], a.code.coding[0].code])).toEqual([['food', '227151004'], ['food', '102263004'], ['medication', '372687004']]);
        expect(alergi[0]).toMatchObject({ recorder: { reference: 'Practitioner/10009880728' }, identifier: [{ value: 'RJ-9-227151004' }] });
        const bagian = sumber.find((r) => r.resourceType === 'Composition').section.find((x) => x.title === 'Riwayat Alergi');
        expect(bagian.text.div).toContain('Amoksisilin &lt;ruam&gt;');
    });

    it('Specimen dikirim terpisah setelah Bundle dengan ID ServiceRequest asli; gagal hanya menjadi peringatan', async () => {
        const dibuat = [];
        const k = { ...klien(), buat: async (r, o) => { dibuat.push([r, o]); if (r.resourceType === 'Specimen') throw new Error('lambat'); return { id: 'LOC-1' }; } };
        const { layanan } = buatMock({ penunjang: [{ id: 1, kode_loinc: '718-7', nama: 'Hemoglobin', nilai: '13', satuan: 'g/dL', jenis_spesimen: 'Darah vena', dibuat_pada: new Date('2026-11-24T03:20:00Z') }] }, k);
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h.ok).toBe(true);
        expect(h.data.resources.some((r) => r.tipe === 'Specimen')).toBe(false);
        const [spesimen, opsi] = dibuat.find(([r]) => r.resourceType === 'Specimen');
        expect(spesimen.request[0].reference).toMatch(/^ServiceRequest\/ServiceRequest-\d+$/);
        expect(spesimen.type.coding[0].code).toBe('122555007');
        expect(opsi).toEqual({ lama: true });
        expect(h.data.peringatan).toEqual(['Spesimen Hemoglobin belum terkirim: lambat']);
    });

    it('ditolak duplikat: Encounter dicari menurut nomor kunjungan dan ID-nya disimpan', async () => {
        const { GalatIntegrasi } = await import('@klira/integrasi');
        const dicari = [];
        const k = {
            ...klien(),
            kirimBundle: async () => { throw new GalatIntegrasi('Found duplicate resource: Encounter (RuleNumber: 20002)', { rincian: ['Found duplicate resource: Encounter (RuleNumber: 20002)'] }); },
            cariIdentifier: async (...a) => { dicari.push(a); return ['ENC-LAMA']; },
        };
        const { layanan, tersimpan } = buatMock({ id_layanan: 'RJ-001' }, k);
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h).toEqual({ ok: true, data: { kunjungan_id: 10, encounter_id: 'ENC-LAMA', sudah_ada: true, dipulihkan: true } });
        expect(dicari).toEqual([['Encounter', 'http://sys-ids.kemkes.go.id/encounter/org-1', 'RJ-001']]);
        expect(tersimpan.encounter).toEqual([{ id: 10, encId: 'ENC-LAMA' }]);
    });

    it('sebelum mengirim memeriksa nomor kunjungan: sudah ada satu dipulihkan tanpa kirim, lebih dari satu ditolak', async () => {
        let dikirim = 0;
        const satu = { ...klien(), cariIdentifier: async () => ['ENC-ADA'], kirimBundle: async () => { dikirim += 1; return []; } };
        const a = buatMock({}, satu);
        expect(await a.layanan.kirimKunjungan({ id: 1 }, 10)).toMatchObject({ ok: true, data: { encounter_id: 'ENC-ADA', dipulihkan: true } });
        expect(a.tersimpan.encounter).toEqual([{ id: 10, encId: 'ENC-ADA' }]);
        const dua = { ...klien(), cariIdentifier: async () => ['E1', 'E2'], kirimBundle: async () => { dikirim += 1; return []; } };
        const b = await buatMock({}, dua).layanan.kirimKunjungan({ id: 1 }, 10);
        expect(b).toMatchObject({ ok: false, pesan: expect.stringMatching(/2 kali/) });
        expect(dikirim).toBe(0);
    });

    it('jawaban tidak sampai (502 atau jaringan): pesan menyebut data mungkin sudah tersimpan', async () => {
        const { GalatIntegrasi } = await import('@klira/integrasi');
        const k = { ...klien(), kirimBundle: async () => { throw new GalatIntegrasi('SATUSEHAT menolak permintaan (HTTP 502).', { status: 502 }); } };
        expect(await buatMock({}, k).layanan.kirimKunjungan({ id: 1 }, 10)).toMatchObject({ ok: false, pesan: expect.stringMatching(/mungkin sudah tersimpan/) });
    });

    it('kirim perubahan: sama persis tidak dikirim; yang berubah PUT, yang baru POST, yang dihapus entered-in-error', async () => {
        const bundel = [];
        let n = 0;
        const k = { ...klien(), kirimBundle: async (b) => { bundel.push(b); return b.entry.map((e) => ({ tipe: e.resource.resourceType, id: e.resource.id ?? `${e.resource.resourceType}-${++n}` })); } };
        const ubah = { pemeriksaan: { suhu: 36.8, nadi: 80, dibuat_pada: new Date('2026-11-24T03:30:00.000Z') } };
        const { layanan, tersimpan } = buatMock(ubah, k);
        const awal = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(awal.ok).toBe(true);
        const encId = awal.data.encounter_id;
        expect(Object.keys(tersimpan.terkirim)).toEqual(['encounter', 'diagnosis:A09', 'ttv:8310-5', 'ttv:8867-4', 'ringkasan']);
        // Referensi tersimpan sudah berupa ID asli, bukan urn.
        expect(JSON.stringify(tersimpan.terkirim)).not.toContain('urn:uuid');

        Object.assign(ubah, { encounter_id: encId, satusehat_terkirim: tersimpan.terkirim });
        const sama = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(sama.data).toMatchObject({ diperbarui: true, tidak_berubah: true });
        expect(bundel).toHaveLength(1);

        const condLama = tersimpan.terkirim['diagnosis:A09'].id;
        const nadiLama = tersimpan.terkirim['ttv:8867-4'].id;
        Object.assign(ubah, {
            satusehat_terkirim: tersimpan.terkirim,
            diagnosis: [{ kode_icd10: 'K52.9', nama: 'Noninfective gastroenteritis', peran: 'utama', urutan: 1 }],
            pemeriksaan: { suhu: 36.8, dibuat_pada: new Date('2026-11-24T03:30:00.000Z') },
        });
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h.data).toMatchObject({ encounter_id: encId, diperbarui: true, jumlah_baru: 1, jumlah_dihapus: 2 });
        const e2 = bundel[1].entry;
        const cari = (url) => e2.find((e) => e.request.url === url);
        expect(cari(`Encounter/${encId}`).request.method).toBe('PUT');
        expect(cari('Condition').resource.encounter.reference).toBe(`Encounter/${encId}`);
        expect(cari(`Condition/${condLama}`).resource).toMatchObject({ verificationStatus: { coding: [{ code: 'entered-in-error' }] } });
        expect(cari(`Condition/${condLama}`).resource.clinicalStatus).toBeUndefined();
        expect(cari(`Observation/${nadiLama}`).resource.status).toBe('entered-in-error');
        // Suhu tidak berubah: tidak dikirim.
        expect(e2.some((e) => e.request.url === `Observation/${tersimpan.terkirim['ttv:8310-5'].id}`)).toBe(false);
        expect(tersimpan.terkirim['diagnosis:A09']).toMatchObject({ dihapus: true });

        // Kiriman berikutnya tanpa perubahan: yang sudah ditandai tidak dikirim lagi.
        Object.assign(ubah, { satusehat_terkirim: tersimpan.terkirim });
        expect((await layanan.kirimKunjungan({ id: 1 }, 10)).data.tidak_berubah).toBe(true);
    });

    it('rencana dikirim sebagai CarePlan, keluhan utama masuk Composition; tanpa diagnosis tidak dikirim', async () => {
        let bundel;
        const { layanan } = buatMock({ jenis: 'IMP', pemeriksaan: { suhu: 37, plan: 'Oralit, kontrol 3 hari', keluhan_utama: 'Diare 2 hari', dibuat_pada: new Date('2026-11-24T03:30:00.000Z') } }, { ...klien(), kirimBundle: async (b) => { bundel = b; return klien().kirimBundle(b); } });
        expect((await layanan.kirimKunjungan({ id: 1 }, 10)).ok).toBe(true);
        const sumber = bundel.entry.map((e) => e.resource);
        expect(sumber.find((r) => r.resourceType === 'CarePlan')).toMatchObject({ description: 'Oralit, kontrol 3 hari', category: [{ coding: [{ code: '736353004' }] }], intent: 'plan' });
        expect(sumber.find((r) => r.resourceType === 'Composition').section[0]).toMatchObject({ title: 'Keluhan Utama' });
        const tanpa = buatMock({ diagnosis: [] });
        const h = await tanpa.layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h).toMatchObject({ ok: false, pesan: expect.stringMatching(/diagnosis/) });
    });

    it('UGD dikirim sebagai EMER; resume, tindakan, dan penunjang masuk Composition; data tanpa kode diberi peringatan', async () => {
        let bundel;
        const { layanan } = buatMock({
            ugd: { triase: 'kuning', data: {} },
            tindakan: [{ kode_icd9cm: '86.59', nama: 'Jahit luka' }],
            obat: [{ id: 1, nama_tampil: 'Racikan A', kfa_kode: null }],
            penunjang: [
                { id: 1, kode_loinc: '718-7', nama: 'Hemoglobin', nilai: '13.5', satuan: 'g/dL' },
                { id: 2, kode_loinc: null, nama: 'Golongan Darah', nilai: 'O' },
            ],
            resume: { ringkasan: 'Luka robek dijahit', diagnosis_akhir: 'Vulnus laceratum', terapi: null, kondisi_pulang: 'Stabil', anjuran: 'Kontrol 3 hari' },
        }, { ...klien(), kirimBundle: async (b) => { bundel = b; return klien().kirimBundle(b); } });
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        const sumber = bundel.entry.map((e) => e.resource);
        expect(sumber[0].class.code).toBe('EMER');
        expect(sumber.find((r) => r.resourceType === 'Composition').section.map((x) => x.title)).toEqual([
            'Diagnosis', 'Tindakan', 'Pemeriksaan Penunjang', 'Ringkasan Perjalanan', 'Diagnosis Akhir', 'Kondisi Pulang', 'Anjuran',
        ]);
        expect(h.data.peringatan).toEqual([
            'Obat Racikan A tidak terkirim: kode KFA tidak sah.',
            'Pemeriksaan Golongan Darah tidak terkirim: belum berkode LOINC.',
        ]);
    });

    it('idempoten jika encounter_id sudah ada', async () => {
        const { layanan, tersimpan } = buatMock({ encounter_id: 'ENC-SUDAH-ADA' });
        const h = await layanan.kirimKunjungan({ id: 1 }, 10);
        expect(h).toEqual({ ok: true, data: { kunjungan_id: 10, encounter_id: 'ENC-SUDAH-ADA', sudah_ada: true } });
        expect(tersimpan.encounter).toHaveLength(0);
    });

    it('Location ditolak duplikat: ID lokasi bernama sama dipakai ulang dan disimpan', async () => {
        const dicari = [];
        const k = {
            ...klien(),
            buat: async () => { throw new Error('Found duplicate: Location (RuleNumber: 20002)'); },
            cariLokasi: async (nama) => { dicari.push(nama); return ['LOC-LAMA']; },
        };
        const { layanan, tersimpan } = buatMock({}, k);
        expect((await layanan.kirimKunjungan({ id: 1 }, 10)).ok).toBe(true);
        expect(dicari).toEqual(['Poli Umum 1']);
        expect(tersimpan.location).toEqual([{ id: 1, ihs: 'LOC-LAMA' }]);
    });

    it('in-flight lock: klik serentak pada kunjungan yang sama hanya mengirim satu Bundle', async () => {
        const { layanan, repo } = buatMock();
        const [a, b] = await Promise.all([layanan.kirimKunjungan({ id: 1 }, 10), layanan.kirimKunjungan({ id: 1 }, 10)]);
        expect(a).toEqual(b);
        expect(a.ok).toBe(true);
        expect(repo.ambilKunjunganUntukSatusehat).toHaveBeenCalledTimes(1);
    });
});
