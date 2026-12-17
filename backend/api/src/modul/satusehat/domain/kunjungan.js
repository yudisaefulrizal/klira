import { createHash, randomUUID } from 'node:crypto';
import * as db from '@klira/db';
import { gagal } from '../../../umum/hasil.js';
import { butirAlergi, jenisSpesimen, kodeAlergi, kuantitasObat, kuantitasUcum } from './terminologi.js';
import { petakanKiaKeFhir, petakanOdontogramKeFhir, petakanUgdKeFhir } from './mapper-klinis.js';

const LOINC_TTV = [
    ['suhu', '8310-5', 'Body temperature', 'Cel', 'Cel'],
    ['tensi_sistol', '8480-6', 'Systolic blood pressure', 'mmHg', 'mm[Hg]'],
    ['tensi_diastol', '8462-4', 'Diastolic blood pressure', 'mmHg', 'mm[Hg]'],
    ['nadi', '8867-4', 'Heart rate', 'beats/minute', '/min'],
    ['respirasi', '9279-1', 'Respiratory rate', 'breaths/minute', '/min'],
    ['tinggi', '8302-2', 'Body height', 'cm', 'cm'],
    ['berat', '29463-7', 'Body weight', 'kg', 'kg'],
    ['lingkar_perut', '8280-0', 'Waist Circumference at umbilicus by Tape measure', 'cm', 'cm'],
    ['spo2', '59408-5', 'Oxygen saturation in Arterial blood by Pulse oximetry', '%', '%'],
];

const BAGIAN_RESUME = [['ringkasan', 'Ringkasan Perjalanan'], ['diagnosis_akhir', 'Diagnosis Akhir'], ['terapi', 'Terapi'], ['kondisi_pulang', 'Kondisi Pulang'], ['anjuran', 'Anjuran']];

const iso = (d) => new Date(d).toISOString();
const lolos = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Narasi FHIR (XHTML); teks isian petugas di-escape agar tidak merusak XHTML. */
const teksNaratif = (t) => ({ status: 'generated', div: `<div xmlns="http://www.w3.org/1999/xhtml">${lolos(t)}</div>` });
const kanonik = (v) => (Array.isArray(v) ? v.map(kanonik) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, kanonik(v[k])])) : v);
/** Sidik isi resource (urutan kunci diabaikan) untuk mendeteksi perubahan sejak kiriman lalu. */
const sidik = (resource) => createHash('sha256').update(JSON.stringify(kanonik(resource))).digest('hex');

