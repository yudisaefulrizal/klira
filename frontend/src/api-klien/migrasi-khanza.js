import { GALAT } from '@klira/shared';
import { GalatApi, panggilApi } from './klien.js';
export const keadaanMigrasi = () => panggilApi('GET', '/migrasi-khanza');
export const analisisMigrasi = (berkas) => panggilApi('POST', '/migrasi-khanza/analisis', { berkas });
export const imporMigrasi = (berkas, peta) => panggilApi('POST', '/migrasi-khanza/impor', { berkas, peta });
export const hapusBerkasMigrasi = (nama) => panggilApi('DELETE', `/migrasi-khanza/berkas/${encodeURIComponent(nama)}`);
/** XMLHttpRequest dipakai karena fetch tidak melaporkan kemajuan unggah. */
export function unggahMigrasi(berkas, maju) {
    return new Promise((selesai, gagal) => {
        const x = new XMLHttpRequest();
        x.open('POST', `/api/migrasi-khanza/unggah?nama=${encodeURIComponent(berkas.name)}`);
        x.setRequestHeader('content-type', 'application/octet-stream');
        x.upload.onprogress = (e) => { if (e.lengthComputable)
            maju(e.loaded / e.total); };
        x.onerror = () => gagal(new GalatApi(0, GALAT.jaringan));
        x.onload = () => {
            let isi = null;
            try {
                isi = JSON.parse(x.responseText);
            }
            catch { /* balasan proxy bisa bukan JSON */ }
            if (x.status >= 200 && x.status < 300)
                selesai(isi.data);
            else
                gagal(new GalatApi(x.status, isi?.galat?.pesan ?? GALAT.umum));
        };
        x.send(berkas);
    });
}
