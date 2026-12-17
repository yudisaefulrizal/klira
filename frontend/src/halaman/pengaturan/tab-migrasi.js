import { formatUkuranByte } from '@klira/shared';
import { pesanGalat } from '../../api-klien/klien.js';
import { analisisMigrasi, hapusBerkasMigrasi, imporMigrasi, keadaanMigrasi, unggahMigrasi } from '../../api-klien/migrasi-khanza.js';
import { bukaKonfirmasi } from '../../komponen/modal-1/modal-1.js';
import { bidang, kartu, tombol, peringatan, baris, sel, tabel } from '../../komponen/ui/primitif.js';
import { token } from '../../gaya/token.js';
import { formatWaktu } from '../../util/tab/penyaring-tab.js';
import { barisFleks, kolomFleks } from '../../gaya/tata-letak.js';

const angka = (n) => Number(n).toLocaleString('id-ID');
const FASE = { membaca: 'Membaca berkas', pasien: 'Menyimpan pasien', kunjungan: 'Menyimpan kunjungan dan rekam medis' };
const SUMBER = { unggahan: 'Unggahan', server: 'Folder server' };
const OPSI_PENJAMIN = [{ nilai: 'umum', label: 'Umum' }, { nilai: 'jkn', label: 'BPJS (JKN)' }, { nilai: 'asuransi', label: 'Asuransi' }];

function elemen(tag, teks, gaya) {
  const el = document.createElement(tag); if (teks !== undefined) el.textContent = teks; if (gaya) Object.assign(el.style, gaya); return el;
}
const judul = (teks) => elemen('div', teks, { fontSize: token.huruf.ukuran.besar, fontWeight: token.huruf.berat.tebal });
/** Kartu bersusun memakai display flex, yang mengalahkan atribut hidden. */
const tampilkan = (k, ya) => { k.style.display = ya ? 'flex' : 'none'; return ya; };
const redup = (teks) => elemen('div', teks, { color: token.warna.teksRedup });
function tabelIsi(label, kolom, isi) {
  const t = tabel(kolom.map((k) => ({ judul: k })), label); t.tbody.append(...isi.map((r) => baris(...r.map((x) => sel(x))))); return t.el;
}