/** Versi `entered-in-error` resource yang sudah terkirim tetapi dihapus di klira (SATUSEHAT tidak menyediakan hapus). */
export function tandaiSalahInput(resource) {
    const r = structuredClone(resource);
    const verifikasi = { Condition: 'http://terminology.hl7.org/CodeSystem/condition-ver-status', AllergyIntolerance: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-verification' }[r.resourceType];
    if (verifikasi) {
        // FHIR: clinicalStatus tidak boleh ada bila verificationStatus entered-in-error.
        delete r.clinicalStatus;
        r.verificationStatus = { coding: [{ system: verifikasi, code: 'entered-in-error', display: 'Entered in Error' }] };
    }
    else {
        r.status = 'entered-in-error';
    }
    return r;
}

/**
 * Pengirim data klinis kunjungan ke SATUSEHAT (Encounter, Condition, Observation TTV, Procedure, dan ekstensi Poli Gigi/UGD/KIA)
 * dalam satu FHIR Transaction Bundle. Otomatis menyinkronkan IHS Patient, Practitioner, dan Location bila belum terisi.
 */
export function buatLayananKirimSatusehat({ klienAktif, audit, repo = db, sekarang = () => new Date() }) {
    const sedangDikirim = new Map();
    const ekstrakIhs = (res) => (typeof res === 'string' ? res : res?.ditemukan ? res.id : null);

    async function pastikanPasienIhs(kunj, klien) {
        if (kunj.pasien_ihs)
            return kunj.pasien_ihs;
        if (!kunj.pasien_nik)
            return null;
        const ihs = ekstrakIhs(await klien.cariPasienNik(kunj.pasien_nik));
        if (ihs)
            await repo.simpanIhsPasien(kunj.pasien_id, ihs);
        return ihs;
    }

    async function pastikanNakesIhs(kunj, klien) {
        return cariNakes(kunj.dokter_id, kunj.dokter_nik, kunj.ihs_practitioner_id, klien);
    }

    async function cariNakes(penggunaId, nik, ihsTersimpan, klien) {
        if (ihsTersimpan)
            return ihsTersimpan;
        if (!penggunaId || !nik)
            return null;
        const ihs = ekstrakIhs(await klien.cariNakesNik(nik));
        if (ihs)
            await repo.catatIhsPractitioner(penggunaId, ihs);
        return ihs;
    }

    /** Tenaga kesehatan pengisi tanda vital (mis. perawat). Tidak ditemukan atau gagal: dicatat atas nama dokter. */
    async function pemeriksaIhs(kunj, klien, dokterIhs) {
        const pm = kunj.pemeriksaan;
        if (!pm?.pemeriksa_id || pm.pemeriksa_id === kunj.dokter_id)
            return dokterIhs;
        try {
            return (await cariNakes(pm.pemeriksa_id, pm.pemeriksa_nik, pm.pemeriksa_ihs, klien)) || dokterIhs;
        }
        catch {
            return dokterIhs;
        }
    }

    async function pastikanLokasiIhs(kunj, klien, organizationId) {
        if (kunj.ihs_location_id)
            return kunj.ihs_location_id;
        if (!kunj.lokasi_id)
            return null;
        const nama = kunj.lokasi_nama || 'Poliklinik';
        let loc;
        try {
            loc = await klien.buat({
                resourceType: 'Location',
                status: 'active',
                name: nama,
                managingOrganization: { reference: `Organization/${organizationId}` },
            });
        }
        catch (e) {
            // Sudah pernah dibuat tetapi ID-nya tidak tersimpan (mis. database diisi ulang): ditolak duplikat tanpa ID.
            if (!/duplicate/i.test(e?.message ?? ''))
                throw e;
            const [id] = await klien.cariLokasi(nama);
            if (!id)
                throw e;
            loc = { id };
        }
        if (loc?.id)
            await repo.catatIhsLocation(kunj.lokasi_id, loc.id);
        return loc?.id ?? null;
    }

    return {
        async kirimKunjungan(p, kunjunganId, alamat = null) {
            const aktifKirim = sedangDikirim.get(kunjunganId);
            if (aktifKirim)
                return aktifKirim;
            const janji = (async () => {
                const kunj = await repo.ambilKunjunganUntukSatusehat(kunjunganId);
            if (!kunj)
                return gagal('tidak_ditemukan', 'Kunjungan tidak ditemukan.');
            // Sudah terkirim: kirim perubahan bila peta resource terkirim tersimpan; tanpa peta (mis. ID dipulihkan) tidak bisa.
            const lama = kunj.encounter_id ? kunj.satusehat_terkirim : null;
            if (kunj.encounter_id && !lama)
                return { ok: true, data: { kunjungan_id: kunjunganId, encounter_id: kunj.encounter_id, sudah_ada: true } };
            const perbarui = Boolean(lama);

            const aktif = await klienAktif();
            if (!aktif)
                return gagal('belum_lengkap', 'Kredensial SATUSEHAT belum diaktifkan.');
            const { klien, organizationId } = aktif;
            const sistemNomor = `http://sys-ids.kemkes.go.id/encounter/${organizationId}`;
            const nomorKunjungan = String(kunj.id_layanan ?? kunj.id);
            const simpanEncounter = async (encounterId, keterangan) => {
                await repo.catatEncounterSatusehat(kunjunganId, encounterId);
                await audit.catat({ pengguna_id: p?.id ?? null, aksi: 'input', entitas: 'satusehat_encounter', entitas_id: kunjunganId, keterangan, alamat });
            };

            try {
                // Periksa dulu: kiriman sebelumnya bisa sudah tersimpan walau jawabannya tidak sampai (502 atau batas waktu).
                const sudahAda = perbarui ? [] : await klien.cariIdentifier('Encounter', sistemNomor, nomorKunjungan);
                if (sudahAda.length === 1) {
                    await simpanEncounter(sudahAda[0], `Kunjungan ${kunjunganId} sudah ada di SATUSEHAT (Encounter/${sudahAda[0]}); ID dipulihkan`);
                    return { ok: true, data: { kunjungan_id: kunjunganId, encounter_id: sudahAda[0], sudah_ada: true, dipulihkan: true } };
                }
                if (sudahAda.length > 1)
                    return gagal('konflik', `Kunjungan ini tercatat ${sudahAda.length} kali di SATUSEHAT (Encounter ${sudahAda.join(', ')}). Tidak dikirim ulang; hubungi admin SATUSEHAT klinik.`);

                const [patientIhs, practitionerIhs, locationIhs] = await Promise.all([
                    pastikanPasienIhs(kunj, klien),
                    pastikanNakesIhs(kunj, klien),
                    pastikanLokasiIhs(kunj, klien, organizationId),
                ]);

                if (!patientIhs)
                    return gagal('belum_lengkap', 'IHS Number pasien belum tersedia (NIK pasien tidak ditemukan di SATUSEHAT).');
                if (!practitionerIhs)
                    return gagal('belum_lengkap', 'IHS Practitioner dokter belum tersedia (NIK dokter tidak ditemukan di SATUSEHAT).');
                if (!locationIhs)
                    return gagal('belum_lengkap', 'Lokasi poliklinik kunjungan belum memiliki IHS Location.');
                // Encounter wajib ber-diagnosis (sandbox RuleNumber 10457).
                if (!kunj.diagnosis.length)
                    return gagal('belum_lengkap', 'Kunjungan belum memiliki diagnosis; SATUSEHAT mewajibkan diagnosis untuk setiap kunjungan.');

                const refEnc = perbarui ? `Encounter/${kunj.encounter_id}` : `urn:uuid:${randomUUID()}`;
                const selesai = kunj.waktu_tutup ?? kunj.selesai ?? sekarang();
                const mulai = kunj.mulai ?? selesai;

                const entry = [];
                // Data yang tidak bisa dikirim diberitahukan ke petugas, bukan dilewati diam-diam.
                const peringatan = [];
                // Specimen dikirim terpisah setelah Bundle: validasinya di SATUSEHAT sekitar 22 detik sehingga Bundle berisi Specimen
                // dijawab 502 oleh gateway (batas 30 detik) walau tersimpan (teruji sandbox, 26 Nov 2026).
                const spesimenTertunda = [];
                // Setiap resource berkunci tetap per kunjungan. Kunci yang sudah terkirim dikirim ulang sebagai PUT ke ID lamanya.
                const kunciDipakai = new Map();
                const kunciUnik = (dasar) => {
                    const n = (kunciDipakai.get(dasar) ?? 0) + 1;
                    kunciDipakai.set(dasar, n);
                    return n > 1 ? `${dasar}#${n}` : dasar;
                };
                const tambah = (resource, kunciDasar) => {
                    const kunci = kunciUnik(kunciDasar);
                    const ada = lama?.[kunci];
                    if (ada && ada.tipe === resource.resourceType) {
                        const ref = `${ada.tipe}/${ada.id}`;
                        entry.push({ kunci, fullUrl: ref, request: { method: 'PUT', url: ref }, resource: { ...resource, id: ada.id } });
                        return ref;
                    }
                    const urn = `urn:uuid:${randomUUID()}`;
                    entry.push({ kunci, fullUrl: urn, request: { method: 'POST', url: resource.resourceType }, resource });
                    return urn;
                };

                const conditionRefs = [];
                for (const d of kunj.diagnosis) {
                    const ref = tambah({
                        resourceType: 'Condition',
                        clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active', display: 'Active' }] },
                        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis', display: 'Encounter Diagnosis' }] }],
                        code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: d.kode_icd10, display: d.nama }] },
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        encounter: { reference: refEnc },
                    }, `diagnosis:${d.kode_icd10}`);
                    conditionRefs.push({ condition: { reference: ref }, rank: conditionRefs.length + 1 });
                }

                // Encounter diletakkan di awal bundle dengan referensi ke Condition bila ada.
                entry.unshift({
                    kunci: 'encounter',
                    fullUrl: refEnc,
                    request: perbarui ? { method: 'PUT', url: refEnc } : { method: 'POST', url: 'Encounter' },
                    resource: {
                        resourceType: 'Encounter',
                        ...(perbarui ? { id: kunj.encounter_id } : {}),
                        // Wajib (sandbox RuleNumber 10117): nomor kunjungan klinik.
                        identifier: [{ system: sistemNomor, value: nomorKunjungan }],
                        status: kunj.tahap_layanan === 'ditutup' ? 'finished' : 'in-progress',
                        // Kunjungan bercatatan triase UGD yang tidak dirawat inap adalah gawat darurat.
                        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', ...(kunj.jenis === 'IMP' ? { code: 'IMP', display: 'inpatient encounter' } : kunj.ugd ? { code: 'EMER', display: 'emergency' } : { code: 'AMB', display: 'ambulatory' }) },
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        participant: [{ type: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-ParticipationType', code: 'ATND', display: 'attender' }] }], individual: { reference: `Practitioner/${practitionerIhs}`, display: kunj.dokter_nama } }],
                        period: { start: iso(mulai), ...(kunj.tahap_layanan === 'ditutup' ? { end: iso(selesai) } : {}) },
                        location: [{ location: { reference: `Location/${locationIhs}`, display: kunj.lokasi_nama } }],
                        serviceProvider: { reference: `Organization/${organizationId}` },
                        ...(conditionRefs.length ? { diagnosis: conditionRefs } : {}),
                        statusHistory: [{ status: 'arrived', period: { start: iso(mulai), end: iso(selesai) } }],
                    },
                });

                const pengukurIhs = await pemeriksaIhs(kunj, klien, practitionerIhs);
                if (kunj.pemeriksaan) {
                    const waktuObs = iso(kunj.pemeriksaan.dibuat_pada ?? selesai);
                    for (const [kolom, code, display, unit, unitCode] of LOINC_TTV) {
                        const nilai = Number(kunj.pemeriksaan[kolom]);
                        if (!Number.isFinite(nilai) || nilai <= 0)
                            continue;
                        tambah({
                            resourceType: 'Observation',
                            status: 'final',
                            category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
                            code: { coding: [{ system: 'http://loinc.org', code, display }] },
                            subject: { reference: `Patient/${patientIhs}` },
                            encounter: { reference: refEnc },
                            effectiveDateTime: waktuObs,
                            // Wajib (sandbox RuleNumber 10296 dan 10383).
                            issued: waktuObs,
                            performer: [{ reference: `Practitioner/${pengukurIhs}` }],
                            valueQuantity: { value: nilai, unit, system: 'http://unitsofmeasure.org', code: unitCode },
                        }, `ttv:${code}`);
                    }
                }

                const tindakanRefs = [];
                for (const t of kunj.tindakan) {
                    if (!t.kode_icd9cm)
                        continue;
                    const ref = tambah({
                        resourceType: 'Procedure',
                        status: 'completed',
                        code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-9-cm', code: t.kode_icd9cm, display: t.nama }] },
                        subject: { reference: `Patient/${patientIhs}` },
                        encounter: { reference: refEnc },
                        performedPeriod: { start: iso(mulai), end: iso(selesai) },
                    }, `tindakan:${t.kode_icd9cm}`);
                    tindakanRefs.push({ reference: ref });
                }

                // Ekstensi poli (Gigi, UGD, KIA) dari mapper-klinis.js
                const ekstensi = [
                    ...(kunj.odontogram ? petakanOdontogramKeFhir(kunj.odontogram, { patientIhsId: patientIhs, encounterId: undefined, effectiveDateTime: iso(selesai) }) : []),
                    ...(kunj.ugd ? petakanUgdKeFhir(kunj.ugd, { patientIhsId: patientIhs, encounterId: undefined }) : []),
                    ...(kunj.kia ? petakanKiaKeFhir(kunj.kia, { patientIhsId: patientIhs, encounterId: undefined, effectiveDateTime: iso(selesai) }) : []),
                ];
                // Observation wajib `issued` dan `performer` (sandbox RuleNumber 10296, 10383); pemeta poli tidak mengisinya.
                for (const r of ekstensi) {
                    const obs = r.resourceType === 'Observation'
                        ? { issued: r.effectiveDateTime ?? iso(selesai), performer: [{ reference: `Practitioner/${practitionerIhs}` }] }
                        : r.resourceType === 'Immunization'
                            ? { performer: [`Practitioner/${practitionerIhs}`, `Organization/${organizationId}`].map((reference) => ({
                                function: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0443', code: 'AP', display: 'Administering Provider' }] },
                                actor: { reference },
                            })) }
                            : {};
                    const kodeEkstensi = (r.code ?? r.vaccineCode)?.coding?.[0]?.code ?? '';
                    tambah({ ...r, ...obs, encounter: { reference: refEnc } }, `poli:${r.resourceType}:${kodeEkstensi}:${r.bodySite?.[0]?.text ?? ''}`);
                }

                // Alergi di klira berupa teks bebas. AllergyIntolerance wajib berkode dan ber-`recorder` (sandbox RuleNumber 10078, 10375),
                // jadi hanya butir yang ada di kamus alergen dikirim sebagai AllergyIntolerance; teks lengkap tetap di Composition.
                const alergiTeks = String(kunj.pemeriksaan?.alergi ?? '').trim();
                const adaAlergi = alergiTeks && !['tidak ada', 'none', '-'].includes(alergiTeks.toLowerCase());
                if (adaAlergi) {
                    const waktuAlergi = iso(kunj.pemeriksaan.dibuat_pada ?? selesai);
                    const sudah = new Set();
                    for (const butir of butirAlergi(alergiTeks)) {
                        const alergen = kodeAlergi(butir);
                        if (!alergen || sudah.has(alergen.coding.code))
                            continue;
                        sudah.add(alergen.coding.code);
                        tambah({
                            resourceType: 'AllergyIntolerance',
                            identifier: [{ system: `http://sys-ids.kemkes.go.id/allergy/${organizationId}`, use: 'official', value: `${nomorKunjungan}-${alergen.coding.code}` }],
                            clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', code: 'active', display: 'Active' }] },
                            verificationStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-verification', code: 'confirmed', display: 'Confirmed' }] },
                            category: [alergen.kategori],
                            code: { coding: [alergen.coding], text: butir },
                            patient: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                            encounter: { reference: refEnc },
                            recordedDate: waktuAlergi,
                            recorder: { reference: `Practitioner/${pengukurIhs}` },
                        }, `alergi:${alergen.coding.code}`);
                    }
                }

                // Medication, MedicationRequest, & MedicationDispense (untuk item obat dengan kode KFA sah)
                const medRefs = [];
                for (const o of kunj.obat ?? []) {
                    const kfa = String(o.kfa_kode ?? '').trim();
                    if (!/^(91|92|93)\d{6}$/.test(kfa)) {
                        peringatan.push(`Obat ${o.nama_tampil || o.kfa_nama || kfa} tidak terkirim: kode KFA tidak sah.`);
                        continue;
                    }
                    const namaObat = o.kfa_nama || o.nama_tampil || kfa;
                    // Nomor lokal resep dan item resep wajib (sandbox RuleNumber 10380, 10388, 10389); jenis obat wajib (10031).
                    const nomorResep = [
                        { system: `http://sys-ids.kemkes.go.id/prescription/${organizationId}`, use: 'official', value: String(o.resep_id ?? o.id) },
                        { system: `http://sys-ids.kemkes.go.id/prescription-item/${organizationId}`, use: 'official', value: String(o.id) },
                    ];
                    const medRef = tambah({
                        resourceType: 'Medication',
                        meta: { profile: ['https://fhir.kemkes.go.id/r4/StructureDefinition/Medication'] },
                        identifier: [{ system: `http://sys-ids.kemkes.go.id/medication/${organizationId}`, use: 'official', value: String(o.id) }],
                        code: { coding: [{ system: 'http://sys-ids.kemkes.go.id/kfa', code: kfa, display: namaObat }] },
                        status: 'active',
                        extension: [{
                            url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
                            valueCodeableConcept: { coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/medication-type', code: 'NC', display: 'Non-compound' }] },
                        }],
                    }, `obat:${o.id}:medication`);
                    const reqRef = tambah({
                        resourceType: 'MedicationRequest',
                        identifier: nomorResep,
                        status: 'completed',
                        intent: 'order',
                        medicationReference: { reference: medRef, display: namaObat },
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        encounter: { reference: refEnc },
                        authoredOn: iso(o.waktu_resep ?? selesai),
                        requester: { reference: `Practitioner/${practitionerIhs}`, display: kunj.dokter_nama },
                        ...(o.aturan_pakai ? { dosageInstruction: [{ text: o.aturan_pakai }] } : {}),
                    }, `obat:${o.id}:permintaan`);
                    medRefs.push({ reference: reqRef });
                    if (['diserahkan', 'selesai'].includes(o.status_resep)) {
                        tambah({
                            resourceType: 'MedicationDispense',
                            identifier: nomorResep,
                            status: 'completed',
                            medicationReference: { reference: medRef, display: namaObat },
                            subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                            context: { reference: refEnc },
                            authorizingPrescription: [{ reference: reqRef }],
                            ...(kuantitasObat(o.jumlah, o.satuan) ? { quantity: kuantitasObat(o.jumlah, o.satuan) } : {}),
                            whenHandedOver: iso(o.waktu_siap ?? selesai),
                        }, `obat:${o.id}:penyerahan`);
                    }
                }

                // Penunjang / Lab: ServiceRequest, Specimen, Observation Hasil, & DiagnosticReport
                const laporanRefs = [];
                for (const pnj of kunj.penunjang ?? []) {
                    const loinc = String(pnj.kode_loinc ?? '').trim();
                    if (!loinc) {
                        peringatan.push(`Pemeriksaan ${pnj.nama} tidak terkirim: belum berkode LOINC.`);
                        continue;
                    }
                    const srRef = tambah({
                        resourceType: 'ServiceRequest',
                        status: pnj.nilai !== null && pnj.nilai !== undefined ? 'completed' : 'active',
                        intent: 'order',
                        code: { coding: [{ system: 'http://loinc.org', code: loinc, display: pnj.nama }] },
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        encounter: { reference: refEnc },
                        authoredOn: iso(pnj.dibuat_pada ?? mulai),
                        requester: { reference: `Practitioner/${practitionerIhs}`, display: kunj.dokter_nama },
                        // Wajib (sandbox RuleNumber 10377).
                        performer: [{ reference: `Practitioner/${practitionerIhs}` }],
                    }, `lab:${pnj.id}:permintaan`);
                    if (pnj.nilai !== null && pnj.nilai !== undefined) {
                        // Specimen wajib berjenis SNOMED (RuleNumber 10070); jenis yang tidak dikenal tidak dikirim sebagai Specimen.
                        const tipeSpesimen = jenisSpesimen(pnj.jenis_spesimen ?? pnj.asal_spesimen);
                        if (tipeSpesimen) {
                            spesimenTertunda.push({ srRef, kunci: `lab:${pnj.id}:spesimen`, nama: pnj.nama, resource: {
                                resourceType: 'Specimen',
                                status: 'available',
                                type: tipeSpesimen,
                                subject: { reference: `Patient/${patientIhs}` },
                                ...(pnj.waktu_ambil_spesimen ? { collection: { collectedDateTime: iso(pnj.waktu_ambil_spesimen) } } : {}),
                            } });
                        }
                        const numNilai = Number(pnj.nilai);
                        // Satuan wajib UCUM (RuleNumber 10012); satuan tidak dikenal dikirim sebagai teks.
                        const kuantitas = Number.isFinite(numNilai) ? kuantitasUcum(numNilai, pnj.satuan) : null;
                        const obsRef = tambah({
                            resourceType: 'Observation',
                            status: 'final',
                            category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'laboratory', display: 'Laboratory' }] }],
                            code: { coding: [{ system: 'http://loinc.org', code: loinc, display: pnj.nama }] },
                            subject: { reference: `Patient/${patientIhs}` },
                            encounter: { reference: refEnc },
                            effectiveDateTime: iso(pnj.divalidasi_pada ?? selesai),
                            issued: iso(pnj.divalidasi_pada ?? selesai),
                            performer: [{ reference: `Practitioner/${practitionerIhs}` }],
                            ...(kuantitas ? { valueQuantity: kuantitas } : { valueString: [pnj.nilai, pnj.satuan].filter(Boolean).join(' ') }),
                        }, `lab:${pnj.id}:hasil`);
                        const laporanRef = tambah({
                            resourceType: 'DiagnosticReport',
                            status: 'final',
                            category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0074', code: 'LAB', display: 'Laboratory' }] }],
                            code: { coding: [{ system: 'http://loinc.org', code: loinc, display: pnj.nama }] },
                            subject: { reference: `Patient/${patientIhs}` },
                            encounter: { reference: refEnc },
                            basedOn: [{ reference: srRef }],
                            result: [{ reference: obsRef }],
                            // Wajib (RuleNumber 10384).
                            performer: [{ reference: `Practitioner/${practitionerIhs}` }, { reference: `Organization/${organizationId}` }],
                            effectiveDateTime: iso(pnj.divalidasi_pada ?? selesai),
                            issued: iso(pnj.divalidasi_pada ?? selesai),
                        }, `lab:${pnj.id}:laporan`);
                        laporanRefs.push({ reference: laporanRef });
                    }
                }

                // Rencana rawat (isian "plan" pemeriksaan) sebagai CarePlan teks (diterima sandbox, 26 Nov 2026).
                const rencana = String(kunj.pemeriksaan?.plan ?? '').trim();
                if (rencana) {
                    tambah({
                        resourceType: 'CarePlan',
                        status: kunj.tahap_layanan === 'ditutup' ? 'completed' : 'active',
                        intent: 'plan',
                        category: [{ coding: [kunj.jenis === 'IMP'
                            ? { system: 'http://snomed.info/sct', code: '736353004', display: 'Inpatient care plan' }
                            : { system: 'http://snomed.info/sct', code: '736271009', display: 'Outpatient care plan' }] }],
                        title: 'Rencana Perawatan',
                        description: rencana,
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        encounter: { reference: refEnc },
                        created: iso(kunj.pemeriksaan.dibuat_pada ?? selesai),
                        author: { reference: `Practitioner/${practitionerIhs}`, display: kunj.dokter_nama },
                    }, 'rencana');
                }

                // Composition (Resume Medis / Ringkasan Kunjungan)
                if (kunj.diagnosis.length || kunj.pemeriksaan) {
                    const sections = [];
                    const keluhan = String(kunj.pemeriksaan?.keluhan_utama ?? '').trim();
                    if (keluhan)
                        sections.push({ title: 'Keluhan Utama', text: teksNaratif(keluhan) });
                    if (conditionRefs.length)
                        sections.push({ title: 'Diagnosis', entry: conditionRefs.map((c) => c.condition) });
                    if (tindakanRefs.length)
                        sections.push({ title: 'Tindakan', entry: tindakanRefs });
                    if (medRefs.length)
                        sections.push({ title: 'Terapi Obat', entry: medRefs });
                    if (laporanRefs.length)
                        sections.push({ title: 'Pemeriksaan Penunjang', entry: laporanRefs });
                    if (adaAlergi)
                        sections.push({ title: 'Riwayat Alergi', text: teksNaratif(alergiTeks) });
                    const vaksin = kunj.kia?.data?.vaksin;
                    if (vaksin && !ekstensi.some((r) => r.resourceType === 'Immunization'))
                        sections.push({ title: 'Imunisasi', text: teksNaratif([vaksin, kunj.kia.data.batch_vaksin && `batch ${kunj.kia.data.batch_vaksin}`, kunj.kia.data.dosis_vaksin].filter(Boolean).join(', ')) });
                    // Resume medis tulisan dokter (bila sudah dibuat).
                    for (const [kunci, title] of BAGIAN_RESUME) {
                        const isi = String(kunj.resume?.[kunci] ?? '').trim();
                        if (isi)
                            sections.push({ title, text: teksNaratif(isi) });
                    }
                    if (!sections.length)
                        sections.push({ title: 'Ringkasan Klinis', text: teksNaratif(kunj.pemeriksaan?.asesmen || kunj.pemeriksaan?.keluhan_utama || 'Kunjungan selesai') });
                    tambah({
                        resourceType: 'Composition',
                        status: 'final',
                        type: { coding: [{ system: 'http://loinc.org', code: kunj.jenis === 'IMP' ? '18842-5' : '11506-3', display: kunj.jenis === 'IMP' ? 'Discharge summary' : 'Progress note' }] },
                        subject: { reference: `Patient/${patientIhs}`, display: kunj.pasien_nama },
                        encounter: { reference: refEnc },
                        date: iso(selesai),
                        author: [{ reference: `Practitioner/${practitionerIhs}`, display: kunj.dokter_nama }],
                        title: kunj.jenis === 'IMP' ? 'Resume Medis Rawat Inap' : 'Ringkasan Kunjungan Rawat Jalan',
                        custodian: { reference: `Organization/${organizationId}` },
                        section: sections,
                    }, 'ringkasan');
                }

                // Kirim perubahan: resource yang sama persis dengan kiriman lalu dilewati; yang tidak lagi ada di klira ditandai entered-in-error.
                const dibangun = new Set(entry.map((e) => e.kunci));
                const dihapus = perbarui
                    ? Object.entries(lama).filter(([k, v]) => !dibangun.has(k) && !v.dihapus && v.badan && !['Encounter', 'Specimen'].includes(v.tipe))
                    : [];
                const kirimEntri = [
                    ...entry.filter((e) => e.request.method === 'POST' || lama?.[e.kunci]?.dihapus || sidik(e.resource) !== lama?.[e.kunci]?.sidik),
                    ...dihapus.map(([kunci, v]) => ({ kunci, fullUrl: `${v.tipe}/${v.id}`, request: { method: 'PUT', url: `${v.tipe}/${v.id}` }, resource: tandaiSalahInput(v.badan), dihapus: true })),
                ];
                const spesimenBaru = spesimenTertunda.filter((sp) => !lama?.[sp.kunci]);
                if (perbarui && !kirimEntri.length && !spesimenBaru.length)
                    return { ok: true, data: { kunjungan_id: kunjunganId, encounter_id: kunj.encounter_id, diperbarui: true, tidak_berubah: true, ...(peringatan.length ? { peringatan } : {}) } };

                const hasil = kirimEntri.length
                    ? await klien.kirimBundle({ resourceType: 'Bundle', type: 'transaction', entry: kirimEntri.map(({ fullUrl, request, resource }) => ({ fullUrl, request, resource })) })
                    : [];
                const encounterId = perbarui ? kunj.encounter_id : hasil.find((h) => h.tipe === 'Encounter')?.id ?? null;
                if (!encounterId)
                    return gagal('konflik', 'SATUSEHAT tidak mengembalikan ID Encounter.');

                // Peta resource terkirim, dengan referensi urn diganti `Tipe/id` agar sidiknya sebanding pada kiriman berikutnya.
                const refAsli = new Map(kirimEntri.map((e, i) => [e.fullUrl, `${hasil[i].tipe}/${hasil[i].id}`]));
                const asli = (o) => JSON.parse(JSON.stringify(o), (_k, v) => (typeof v === 'string' && refAsli.has(v) ? refAsli.get(v) : v));
                const terkirim = { ...(lama ?? {}) };
                const idTerkirim = new Map(kirimEntri.map((e, i) => [e.kunci, hasil[i].id]));
                for (const e of [...entry, ...kirimEntri.filter((x) => x.dihapus)]) {
                    const id = e.resource.id ?? idTerkirim.get(e.kunci);
                    const badan = asli({ ...e.resource, id });
                    terkirim[e.kunci] = { tipe: e.resource.resourceType, id, sidik: sidik(badan), badan, ...(e.dihapus ? { dihapus: true } : {}) };
                }

                if (perbarui) {
                    await audit.catat({ pengguna_id: p?.id ?? null, aksi: 'perbaikan', entitas: 'satusehat_encounter', entitas_id: kunjunganId, keterangan: `Perubahan kunjungan ${kunjunganId} dikirim ke SATUSEHAT (Encounter/${encounterId}, ${kirimEntri.length} resource)`, alamat });
                }
                else {
                    await simpanEncounter(encounterId, `Kunjungan ${kunjunganId} terkirim ke SATUSEHAT (Encounter/${encounterId}, ${hasil.length} resource)`);
                }
                // Specimen: ServiceRequest-nya sudah punya ID asli; kegagalan tidak membatalkan kunjungan yang sudah tercatat.
                for (const sp of spesimenBaru) {
                    try {
                        const r = await klien.buat({ ...sp.resource, request: [{ reference: refAsli.get(sp.srRef) ?? sp.srRef }] }, { lama: true });
                        hasil.push({ tipe: 'Specimen', id: r.id });
                        terkirim[sp.kunci] = { tipe: 'Specimen', id: r.id };
                    }
                    catch (e) {
                        peringatan.push(`Spesimen ${sp.nama} belum terkirim: ${e?.message ?? 'kesalahan tak terduga'}`);
                    }
                }
                await repo.catatTerkirimSatusehat(kunjunganId, terkirim);
                const tambahan = perbarui
                    ? { diperbarui: true, jumlah_diubah: kirimEntri.filter((e) => e.request.method === 'PUT' && !e.dihapus).length, jumlah_baru: kirimEntri.filter((e) => e.request.method === 'POST').length, jumlah_dihapus: dihapus.length }
                    : {};
                return { ok: true, data: { kunjungan_id: kunjunganId, encounter_id: encounterId, jumlah_resource: hasil.length, resources: hasil, ...tambahan, ...(peringatan.length ? { peringatan } : {}) } };
            }
            catch (e) {
                // Sudah pernah terkirim (mis. ID gagal tersimpan): SATUSEHAT menolak sebagai duplikat tanpa memberi ID,
                // jadi Encounter dicari menurut nomor kunjungan klinik lalu ID-nya disimpan (teruji di sandbox, 26 Nov 2026).
                if ((e?.rincian ?? []).some((r) => /duplicate resource: Encounter/i.test(r))) {
                    const ada = await klien.cariIdentifier('Encounter', sistemNomor, nomorKunjungan).catch(() => []);
                    if (ada.length === 1) {
                        await simpanEncounter(ada[0], `Kunjungan ${kunjunganId} sudah ada di SATUSEHAT (Encounter/${ada[0]}); ID dipulihkan`);
                        return { ok: true, data: { kunjungan_id: kunjunganId, encounter_id: ada[0], sudah_ada: true, dipulihkan: true } };
                    }
                }
                // Jawaban tidak sampai: data mungkin sudah tersimpan. Kiriman berikutnya memeriksa dulu sebelum mengirim.
                if (e?.jaringan || (e?.status ?? 0) >= 500)
                    return gagal('konflik', 'Jawaban SATUSEHAT tidak diterima; data mungkin sudah tersimpan. Tunggu beberapa menit lalu kirim lagi, klira akan memeriksa dulu sebelum mengirim ulang.');
                // Semua alasan penolakan (tanpa "due to previous error") supaya petugas tahu semua yang perlu dibetulkan.
                const alasan = [...new Set((e?.rincian ?? []).filter((r) => !/due to previous error/i.test(r)))];
                return gagal('konflik', alasan.length > 1 ? `SATUSEHAT menolak kiriman: ${alasan.join('; ')}` : (e?.message ?? 'Gagal mengirim bundle ke SATUSEHAT.'));
            }
            })();
            sedangDikirim.set(kunjunganId, janji);
            try {
                return await janji;
            }
            finally {
                sedangDikirim.delete(kunjunganId);
            }
        },
    };
}
