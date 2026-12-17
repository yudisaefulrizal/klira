import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
const { bacaDump, uraiTupel, DumpTidakSahError } = await import('./baca-dump.js');
const p = await import('./pemetaan.js');
const { imporDump, laporanKosong, susunKunjungan } = await import('./impor.js');

const tabel = (nama, kolom) => `CREATE TABLE \`${nama}\` (\n${kolom.map((k) => `  \`${k}\` text,\n`).join('')}  PRIMARY KEY (\`${kolom[0]}\`)\n) ENGINE=InnoDB;\n`;

describe('pembaca dump', () => {
    let dir;
    beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'dump-')); });
    afterAll(() => rm(dir, { recursive: true, force: true }));

    it('mengurai teks berkutip, escape, NULL, dan angka', () => {
        expect(uraiTupel("('a\\'b','x, (y)','it''s',NULL,-1.5,'baris\\r\\nbaru',''),('2',NULL,'',0,1,'a\\\\','z');"))
            .toEqual([["a'b", 'x, (y)', "it's", null, '-1.5', 'baris\r\nbaru', ''], ['2', null, '', '0', '1', 'a\\', 'z']]);
    });

    it('membaca gaya mysqldump dan Navicat, termasuk berkas gzip, hanya untuk tabel yang diminta', async () => {
        const isi = `USE \`k\`;\n${tabel('pasien', ['id', 'nama'])}INSERT INTO \`pasien\` VALUES\n('1','A'),\n('2','B');\nINSERT INTO \`pasien\` VALUES ('3', 'C');\n${tabel('reg_periksa', ['no'])}INSERT INTO \`reg_periksa\` VALUES\n('9');\n`;
        await writeFile(join(dir, 'a.sql.gz'), gzipSync(isi));
        const hasil = [];
        await expect(bacaDump(join(dir, 'a.sql.gz'), { pasien: (r) => hasil.push(r) })).resolves.toEqual({ database: 'k' });
        expect(hasil).toEqual([{ id: '1', nama: 'A' }, { id: '2', nama: 'B' }, { id: '3', nama: 'C' }]);
    });

    it('menolak berkas bukan Khanza, gabungan beberapa database, dan gzip rusak', async () => {
        const dua = ['a', 'b'].map((d) => `USE \`${d}\`;\n${tabel('pasien', ['id'])}${tabel('reg_periksa', ['id'])}`).join('');
        for (const [nama, isi] of [['x.sql', 'SELECT 1;\n'], ['dua.sql', dua], ['rusak.sql.gz', 'bukan gzip']]) {
            await writeFile(join(dir, nama), isi);
            await expect(bacaDump(join(dir, nama), {})).rejects.toThrow(DumpTidakSahError);
        }
    });
});

