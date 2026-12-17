// Coba satu endpoint SATUSEHAT sandbox dan cetak responsnya. Kebutuhan yang terbukti dicatat di dokumen/integrasi/registrasi-satusehat/satusehat-daftar-kebutuhan.md.
// Pemakaian: node skrip/dengan-env.mjs node skrip/satusehat-coba.mjs <nama> <METODE> <jalur> [berkas-badan.json] [--kfa]
//   contoh: ... satusehat-coba.mjs patient-cari-nik GET "/Patient?identifier=https://fhir.kemkes.go.id/id/nik|9271060312000001"
// Token, client id, dan secret tidak pernah dicetak.
import { readFileSync } from 'node:fs';
import { buatKlienSatusehat } from '../../backend/integrasi/src/index.js';

const SANDBOX = 'https://api-satusehat-stg.dto.kemkes.go.id';
const argumen = process.argv.slice(2).filter((a) => a !== '--kfa');
const dasar = process.argv.includes('--kfa') ? 'kfa' : 'fhir';
const [nama, metode, jalur, berkasBadan] = argumen;
if (!nama || !metode || !jalur) {
    console.error('Pemakaian: satusehat-coba.mjs <nama> <METODE> <jalur> [berkas-badan.json] [--kfa]');
    process.exit(1);
}
const e = process.env;
const baseUrl = (e.SATUSEHAT_BASE_URL || SANDBOX).trim().replace(/\/+$/, '');
if (baseUrl !== SANDBOX) {
    console.error(`Hanya untuk sandbox (${SANDBOX}). SATUSEHAT_BASE_URL sekarang: ${baseUrl}`);
    process.exit(1);
}
const badan = berkasBadan ? JSON.parse(readFileSync(berkasBadan, 'utf8')) : undefined;
const klien = buatKlienSatusehat({
    baseUrl, clientId: e.SATUSEHAT_CLIENT_ID, clientSecret: e.SATUSEHAT_CLIENT_SECRET, organizationId: e.SATUSEHAT_ORGANIZATION_ID, batasWaktuMs: 90000,
});
const mulai = Date.now();
// Jalur "/" berarti akar FHIR (untuk Bundle transaksi).
const hasil = await klien.kirimMentah({ metode: metode.toUpperCase(), dasar, jalur: jalur === '/' ? '' : jalur, badan });
const durasi = Date.now() - mulai;

console.log(`${hasil.status} ${metode.toUpperCase()} ${jalur} (${durasi} ms)`);
console.log(JSON.stringify(hasil.badan, null, 2));
