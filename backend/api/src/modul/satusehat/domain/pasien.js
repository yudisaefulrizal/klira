import { PENGATURAN_SATUSEHAT as S } from '@klira/shared';

/** Batas waktu per panggilan saat pendaftaran: petugas tidak boleh menunggu lama bila SATUSEHAT lambat. */
export const BATAS_WAKTU_PENDAFTARAN_MS = 4000;

const tanggalIso = (t) => {
    if (!t)
        return null;
    if (t instanceof Date)
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    return String(t).slice(0, 10);
};
const samaNama = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * Patient baru untuk pasien tanpa NIK yang bisa didaftarkan SATUSEHAT: bayi baru lahir (NIK ibu) dan WNA (paspor; KITAS ditolak).
 * Aturan sandbox (26 Nov 2026): alamat berkode wilayah wajib (RuleNumber 10621-10624), `multipleBirthInteger` wajib dan minimal 0
 * (0 = kelahiran tunggal). Tanpa kode desa/kelurahan: null.
 */
export function pasienBaruFhir(p) {
    const [prov, kab, kec, desa] = String(p.kode_wilayah ?? '').split('.');
    if (!prov || !kab || !kec || !desa)
        return null;
    const kode = { province: prov, city: `${prov}${kab}`, district: `${prov}${kab}${kec}`, village: `${prov}${kab}${kec}${desa}` };
    return {
        resourceType: 'Patient',
        meta: { profile: ['https://fhir.kemkes.go.id/r4/StructureDefinition/Patient'] },
        identifier: [p.jalur_identitas === 'paspor'
            ? { use: 'official', system: 'https://fhir.kemkes.go.id/id/paspor', value: p.nomor_paspor }
            : { use: 'official', system: 'https://fhir.kemkes.go.id/id/nik-ibu', value: p.nik_ibu }],
        active: true,
        name: [{ use: 'official', text: p.nama }],
        gender: p.jenis_kelamin === 'perempuan' ? 'female' : 'male',
        birthDate: tanggalIso(p.tanggal_lahir),
        multipleBirthInteger: 0,
        address: [{
            use: 'home',
            line: [String(p.alamat ?? '').trim() || '-'],
            country: 'ID',
            extension: [{ url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/administrativeCode', extension: Object.entries(kode).map(([url, valueCode]) => ({ url, valueCode })) }],
        }],
    };
}

/**
 * Cari pasien di SATUSEHAT menurut NIK lalu simpan IHS Number. Tidak pernah melempar galat:
 * pendaftaran harus tetap berhasil walau SATUSEHAT mati atau belum dikonfigurasi.
 *
 * Opsi: `paksa` mencari ulang walau IHS Number sudah ada (tidak ditemukan berarti dikosongkan, gagal berarti dibiarkan);
 * `nikBerubah` mengosongkan IHS Number lama lebih dulu karena milik NIK sebelumnya.
 * Hasil: { status: sudah | dilewati | terhubung | tidak_ditemukan | gagal, ihs_number?, alasan?, pesan? }.
 */
export function buatSinkronIhs({ repo, klienAktif, audit }) {
    return async function sinkronIhs(p, pasienId, { paksa = false, nikBerubah = false, alamat } = {}) {
        try {
            const pasien = await repo.pasienUntukSinkron(pasienId);
            if (!pasien)
                return { status: 'dilewati', alasan: 'pasien_tidak_ada', pesan: '' };
            const catat = (keterangan) => audit.catat({ pengguna_id: p.id, aksi: 'perbaikan', entitas: 'pasien', entitas_id: pasienId, keterangan, alamat });
            if (nikBerubah && pasien.ihs_number) {
                await repo.isiIhs(pasienId, null);
                pasien.ihs_number = null;
                await catat('IHS Number dihapus karena NIK berubah');
            }
            if (pasien.ihs_number && !paksa)
                return { status: 'sudah', ihs_number: pasien.ihs_number, pesan: '' };
            const bayi = !pasien.nik && pasien.jalur_identitas === 'bayi' && pasien.nik_ibu;
            const wna = !pasien.nik && pasien.jalur_identitas === 'paspor' && pasien.nomor_paspor;
            if (!pasien.nik && !bayi && !wna)
                return { status: 'dilewati', alasan: 'tanpa_nik', pesan: S.ihs.tanpaNik };
            const resourceBaru = bayi || wna ? pasienBaruFhir(pasien) : null;
            if ((bayi || wna) && !resourceBaru)
                return { status: 'dilewati', alasan: 'tanpa_wilayah', pesan: S.ihs.baruTanpaWilayah };
            const aktif = await klienAktif({ batasWaktuMs: BATAS_WAKTU_PENDAFTARAN_MS });
            if (!aktif)
                return { status: 'dilewati', alasan: 'belum_dikonfigurasi', pesan: S.ihs.belumDikonfigurasi };
            if (bayi || wna) {
                // Cari dulu (bayi: NIK ibu + tanggal lahir + nama; WNA: nama + tanggal lahir + jenis kelamin): kiriman ulang ditolak duplikat tanpa menyebut ID.
                const cocok = async () => {
                    if (wna) {
                        // Paspor disamarkan di hasil; dicocokkan nama persis dan beridentifier paspor.
                        const hasil = await aktif.klien.cariPasienDemografi({ nama: pasien.nama, tanggalLahir: resourceBaru.birthDate, gender: resourceBaru.gender });
                        return hasil.filter((r) => samaNama(r.nama, pasien.nama) && r.sistem.includes('https://fhir.kemkes.go.id/id/paspor'));
                    }
                    return (await aktif.klien.cariBayiNikIbu(pasien.nik_ibu))
                        .filter((b) => b.tanggal_lahir === resourceBaru.birthDate && samaNama(b.nama, pasien.nama));
                };
                let calon = await cocok();
                let didaftarkan = false;
                if (!calon.length) {
                    const h = await aktif.klien.daftarPasien(resourceBaru);
                    calon = h.id ? [{ id: h.id }] : await cocok();
                    didaftarkan = Boolean(h.id);
                }
                if (calon.length !== 1)
                    return { status: 'tidak_ditemukan', pesan: calon.length ? S.ihs.baruGanda : S.ihs.baruDuplikat };
                const jenis = bayi ? 'Bayi (NIK ibu)' : 'Pasien WNA (paspor)';
                if (calon[0].id !== pasien.ihs_number) {
                    await repo.isiIhs(pasienId, calon[0].id);
                    await catat(didaftarkan ? `${jenis} didaftarkan ke SATUSEHAT (${aktif.environment})` : `IHS Number ${jenis.toLowerCase()} diisi dari SATUSEHAT (${aktif.environment})`);
                }
                return { status: 'terhubung', ihs_number: calon[0].id, pesan: didaftarkan ? S.ihs.baruTerdaftar : S.ihs.terhubung };
            }
            const hasil = await aktif.klien.cariPasienNik(pasien.nik);
            if (!hasil.ditemukan) {
                if (pasien.ihs_number) {
                    await repo.isiIhs(pasienId, null);
                    await catat('IHS Number dihapus: NIK tidak ditemukan di SATUSEHAT');
                }
                return { status: 'tidak_ditemukan', pesan: hasil.ganda ? S.ihs.ganda : S.ihs.tidakDitemukan };
            }
            if (hasil.id !== pasien.ihs_number) {
                await repo.isiIhs(pasienId, hasil.id);
                await catat(`IHS Number diisi dari SATUSEHAT (${aktif.environment})`);
            }
            return { status: 'terhubung', ihs_number: hasil.id, pesan: S.ihs.terhubung };
        }
        catch (galat) {
            // Hanya pesan dari klien integrasi yang ditampilkan; galat lain (SQL, audit) tidak dibocorkan.
            const pesan = galat?.name === 'GalatIntegrasi' ? galat.message : 'kesalahan tak terduga';
            return { status: 'gagal', pesan: S.ihs.gagal(pesan) };
        }
    };
}