describe('pemetaan', () => {
    const dasar = { no_rkm_medis: '000007', nm_pasien: 'Siti', tgl_lahir: '1990-02-01', jk: 'P', no_ktp: '3201234567890001', agama: 'ISLAM', stts_nikah: 'MENIKAH', no_tlp: '0812-3456-7890', alamat: 'Jl. Mawar', nm_ibu: '-', keluarga: 'AYAH', namakeluarga: 'Budi', no_peserta: '0001234567890', tgl_daftar: '2024-01-02' };

    it('memetakan pasien dan tidak mengarang nilai', () => {
        expect(p.petakanPasien(dasar, { penjamin: 'jkn', wilayah: ['Sukamaju', '-'] })).toMatchObject({
            nomor_rm: '000007', nik: '3201234567890001', jenis_kelamin: 'perempuan', agama: 'Islam', status_kawin: 'Kawin', nomor_hp: '6281234567890',
            alamat: 'Jl. Mawar, Sukamaju', ibu_kandung: null, jkn_nomor_kartu: '0001234567890', asuransi_nama: null, wali: { hubungan: 'AYAH', nama: 'Budi' },
        });
        expect(p.petakanPasien({ ...dasar, no_ktp: '-', keluarga: 'Diri Sendiri', no_tlp: '123' }, { penjamin: 'umum' })).toMatchObject({ nik: null, wali: null, nomor_hp: null });
        expect(p.petakanPasien({ ...dasar, tgl_lahir: '0000-00-00' }, { penjamin: 'umum' })).toBeNull();
    });

    it('menggabungkan beberapa pemeriksaan: nilai terisi terbaru menang, nilai tidak wajar dibuang', () => {
        const baris = (jam, isi) => ({ tgl_perawatan: '2026-01-01', jam_rawat: jam, suhu_tubuh: '', tensi: '', nadi: '', respirasi: '', tinggi: '', berat: '', spo2: '', gcs: '', lingkar_perut: '', kesadaran: 'Compos Mentis', keluhan: '', pemeriksaan: '', penilaian: '', rtl: '', instruksi: '', evaluasi: '', alergi: '', ...isi });
        let r = p.gabungPemeriksaan(undefined, baris('10:00:00', { keluhan: 'demam', nadi: '9999', alergi: 'Tidak ada' }));
        r = p.gabungPemeriksaan(r, baris('09:00:00', { keluhan: 'lama', suhu_tubuh: '37,5', tensi: '120/80' }));
        const bagian = Object.fromEntries(p.bagianDariPemeriksaan(r));
        expect(bagian.subjek).toEqual({ isi: 'demam' });
        expect(bagian.tanda_vital).toMatchObject({ suhu: 37.5, sistolik: 120, diastolik: 80, nadi: null, kesadaran: 'compos_mentis' });
        expect(bagian.keperawatan).toBeUndefined();
        expect(p.bagianDariPemeriksaan(p.gabungPemeriksaan(undefined, baris('10:00:00', {})))).toEqual([]);
    });

    it('menyusun diagnosis, obat, dan saran pemetaan', () => {
        expect(p.petakanDiagnosis([{ kode: 'B', prioritas: 2 }, { kode: 'A', prioritas: 1 }, { kode: 'B', prioritas: 3 }], new Map([['A', 'Alfa']])))
            .toEqual([{ kode: 'A', nama: 'Alfa', peran: 'utama', snomed: null }, { kode: 'B', nama: 'B', peran: 'penyerta', snomed: null }]);
        expect(p.teksObat([{ kode: '1', nama: 'PCT', jumlah: 10, aturan: '3x1' }, { kode: '1', nama: 'PCT', jumlah: 5, aturan: '3x1' }])).toBe('PCT x 15 (3x1)');
        expect(p.sarankanPenjamin({ kode: 'BPJ', nama: 'BPJS - Kesehatan' })).toBe('jkn');
        expect(p.sarankanDokter({ nama: 'dr. Linda  Listiani' }, [{ id: 4, nama: 'Linda Listiani, dr.' }])).toBe(4);
        expect(p.sarankanPoli({ kode: 'IGDK', nama: 'Unit IGD' }, [{ id: 2, kategori_poli: 'ugd' }])).toBe(2);
    });

    it('menyusun kunjungan dalam waktu UTC dan menunda pendaftaran yang belum dilayani', () => {
        const kosong = () => new Map();
        const d = { periksa: kosong(), diagnosis: kosong(), prosedur: kosong(), obat: kosong(), namaPenyakit: kosong(), namaIcd9: kosong(), namaBarang: kosong(), aturanRawat: kosong(), encounter: kosong() };
        const r = { no_rawat: '2026/11/28/000001', tgl_registrasi: '2026-11-28', jam_reg: '06:30:00', status_lanjut: 'Ralan', stts: 'Sudah', kd_poli: 'LAB', kd_pj: 'BPJ', kd_dokter: 'D1' };
        const peta = { poli: { LAB: { lokasi_id: null, lab: true } }, penjamin: { BPJ: 'jkn' }, dokter: {} };
        const k = susunKunjungan(r, d, peta, 5);
        expect(k).toMatchObject({ idLayanan: 'KZ-2026/11/28/000001', jenis: 'LAB', caraPembayaran: 'jkn', pasienId: 5, dokterId: null });
        expect(k.mulai.toISOString()).toBe('2026-11-27T23:30:00.000Z');
        expect(susunKunjungan({ ...r, stts: 'Belum' }, d, peta, 5)).toBeNull();
    });

    it('memetakan tindakan rawat, CPPT ranap, hasil lab, dan pemulangan kamar inap', () => {
        expect(p.petakanDisposisiPulang('Sembuh')).toBe('home');
        expect(p.petakanDisposisiPulang('Pulang Paksa')).toBe('aadvice');
        expect(p.petakanDisposisiPulang('Meninggal < 48 Jam')).toBe('exp-lt48h');
        expect(p.petakanInterpretasiLab('Tinggi (H)')).toBe('tinggi');
        expect(p.petakanInterpretasiLab('L')).toBe('rendah');
        expect(p.petakanInterpretasiLab('Kritis')).toBe('kritis');

        const cppt = p.petakanCpptRanap({ tgl_perawatan: '2026-11-28', jam_rawat: '08:00:00', keluhan: 'Nyeri berkurang', pemeriksaan: 'TD 120/80', tensi: '120/80', suhu_tubuh: '36.8', penilaian: 'Membaik', rtl: 'Lanjut terapi' });
        expect(cppt).toMatchObject({ subjek: 'Nyeri berkurang', objek: 'TD 120/80', tensi_sistol: 120, tensi_diastol: 80, suhu: 36.8 });

        const kosong = () => new Map();
        const d = {
            periksa: kosong(), diagnosis: kosong(), prosedur: kosong(), obat: kosong(),
            namaPenyakit: kosong(), namaIcd9: kosong(), namaBarang: kosong(), aturanRawat: kosong(), encounter: kosong(),
            tindakanRawat: new Map([['R1', [{ kode: 'T01', dokter: 'D1', tgl: '2026-11-28', jam: '09:00:00' }]]]),
            namaPerawatan: new Map([['T01', 'Nebulisasi']]),
            cppt: new Map([['R1', [cppt]]]),
            labDetail: new Map([['R1', [{ id_template: 'L1', kd_jenis_prw: 'LAB1', nilai: '13.5', nilai_rujukan: '12-16', keterangan: 'Normal', tgl_periksa: '2026-11-28', jam: '09:15:00' }]]]),
            templateLab: new Map([['L1', { nama: 'Hemoglobin', satuan: 'g/dL' }]]),
            namaLab: new Map([['LAB1', 'Darah Lengkap']]),
            kamarInap: new Map([['R1', { tgl_keluar: '2026-11-29', jam_keluar: '10:00:00', stts_pulang: 'Sembuh', diagnosa_akhir: 'Demam Dengue' }]]),
            resumeRanap: new Map([['R1', { diagnosa_utama: 'DHF', jalannya_penyakit: 'Demam turun hari ke-3', obat_pulang: 'Paracetamol' }]]),
        };
        const r = { no_rawat: 'R1', tgl_registrasi: '2026-11-28', jam_reg: '07:00:00', status_lanjut: 'Ranap', stts: 'Sudah', kd_poli: 'RI', kd_pj: 'BPJ', kd_dokter: 'D1' };
        const peta = { poli: {}, penjamin: { BPJ: 'jkn' }, dokter: { D1: 9 } };
        const k = susunKunjungan(r, d, peta, 5);
        expect(k.jenis).toBe('IMP');
        expect(Object.fromEntries(k.bagian).tindakan.item[0]).toMatchObject({ kode: 'T01', nama: 'Nebulisasi', performer_id: 9 });
        expect(k.cppt).toHaveLength(1);
        expect(k.lab[0]).toMatchObject({ nama: 'Hemoglobin', nilai: '13.5', satuan: 'g/dL', interpretasi: 'normal' });
        expect(k.pemulangan).toMatchObject({ disposisi: 'home', diagnosis_akhir: 'DHF', tindak_lanjut: 'Paracetamol' });
    });

    it('menggabungkan pasien duplikat dengan NIK atau JKN sama dan tanggal lahir sama', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'dup-'));
        try {
            const sql = [
                'USE `k`;',
                tabel('pasien', ['no_rkm_medis', 'nm_pasien', 'tgl_lahir', 'jk', 'no_ktp', 'no_peserta', 'kd_pj']),
                "INSERT INTO `pasien` VALUES ('001','Budi','1990-01-01','L','3201111111111111','0001111111111','BPJ'),",
                "('002','Budi S','1990-01-01','L','3201111111111111','','UMU'),",
                "('003','Budi','1990-01-01','L','','0001111111111','BPJ'),",
                "('004','Bayi Budi','2026-01-01','L','3201111111111111','','UMU');",
                tabel('reg_periksa', ['no_rawat', 'no_rkm_medis', 'tgl_registrasi', 'jam_reg', 'status_lanjut', 'stts', 'kd_poli', 'kd_pj', 'kd_dokter']),
                "INSERT INTO `reg_periksa` VALUES ('R1','002','2026-01-02','08:00:00','Ralan','Sudah','U','UMU','D1');",
            ].join('\n');
            const jalur = join(dir, 'dup.sql');
            await writeFile(jalur, sql);
            const tersimpanPasien = [], tertaut = [], tersimpanKunjungan = [];
            const repo = {
                akunImpor: async () => 99,
                peta: async () => new Map(),
                pasienAda: async () => [],
                tautkanPasien: async (x) => { tertaut.push(...x); },
                simpanPasien: async (daftar) => {
                    tersimpanPasien.push(...daftar);
                    return new Map(daftar.map((x, idx) => [x.kunci, idx + 10]));
                },
                simpanKunjungan: async (daftar) => { tersimpanKunjungan.push(...daftar); },
                sesuaikanUrutanRm: async () => {},
            };
            const laporan = await imporDump({ jalur, peta: { poli: {}, penjamin: { BPJ: 'jkn', UMU: 'umum' }, dokter: {} }, repo, laporan: laporanKosong(), maju: () => {} });
            expect(laporan.pasien).toMatchObject({ baru: 2, digabung: 2, nik_ganda_dikosongkan: 1 });
            expect(tersimpanPasien.map((x) => x.kunci)).toEqual(['001', '004']);
            expect(tersimpanPasien[1].data.nik).toBeNull();
            expect(tertaut).toEqual([{ kunci: '002', id: 10 }, { kunci: '003', id: 10 }]);
            expect(tersimpanKunjungan[0].pasienId).toBe(10);
        }
        finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
