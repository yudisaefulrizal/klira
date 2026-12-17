// API menyajikan frontend ES Modules langsung dari source.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const akar = fileURLToPath(new URL('../', import.meta.url));
const proses = new Set();
let berhenti = false;

function hentikan(kode = 0) {
  if (berhenti) return;
  berhenti = true;
  process.exitCode = kode;
  for (const anak of proses) {
    if (process.platform === 'win32') anak.kill('SIGTERM');
    else {
      try { process.kill(-anak.pid, 'SIGTERM'); } catch (galat) {
        if (galat.code !== 'ESRCH') throw galat;
      }
    }
  }
}

function jalankan(argumen) {
  const anak = spawn(process.execPath, argumen, {
    cwd: akar, stdio: 'inherit', detached: process.platform !== 'win32',
  });
  proses.add(anak);
  anak.once('exit', () => proses.delete(anak));
  return anak;
}

process.on('SIGINT', () => hentikan());
process.on('SIGTERM', () => hentikan());

try {
  console.log('[dev] Menjalankan API, engine WhatsApp, dan frontend. Tekan Ctrl+C untuk berhenti.');
  // Pantau source backend; perubahan frontend tersedia saat halaman dimuat ulang.
  const perintah = [
    ['--watch-path=backend/api/src', '--watch-path=backend/aturan/src', '--watch-path=database/src', 'backend/api/src/main.js'],
    ['--watch-path=backend/whatsapp/src', '--watch-path=backend/aturan/src', '--watch-path=database/src', 'backend/whatsapp/src/entry-points/main.js'],
  ];
  for (const argumen of perintah) {
    const anak = jalankan(argumen);
    anak.once('error', (galat) => { console.error(galat); hentikan(1); });
    anak.once('exit', (kode) => { if (!berhenti) hentikan(kode || 1); });
  }
} catch (galat) {
  if (!berhenti) { console.error(galat.message); hentikan(1); }
}
