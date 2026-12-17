import { Router } from 'express';
import { analisisMigrasiMasukan, imporMigrasiMasukan, MIGRASI_KHANZA as T } from '@klira/shared';
import { wajibMasuk } from '../../../middleware/auth.js';
import { alamatDari } from '../../../middleware/audit.js';
import { buatWajibIzin } from '../../../middleware/izin.js';
import { galatValidasi, kirimHasil } from '../../../umum/hasil.js';
import { bungkus, pengguna } from '../../../umum/rute.js';
import { BATAS_UNGGAH_DUMP } from '../domain/layanan.js';

/** Rute migrasi SIMRS Khanza (Pengaturan klinik). Berkas berisi data pasien se-klinik, jadi seluruhnya butuh `akses` perbaikan. */
export function buatRuteMigrasiKhanza(layananAkses, layananIzin, layanan) {
    const rute = Router();
    const izin = [wajibMasuk(layananAkses), buatWajibIzin(layananIzin).wajibIzin('akses', 'perbaikan')];
    rute.get('/migrasi-khanza', ...izin, bungkus(async (_req, res) => {
        res.json({ data: await layanan.keadaan() });
    }));
    // Unggah dikirim mentah (bukan JSON) agar dump besar tidak dimuat ke memori.
    rute.post('/migrasi-khanza/unggah', ...izin, bungkus(async (req, res) => {
        if (Number(req.headers['content-length']) > BATAS_UNGGAH_DUMP)
            return void res.status(413).json({ galat: { kode: 'terlalu_besar', pesan: T.galat.terlaluBesar } });
        kirimHasil(res, await layanan.unggah(pengguna(res), req.query.nama ?? '', req, alamatDari(req)), 201);
    }));
    rute.delete('/migrasi-khanza/berkas/:nama', ...izin, bungkus(async (req, res) => {
        kirimHasil(res, await layanan.hapus(pengguna(res), String(req.params.nama), alamatDari(req)));
    }));
    for (const [jalur, skema, aksi] of [['analisis', analisisMigrasiMasukan, 'analisis'], ['impor', imporMigrasiMasukan, 'impor']])
        rute.post(`/migrasi-khanza/${jalur}`, ...izin, bungkus(async (req, res) => {
            const m = skema.safeParse(req.body ?? {});
            if (!m.success)
                return galatValidasi(res, m.error);
            kirimHasil(res, await layanan[aksi](pengguna(res), aksi === 'analisis' ? m.data.berkas : m.data, alamatDari(req)), 202);
        }));
    return rute;
}
