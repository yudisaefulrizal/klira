import { z } from 'zod';
import { idPositif } from './umum.js';

const berkas = z.object({ sumber: z.enum(['unggahan', 'server']), nama: z.string().min(1).max(160) });
export const analisisMigrasiMasukan = z.object({ berkas });
/** Peta dari kode Khanza ke data Klira. Dokter tanpa pasangan bernilai null (kunjungannya tanpa DPJP). */
export const imporMigrasiMasukan = z.object({
    berkas,
    peta: z.object({
        poli: z.record(z.string().max(20), z.object({ lokasi_id: idPositif.nullable(), lab: z.boolean().default(false) })),
        penjamin: z.record(z.string().max(20), z.enum(['umum', 'jkn', 'asuransi'])),
        dokter: z.record(z.string().max(30), idPositif.nullable()),
    }),
});