/** Tab Migrasi data: pilih dump SIMRS Khanza, analisis, petakan poli, penjamin, dan dokter, lalu impor. */
export function pasangTabMigrasi(wadah) {
  let aktif = true, jadwal, konfirmasi, keadaan = null, analisis = null, kunciAnalisis = '', peta = null, mengunggah = false;
  const el = elemen('section'); el.id = 'panel-migrasi'; el.setAttribute('role', 'tabpanel'); el.setAttribute('aria-labelledby', 'tab-migrasi'); kolomFleks(el, 'md');
  const pesan = elemen('div', undefined, { display: 'contents' }), kartuBerkas = kartu({ susun: 'md' }), daftar = elemen('div'), kartuProses = kartu({ susun: 'sm' }), areaPeta = elemen('div', undefined, { display: 'contents' }), kartuRiwayat = kartu({ susun: 'sm' });
  const galat = (teks) => pesan.replaceChildren(...(teks ? [peringatan(teks)] : []));
  const sibuk = () => mengunggah || keadaan?.pekerjaan?.status === 'berjalan';
  const input = elemen('input'); input.type = 'file'; input.accept = '.sql,.gz'; input.hidden = true;
  const unggah = tombol('Unggah berkas', () => input.click()), statusUnggah = elemen('span', '', { color: token.warna.teksRedup });
  const aksi = elemen('div'); barisFleks(aksi, 'sm', { rata: 'center', bungkus: true }); aksi.append(unggah, statusUnggah, input);
  kartuBerkas.append(judul('1. Berkas cadangan SIMRS Khanza'), redup('Berkas .sql atau .sql.gz berisi satu database Khanza. Dump yang besar lebih andal disalin ke folder data-migrasi-khanza di server, lalu muncul di daftar ini. Berkas berisi data pasien; hapus setelah migrasi selesai.'), aksi, daftar);
  el.append(pesan, kartuBerkas, kartuProses, areaPeta, kartuRiwayat); wadah.replaceChildren(el);

  input.addEventListener('change', async () => {
    const berkas = input.files?.[0]; input.value = ''; if (!berkas) return;
    mengunggah = true; unggah.disabled = true; galat(null);
    try { await unggahMigrasi(berkas, (p) => { statusUnggah.textContent = `Mengunggah ${Math.floor(p * 100)}%`; }); }
    catch (e) { if (aktif) galat(pesanGalat(e, 'Unggah gagal.')); }
    mengunggah = false; if (aktif) { statusUnggah.textContent = ''; await muat(); }
  });

  async function kirim(f) { galat(null); try { await f(); } catch (e) { if (aktif) galat(pesanGalat(e, 'Permintaan gagal.')); } if (aktif) await muat(); }
  function tanya(opsi, ya) {
    konfirmasi?.tutup(); const tutup = () => { konfirmasi?.tutup(); konfirmasi = undefined; };
    konfirmasi = bukaKonfirmasi({ ...opsi, memproses: false, onTidak: tutup, onYa: () => { tutup(); void kirim(ya); } });
  }

  function tampilBerkas() {
    unggah.disabled = sibuk();
    if (!keadaan.berkas.length) return void daftar.replaceChildren(redup('Belum ada berkas.'));
    daftar.replaceChildren(tabelIsi('Berkas migrasi', ['Berkas', 'Sumber', 'Ukuran', 'Diubah', 'Aksi'], keadaan.berkas.map((b) => {
      const tombolBaris = elemen('div'); barisFleks(tombolBaris, 'sm', { bungkus: true });
      const periksa = tombol('Analisis', () => void kirim(() => analisisMigrasi({ sumber: b.sumber, nama: b.nama })), 'sekunder'); periksa.disabled = sibuk(); tombolBaris.append(periksa);
      if (b.sumber === 'unggahan') { const hapus = tombol('Hapus', () => tanya({ judul: 'Hapus berkas', pesan: `Hapus ${b.nama} dari server? Data yang sudah diimpor tidak ikut terhapus.`, labelYa: 'Hapus' }, () => hapusBerkasMigrasi(b.nama)), 'teks'); hapus.disabled = sibuk(); tombolBaris.append(hapus); }
      return [elemen('span', b.nama, { overflowWrap: 'anywhere' }), SUMBER[b.sumber], formatUkuranByte(b.ukuran_byte), formatWaktu(b.diubah), tombolBaris];
    })));
  }

  function tampilProses() {
    const p = keadaan.pekerjaan; if (!tampilkan(kartuProses, !!p && !(p.status === 'selesai' && p.jenis === 'analisis'))) return;
    const nama = p.jenis === 'impor' ? 'Impor' : 'Analisis';
    const isi = [judul(`${nama} ${p.berkas.nama}`)];
    if (p.status === 'berjalan') {
      const batang = elemen('progress', undefined, { width: '100%' }); batang.setAttribute('aria-label', FASE[p.fase]);
      if (p.total) { batang.max = p.total; batang.value = Math.min(p.selesai, p.total); }
      const rinci = p.fase === 'membaca' ? (p.total ? ` ${Math.min(99, Math.floor(p.selesai / p.total * 100))}%` : '') : ` ${angka(p.selesai)} dari ${angka(p.total)}`;
      isi.push(redup(`${FASE[p.fase]}${rinci}. Proses berjalan di server; halaman ini boleh ditinggalkan.`), batang);
    } else if (p.status === 'gagal') isi.push(peringatan(p.galat));
    else isi.push(peringatan('Impor selesai.', 'hijau'), laporan(p.hasil));
    kartuProses.replaceChildren(...isi);
  }

  function laporan(l) {
    const r = [['Pasien baru', l.pasien.baru], ['Pasien ditautkan ke data Klira (NIK sama)', l.pasien.ditautkan], ['Pasien sudah pernah diimpor', l.pasien.sudah_ada], ['Pasien dilewati (nama, tanggal lahir, atau jenis kelamin tidak sah)', l.pasien.dilewati], ['NIK ganda dikosongkan', l.pasien.nik_ganda_dikosongkan], ['Nomor RM diberi awalan KZ- karena sudah dipakai', l.pasien.nomor_rm_diganti], ['Kunjungan baru', l.kunjungan.baru], ['Kunjungan sudah pernah diimpor', l.kunjungan.sudah_ada], ['Kunjungan dilewati (batal, tanpa pasien, atau belum dilayani)', l.kunjungan.dilewati], ['Bagian rekam medis tersimpan', l.catatan_klinis], ['Daftar obat lebih panjang dari batas isian (disimpan utuh)', l.obat_teks_panjang]];
    return tabelIsi('Hasil impor', ['Hasil', 'Jumlah'], r.map(([k, v]) => [k, angka(v)]));
  }

  function pilih(id, label, opsi, nilai, ubah) {
    const f = bidang({ id, label, opsi, nilai: String(nilai ?? ''), ubah }); f.kontrol.setAttribute('aria-label', label); f.el.querySelector('label').hidden = true; return f.el;
  }
  const nol = (teks, daftarNilai) => [{ nilai: '', label: teks }, ...daftarNilai.map((x) => ({ nilai: String(x.id), label: x.nama }))];

  function tampilPeta() {
    const p = keadaan.pekerjaan;
    if (!(p?.jenis === 'analisis' && p.status === 'selesai')) { areaPeta.replaceChildren(); kunciAnalisis = ''; return; }
    if (kunciAnalisis === p.mulai) return;
    kunciAnalisis = p.mulai; analisis = p.hasil; const a = analisis, berkas = p.berkas;
    peta = {
      poli: Object.fromEntries(a.poli.map((x) => [x.kode, { lokasi_id: x.saran, lab: x.lab }])),
      penjamin: Object.fromEntries(a.penjamin.map((x) => [x.kode, x.saran])),
      dokter: Object.fromEntries(a.dokter.map((x) => [x.kode, x.saran])),
    };
    const ringkas = kartu({ susun: 'sm' });
    ringkas.append(judul('2. Isi berkas'), redup(`Database ${a.database ?? '-'} · kunjungan ${a.dari ?? '-'} sampai ${a.sampai ?? '-'}`), tabelIsi('Data yang diimpor', ['Data yang diimpor', 'Jumlah baris', 'Tujuan di Klira'], [
      ['Pasien', angka(a.jumlah.pasien), 'Data pasien dan wali; nomor RM tetap'],
      ['Kunjungan', angka(a.jumlah.kunjungan), `Riwayat kunjungan berstatus selesai (${angka(a.jumlah.batal)} batal dilewati)`],
      ['Pemeriksaan rawat jalan', angka(a.jumlah.pemeriksaan_ralan), 'Tanda vital, SOAP, instruksi, evaluasi, alergi'],
      ['Diagnosis', angka(a.jumlah.diagnosa_pasien), 'Diagnosis ICD-10'],
      ['Prosedur', angka(a.jumlah.prosedur_pasien), 'Tindakan ICD-9-CM'],
      ['Pemberian obat', angka(a.jumlah.detail_pemberian_obat), 'Teks "Obat yang diberikan di poli" (bukan resep farmasi)'],
    ]));
    ringkas.append(peringatan(`Pasien tanpa NIK sah: ${angka(a.mutu.pasien_tanpa_nik)} (diimpor sebagai identitas sementara). NIK ganda: ${angka(a.mutu.nik_ganda)} (NIK hanya dipakai data pertama). Data pasien tidak lengkap: ${angka(a.mutu.pasien_tidak_lengkap)} (dilewati).`, 'kuning'));
    if (a.tidak_diimpor.length) ringkas.append(peringatan(`Tidak ikut diimpor: ${a.tidak_diimpor.map((x) => `${x.label} (${angka(x.jumlah)} baris)`).join(', ')}. Simpan dump asli sebagai arsip.`, 'kuning'));

    const petakan = kartu({ susun: 'md' }); petakan.append(judul('3. Pemetaan'), redup('Saran sudah terisi. Periksa sebelum mengimpor; data yang sudah diimpor tidak diubah oleh impor berikutnya.'));
    petakan.append(tabelIsi('Pemetaan poli', ['Poli Khanza', 'Kunjungan', 'Poli di Klira'], a.poli.map((x, i) => [x.nama, angka(x.jumlah), pilih(`peta-poli-${i}`, `Poli Klira untuk ${x.nama}`, [{ nilai: '', label: 'Tanpa poli' }, { nilai: 'lab', label: 'Kunjungan laboratorium' }, ...a.pilihan.poli.map((l) => ({ nilai: String(l.id), label: l.nama }))], x.lab ? 'lab' : x.saran, (v) => { peta.poli[x.kode] = v === 'lab' ? { lokasi_id: null, lab: true } : { lokasi_id: Number(v) || null, lab: false }; })])));
    petakan.append(tabelIsi('Pemetaan penjamin', ['Penjamin Khanza', 'Kunjungan', 'Cara bayar di Klira'], a.penjamin.map((x, i) => [x.nama, angka(x.jumlah), pilih(`peta-penjamin-${i}`, `Cara bayar untuk ${x.nama}`, OPSI_PENJAMIN, x.saran, (v) => { peta.penjamin[x.kode] = v; })])));
    petakan.append(redup('Kunjungan dokter tanpa pasangan diimpor tanpa DPJP. Bila ingin nama dokter ikut, buat akunnya lebih dulu lalu analisis ulang.'), tabelIsi('Pemetaan dokter', ['Dokter Khanza', 'Kunjungan', 'Pengguna di Klira'], a.dokter.map((x, i) => [x.nama, angka(x.jumlah), pilih(`peta-dokter-${i}`, `Pengguna Klira untuk ${x.nama}`, nol('Tanpa DPJP', a.pilihan.pengguna), x.saran, (v) => { peta.dokter[x.kode] = Number(v) || null; })])));
    const mulai = tombol('4. Mulai impor', () => tanya({ judul: 'Mulai impor', pesan: 'Data akan ditambahkan ke database Klira dan tidak dapat dibatalkan dari sini. Pastikan cadangan sudah diunduh di tab Backup.', labelYa: 'Mulai impor' }, () => imporMigrasi(berkas, peta)));
    mulai.style.alignSelf = 'flex-start'; petakan.append(mulai);
    areaPeta.replaceChildren(ringkas, petakan);
  }

  function tampilRiwayat() {
    if (!tampilkan(kartuRiwayat, keadaan.riwayat.length > 0)) return;
    kartuRiwayat.replaceChildren(judul('Riwayat impor'), tabelIsi('Riwayat impor', ['Waktu', 'Berkas', 'Status', 'Pasien baru', 'Kunjungan baru'], keadaan.riwayat.map((r) => [formatWaktu(r.mulai), r.berkas, r.status, angka(r.laporan?.pasien.baru ?? 0), angka(r.laporan?.kunjungan.baru ?? 0)])));
  }

  async function muat() {
    clearTimeout(jadwal);
    try {
      const h = await keadaanMigrasi(); if (!aktif) return;
      keadaan = h; tampilBerkas(); tampilProses(); tampilPeta(); tampilRiwayat();
    } catch (e) { if (aktif) galat(pesanGalat(e, 'Gagal memuat data migrasi.')); }
    clearTimeout(jadwal);
    if (aktif && keadaan?.pekerjaan?.status === 'berjalan') jadwal = setTimeout(() => void muat(), 2000);
  }
  tampilkan(kartuProses, false); tampilkan(kartuRiwayat, false); void muat();
  return { tutup() { aktif = false; clearTimeout(jadwal); konfirmasi?.tutup(); wadah.replaceChildren(); } };
}
