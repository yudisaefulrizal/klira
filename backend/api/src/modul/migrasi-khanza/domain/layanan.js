import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MIGRASI_KHANZA as T } from '@klira/shared';
import { gagal } from '../../../umum/hasil.js';
import { DumpTidakSahError } from './baca-dump.js';
import { analisisDump } from './analisis.js';
import { imporDump, laporanKosong } from './impor.js';
import { poliLab, sarankanDokter, sarankanPenjamin, sarankanPoli } from './pemetaan.js';

const AKAR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../../..');
export const BATAS_UNGGAH_DUMP = 4 * 1024 ** 3;
const NAMA_SAH = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.sql(\.gz)?$/;

/**
 * Berkas dump berasal dari unggahan lewat web atau folder di server (`KLIRA_FOLDER_MIGRASI`, untuk dump yang terlalu besar
 * diunggah). Analisis dan impor berjalan di latar belakang, satu pekerjaan dalam satu waktu.
 */
export function buatLayananMigrasiKhanza({ repo, audit, folderUnggah = join(AKAR, 'backend/api/data/migrasi'), folderServer = process.env.KLIRA_FOLDER_MIGRASI || join(AKAR, 'data-migrasi-khanza') }) {
    let pekerjaan = null;
    const folder = { unggahan: folderUnggah, server: folderServer };
    const catat = (p, aksi, keterangan, alamat) => audit.catat({ pengguna_id: p.id, aksi, entitas: 'migrasi', entitas_id: null, keterangan, alamat });
    async function daftarBerkas() {
        const hasil = [];
        for (const [sumber, dir] of Object.entries(folder)) {
            for (const nama of await readdir(dir).catch(() => [])) {
                const s = NAMA_SAH.test(nama) ? await stat(join(dir, nama)) : null;
                if (s?.isFile())
                    hasil.push({ sumber, nama, ukuran_byte: s.size, diubah: s.mtime.toISOString() });
            }
        }
        return hasil.sort((a, b) => b.diubah.localeCompare(a.diubah));
    }
    async function jalurBerkas({ sumber, nama }) {
        const ada = (await daftarBerkas()).find((b) => b.sumber === sumber && b.nama === nama);
        return ada ? { ...ada, jalur: join(folder[sumber], ada.nama) } : null;
    }
    const sibuk = () => pekerjaan?.status === 'berjalan';
    /** Tandai berjalan secara sinkron (mencegah dua pekerjaan serempak), lalu jalankan tanpa ditunggu pemanggil. */
    function jalankan(jenis, berkas, kerja) {
        const saya = pekerjaan = { jenis, berkas, status: 'berjalan', fase: 'membaca', selesai: 0, total: 0, galat: null, hasil: null, mulai: new Date().toISOString() };
        saya.janji = (async () => {
            try {
                saya.hasil = await kerja(saya, (fase, selesai, total) => Object.assign(saya, { fase, selesai, total: total || (fase === 'membaca' ? saya.ukuran : 0) }));
                saya.status = 'selesai';
            }
            catch (e) {
                if (!(e instanceof DumpTidakSahError))
                    console.error('Migrasi Khanza gagal', e);
                saya.status = 'gagal';
                saya.galat = e instanceof DumpTidakSahError ? e.message : T.galat.gagal;
            }
        })();
        return saya;
    }
    const publik = (p) => {
        if (!p)
            return null;
        const { janji, ...sisa } = p;
        return sisa;
    };
    return {
        async keadaan() {
            const riwayat = await repo.riwayat();
            // Riwayat "berjalan" tanpa pekerjaan hidup berarti server berhenti di tengah impor.
            return {
                berkas: await daftarBerkas(), pekerjaan: publik(pekerjaan),
                riwayat: riwayat.map((r, i) => (r.status === 'berjalan' && !(i === 0 && sibuk()) ? { ...r, status: 'terputus' } : r)),
            };
        },
        async unggah(p, nama, aliran, alamat) {
            const bersih = basename(String(nama)).replace(/[^A-Za-z0-9._-]/g, '_');
            if (!NAMA_SAH.test(bersih))
                return gagal('tidak_valid', T.galat.namaBerkas);
            await mkdir(folderUnggah, { recursive: true, mode: 0o700 });
            const tujuan = join(folderUnggah, bersih), sementara = `${tujuan}.${Date.now()}.tmp`;
            let ukuran = 0;
            const batas = new Transform({ transform(c, _e, lanjut) { ukuran += c.length; lanjut(ukuran > BATAS_UNGGAH_DUMP ? new Error('terlalu besar') : null, c); } });
            await catat(p, 'input', `Unggah berkas migrasi ${bersih}`, alamat);
            try {
                await pipeline(aliran, batas, createWriteStream(sementara, { mode: 0o600 }));
                await rename(sementara, tujuan);
            }
            catch (e) {
                await rm(sementara, { force: true });
                if (ukuran > BATAS_UNGGAH_DUMP)
                    return gagal('tidak_valid', T.galat.terlaluBesar);
                throw e;
            }
            return { ok: true, data: { sumber: 'unggahan', nama: bersih, ukuran_byte: ukuran } };
        },
        async hapus(p, nama, alamat) {
            const b = await jalurBerkas({ sumber: 'unggahan', nama });
            if (!b)
                return gagal('tidak_ditemukan', T.galat.berkasTidakAda);
            if (sibuk())
                return gagal('konflik', T.galat.sibuk);
            await catat(p, 'perbaikan', `Hapus berkas migrasi ${nama}`, alamat);
            await rm(b.jalur);
            return { ok: true, data: { ok: true } };
        },
        async analisis(p, berkas, alamat) {
            const b = await jalurBerkas(berkas);
            if (!b)
                return gagal('tidak_ditemukan', T.galat.berkasTidakAda);
            await catat(p, 'lihat', `Analisis berkas migrasi ${b.nama}`, alamat);
            if (sibuk())
                return gagal('konflik', T.galat.sibuk);
            jalankan('analisis', { sumber: b.sumber, nama: b.nama }, async (saya, maju) => {
                saya.ukuran = saya.total = b.ukuran_byte;
                // Berkas gzip tidak punya ukuran terurai, jadi persennya tidak dihitung.
                if (b.nama.endsWith('.gz'))
                    saya.ukuran = saya.total = 0;
                const a = await analisisDump(b.jalur, (byte) => maju('membaca', byte, saya.ukuran));
                const [lokasi, pengguna] = await Promise.all([repo.poli(), repo.pengguna()]);
                return {
                    ...a, pilihan: { poli: lokasi, pengguna },
                    poli: a.poli.map((x) => ({ ...x, lab: poliLab(x), saran: poliLab(x) ? null : sarankanPoli(x, lokasi) })),
                    penjamin: a.penjamin.map((x) => ({ ...x, saran: sarankanPenjamin(x) })),
                    dokter: a.dokter.map((x) => ({ ...x, saran: sarankanDokter(x, pengguna) })),
                };
            });
            return { ok: true, data: publik(pekerjaan) };
        },
        async impor(p, m, alamat) {
            const b = await jalurBerkas(m.berkas);
            if (!b)
                return gagal('tidak_ditemukan', T.galat.berkasTidakAda);
            const [lokasi, pengguna] = await Promise.all([repo.poli(), repo.pengguna()]);
            const idPoli = new Set(lokasi.map((l) => l.id)), idPengguna = new Set(pengguna.map((u) => u.id));
            if (Object.values(m.peta.poli).some((x) => x.lokasi_id && !idPoli.has(x.lokasi_id)) || Object.values(m.peta.dokter).some((x) => x && !idPengguna.has(x)))
                return gagal('tidak_valid', T.galat.petaTidakSah);
            await catat(p, 'input', `Impor data Khanza dari ${b.nama} dimulai`, alamat);
            if (sibuk())
                return gagal('konflik', T.galat.sibuk);
            jalankan('impor', { sumber: b.sumber, nama: b.nama }, async (saya, maju) => {
                saya.ukuran = b.nama.endsWith('.gz') ? 0 : b.ukuran_byte;
                const id = await repo.mulaiImpor(b.nama, p.id);
                const laporan = laporanKosong();
                try {
                    await imporDump({ jalur: b.jalur, peta: m.peta, repo, laporan, maju });
                }
                catch (e) {
                    await repo.selesaiImpor(id, 'gagal', laporan);
                    throw e;
                }
                await repo.selesaiImpor(id, 'selesai', laporan);
                await catat(p, 'input', `Impor data Khanza selesai: ${laporan.pasien.baru} pasien, ${laporan.kunjungan.baru} kunjungan`, alamat);
                return laporan;
            });
            return { ok: true, data: publik(pekerjaan) };
        },
        /** Untuk uji: tunggu pekerjaan latar selesai. */
        tunggu: () => pekerjaan?.janji,
    };
}
