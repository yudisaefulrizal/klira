import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { pipeline, PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';

/** Pembaca dump mysqldump/Navicat. Isi berkas hanya dibaca sebagai teks; tidak ada perintah SQL yang dijalankan. */
export class DumpTidakSahError extends Error {
}
const LEPAS = { 0: '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' };

/** Mengurai tupel "(...),(...)" mulai posisi `i`; setiap tupel menjadi larik berisi string atau null. */
export function uraiTupel(teks, i = 0) {
    const hasil = [];
    const n = teks.length;
    for (;;) {
        i = teks.indexOf('(', i);
        if (i < 0)
            return hasil;
        i++;
        const baris = [];
        for (;;) {
            while (teks[i] === ' ')
                i++;
            let nilai;
            if (teks[i] === "'") {
                let potongan = '';
                let awal = ++i;
                for (;;) {
                    if (i >= n)
                        throw new DumpTidakSahError('Teks dalam dump tidak ditutup.');
                    const c = teks[i];
                    if (c === '\\') {
                        potongan += teks.slice(awal, i) + (LEPAS[teks[i + 1]] ?? teks[i + 1]);
                        i += 2;
                        awal = i;
                    }
                    else if (c === "'") {
                        if (teks[i + 1] !== "'")
                            break;
                        potongan += teks.slice(awal, i + 1);
                        i += 2;
                        awal = i;
                    }
                    else
                        i++;
                }
                nilai = potongan + teks.slice(awal, i);
                i++;
            }
            else {
                const awal = i;
                while (i < n && teks[i] !== ',' && teks[i] !== ')')
                    i++;
                const mentah = teks.slice(awal, i).trim();
                nilai = mentah === 'NULL' ? null : mentah;
            }
            baris.push(nilai);
            while (teks[i] === ' ')
                i++;
            const pemisah = teks[i++];
            if (pemisah === ')')
                break;
            if (pemisah !== ',')
                throw new DumpTidakSahError('Susunan baris dalam dump tidak dikenali.');
        }
        hasil.push(baris);
    }
}

function bukaBaris(jalur) {
    const berkas = createReadStream(jalur);
    const aliran = jalur.endsWith('.gz') ? pipeline(berkas, createGunzip(), new PassThrough(), () => { }) : berkas;
    return { aliran, baris: createInterface({ input: aliran, crlfDelay: Infinity }) };
}

/**
 * Baca tabel yang diminta saja. `penerima[tabel](objekBaris)` dipanggil per baris dengan nama kolom dari CREATE TABLE.
 * `kemajuan(byteTerbaca)` opsional. Dump berisi lebih dari satu database yang memuat tabel pasien ditolak agar data tidak tercampur.
 */
export async function bacaDump(jalur, penerima, kemajuan) {
    const { aliran, baris } = bukaBaris(jalur);
    const kolom = new Map();
    let buat = null, tabel = null, database = null, dbPasien, byte = 0, hitung = 0, galatAliran = false;
    aliran.on('error', () => { galatAliran = true; });
    const proses = (teks, mulai) => {
        const nama = kolom.get(tabel);
        if (!nama)
            throw new DumpTidakSahError(`Struktur tabel ${tabel} tidak ada dalam dump.`);
        for (const nilai of uraiTupel(teks, mulai)) {
            if (nilai.length !== nama.length)
                throw new DumpTidakSahError(`Jumlah kolom tabel ${tabel} tidak cocok dengan strukturnya.`);
            const o = {};
            for (let k = 0; k < nama.length; k++)
                // Spasi di ujung diabaikan seperti pencocokan kunci MySQL ("9 " adalah dokter "9").
                o[nama[k]] = nilai[k]?.trimEnd() ?? null;
            penerima[tabel](o);
        }
    };
    try {
        for await (const l of baris) {
            byte += l.length + 1;
            if (kemajuan && ++hitung % 20000 === 0)
                kemajuan(byte);
            if (buat) {
                if (l.startsWith(')'))
                    buat = null;
                else {
                    const m = /^\s+`([^`]+)`/.exec(l);
                    if (m)
                        kolom.get(buat).push(m[1]);
                }
                continue;
            }
            if (l.startsWith('(')) {
                if (tabel && Object.hasOwn(penerima, tabel))
                    proses(l, 0);
                continue;
            }
            tabel = null;
            if (l.startsWith('INSERT INTO `')) {
                tabel = l.slice(13, l.indexOf('`', 13));
                const awal = l.indexOf('VALUES') + 6;
                if (Object.hasOwn(penerima, tabel) && l.length > awal)
                    proses(l, awal);
            }
            else if (l.startsWith('CREATE TABLE `')) {
                buat = l.slice(14, l.indexOf('`', 14));
                kolom.set(buat, []);
                if (buat === 'pasien') {
                    if (dbPasien !== undefined && dbPasien !== database)
                        throw new DumpTidakSahError('Dump berisi lebih dari satu database Khanza. Pisahkan dan unggah satu database saja.');
                    dbPasien = database;
                }
            }
            else if (l.startsWith('USE `'))
                database = l.slice(5, l.indexOf('`', 5));
        }
    }
    catch (e) {
        if (galatAliran || String(e?.code).startsWith('Z_'))
            throw new DumpTidakSahError('Berkas tidak dapat dibaca (rusak atau bukan gzip yang sah).');
        throw e;
    }
    finally {
        baris.close();
        aliran.destroy();
    }
    for (const wajib of ['pasien', 'reg_periksa'])
        if (!kolom.has(wajib))
            throw new DumpTidakSahError(`Bukan dump SIMRS Khanza: tabel ${wajib} tidak ditemukan.`);
    return { database };
}
