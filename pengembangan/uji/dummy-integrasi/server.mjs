// service-dummy: PCare tiruan.
// Pemakaian: node uji/dummy-integrasi/server.mjs   (atau npm run service-dummy)
//   PCare : http://localhost:8075/pcare-rest/...   (ubah dengan DUMMY_PORT_PCARE)
//           http://localhost:8075/antreanfktp/... (antrean online) dan http://localhost:8075/mobile-jkn/ (simulator Mobile JKN)
import { buatAplikasiPcare } from './p-care/pcare.js';

export const NAMA_LAYANAN = 'service-dummy';
export const PORT_PCARE = 8075;

export function buatLayananDummy(opsi = {}) {
  return { pcare: buatAplikasiPcare(opsi.pcare) };
}

const dengar = (app, port) => new Promise((selesai, gagal) => {
  const server = app.listen(port, () => selesai(server));
  server.once('error', gagal);
});

export async function jalankanLayananDummy({ portPcare = PORT_PCARE, opsi } = {}) {
  const { pcare } = buatLayananDummy(opsi);
  const server = await dengar(pcare, portPcare);
  return { pcare, tutup: () => new Promise((selesai) => server.close(selesai)) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const portPcare = Number(process.env.DUMMY_PORT_PCARE) || PORT_PCARE;
  try {
    const { pcare } = await jalankanLayananDummy({ portPcare });
    const p = pcare.konfig;
    console.log(`${NAMA_LAYANAN} siap`);
    console.log(`PCare     : http://localhost:${portPcare}  service_name=${p.serviceName} cons_id=${p.consId} secret_key=${p.secretKey} user_key=${p.userKey}`);
    console.log(`            username=${p.username} password=${p.password} app_code=${p.appCode}`);
    console.log(`Antrean   : http://localhost:${portPcare}/${p.antreanServiceName}  (header dan kredensial sama dengan PCare)`);
    console.log(`Mobile JKN: http://localhost:${portPcare}/mobile-jkn/  (simulator HP peserta; pendaftarannya ditarik klinik lewat PCare)`);
  } catch (galat) {
    console.error(`${NAMA_LAYANAN} gagal mulai: ${galat.message}`);
    process.exit(1);
  }
}
