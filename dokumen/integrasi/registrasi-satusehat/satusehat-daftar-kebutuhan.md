# Daftar kebutuhan integrasi SATUSEHAT

Satu-satunya acuan kebutuhan integrasi SATUSEHAT di klira. Isinya diperoleh dengan **mencoba langsung ke sandbox**, lalu diterapkan ke klira.

- `[x]` = sudah dicoba ke sandbox, diterapkan di klira, dan diterima.
- `[ ]` = belum dicoba.

Terakhir diperbarui 26 November 2026.

## 1. Akses

- [x] Kredensial di `.env`: `SATUSEHAT_BASE_URL`, `SATUSEHAT_ORGANIZATION_ID`, `SATUSEHAT_CLIENT_ID`, `SATUSEHAT_CLIENT_SECRET`. Tidak disimpan di database.
- [x] Alamat sandbox: `https://api-satusehat-stg.dto.kemkes.go.id`. Produksi: `https://api-satusehat.kemkes.go.id`.
- [x] Token: `POST /oauth2/v1/accesstoken?grant_type=client_credentials`, badan form `client_id` dan `client_secret`. Berlaku sekitar 1 jam.
- [x] Semua permintaan FHIR ke `/fhir-r4/v1` dengan header `Authorization: Bearer <token>`.

## 2. Data uji sandbox

Data contoh resmi SATUSEHAT. Sandbox dipakai bersama, jadi banyak yang sudah berubah. Pakai hanya yang berstatus **bisa**.

| Peran | NIK | Nama | ID SATUSEHAT | Status 26 Nov |
|---|---|---|---|---|
| Pasien | 9271060312000001 | Ardianto Putra | P02478375538 | bisa |
| Pasien | 9204014804000002 | Claudia Sintia | P03647103112 | bisa |
| Pasien | 9104224509000003 | Elizabeth Dior | P00805884304 | bisa |
| Pasien | 9104223107000004 | Dr. Alan Bagus Prasetya | P00912894463 | bisa |
| Pasien | 9104224606000005 | Ghina Assyifa | P01654557057 | bisa |
| Pasien | 9201076001000007 | Theodore Elisjah | P01836748436 | bisa |
| Pasien | 9201076407000009 | Nancy Wang | P01058967035 | bisa |
| Dokter | 5271002009700008 | dr. Nathalie Tan, Sp.PK. | 10018452434 | bisa (satu-satunya) |

Tidak bisa dipakai: pasien 9104025209000006 (tidak ditemukan), 9201394901000008 (ID sudah berbeda), 9210060207000010 (ID ganda); 9 dokter contoh lainnya (tidak ditemukan lewat NIK).

**Jangan kirim NIK pasien nyata ke sandbox.**

## 3. Kebutuhan yang sudah terbukti

### Pasien dan tenaga kesehatan (cari menurut NIK)

- [x] `GET /Patient?identifier=https://fhir.kemkes.go.id/id/nik|{NIK}` dan `GET /Practitioner?identifier=...` yang sama.
- [x] Satu NIK bisa menghasilkan **banyak data** buatan pengguna lain. Pakai hanya data beridentifier resmi:
  - pasien: `https://fhir.kemkes.go.id/id/ihs-number`
  - tenaga kesehatan: `https://fhir.kemkes.go.id/id/nakes-his-number`
- [x] Lebih dari satu data resmi: jangan menebak; ID tidak diisi dan petugas diberi pesan.
- [x] NIK tidak terdaftar: status 200, `total: 0`.
- Respons menyamarkan NIK dan nama, dan tidak memuat tanggal lahir atau alamat. Respons tidak bisa dipakai untuk mencocokkan data pasien.

### Pasien tanpa NIK (bayi baru lahir, WNA)

- [x] Pencarian pasien hanya boleh dengan: NIK; NIK ibu; NIK + nama + tanggal lahir; atau jenis kelamin + nama + tanggal lahir. Pencarian menurut paspor dijawab "suppressed".
- [x] `POST /Patient` wajib: `address` berkode wilayah (ekstensi `administrativeCode`: province, city, district, village; RuleNumber 10621-10624) dan `multipleBirthInteger` minimal 0 (0 = tunggal). klira mengubah kode wilayah `32.73.01.1001` menjadi 32 / 3273 / 327301 / 3273011001.
- [x] Bayi: identifier `https://fhir.kemkes.go.id/id/nik-ibu`. klira mencari dulu menurut NIK ibu lalu mencocokkan tanggal lahir dan nama; bila tidak ada, didaftarkan. Bayi dengan nama berbeda tercatat terpisah (kembar dibedakan nama).
- [x] WNA: identifier `https://fhir.kemkes.go.id/id/paspor`. Dicari menurut nama + tanggal lahir + jenis kelamin, hanya data beridentifier paspor dan nama persis; bila tidak ada, didaftarkan. KITAS ditolak ("Invalid identifiers"), jadi pasien KITAS didaftarkan dengan paspornya.
- [x] Kiriman ganda ditolak `duplicate` (20002) tanpa ID; pencarian bisa belum menemukan data baru beberapa saat, petugas diminta mencoba lagi.
- [x] Formulir pendaftaran klira punya pilihan jenis identitas (NIK, paspor, KITAS, bayi baru lahir dengan NIK ibu, tanpa identitas). Pendaftaran bayi lewat aplikasi langsung mendapat IHS Number sandbox.

### Location (ruang atau poli)

- [x] `POST /Location` cukup dengan `status`, `name`, `managingOrganization` (`Organization/{Organization ID}`).
- Field lain di contoh resmi (`identifier`, `physicalType`, `mode`, `telecom`, `position`) tidak diwajibkan.

### Kirim kunjungan (Bundle transaksi): aturan umum

- [x] `POST /fhir-r4/v1` (tanpa nama resource) dengan `Bundle` `type: transaction`.
- [x] **Satu resource salah membuat seluruh Bundle ditolak.** Karena itu data yang belum memenuhi aturan tidak dikirim sebagai resource tersendiri, melainkan sebagai teks di Composition.
- [x] Tanggal tidak boleh di masa depan atau sebelum 3 Juni 2014. Format tanggal-waktu lengkap (`YYYY-MM-DDThh:mm:ss+00:00`); tanggal saja ditolak.
- [x] Respons tiap entri memuat `resourceType` dan `resourceID`; `location` berupa URL lengkap.
- [x] Penolakan berisi daftar alasan (`OperationOutcome`); klira menampilkan semua alasan kepada petugas.

### Per bagian data (semua diterima sandbox lewat layanan kirim klira, 26 Nov 2026)

| Data | Resource | Aturan yang diterapkan |
|---|---|---|
| Kunjungan | Encounter | Wajib `diagnosis` (RuleNumber 10457; klira tidak mengirim kunjungan tanpa diagnosis dan memberi tahu petugas). Wajib `identifier`: `http://sys-ids.kemkes.go.id/encounter/{Organization ID}` + nomor kunjungan. `finished` diterima walau `statusHistory` hanya `arrived`. Rawat jalan (`AMB`) dan rawat inap (`IMP`) diterima. |
| Diagnosis | Condition | ICD-10, bentuk klira diterima apa adanya |
| Tanda vital | Observation | Wajib `issued` dan `performer`. Satuan UCUM: `Cel`, `mm[Hg]`, `/min`. `performer` = pengisi pemeriksaan (mis. perawat) bila ID SATUSEHAT-nya ada atau ditemukan lewat NIK; selain itu dokter. Perawat dan dokter sama-sama `Practitioner/{ID}`, jadi tidak ada aturan sandbox tambahan; alergi memakai `recorder` yang sama |
| Tindakan | Procedure | ICD-9-CM, bentuk klira diterima apa adanya |
| Alergi | AllergyIntolerance | Wajib berkode dan `recorder`. Alergi klira teks bebas; tiap butir (dipisah koma, titik koma, baris) yang **persis** ada di kamus alergen klira (51 alergen makanan, lingkungan, obat; kode SNOMED dicek artinya di tx.fhir.org) dikirim berkode. Sandbox hanya memeriksa kode ada, bukan artinya. Teks lengkap tetap di Composition "Riwayat Alergi" |
| Resep | Medication, MedicationRequest | Medication wajib `identifier` (`medication/{Organization ID}`) dan ekstensi `MedicationType` (`NC`, Non-compound). MedicationRequest wajib `identifier` nomor resep (`prescription/{Organization ID}`) dan item resep (`prescription-item/{Organization ID}`). Kode KFA, mis. `93000462` |
| Penyerahan obat | MedicationDispense | `identifier` sama dengan resep. `quantity` wajib berkode bentuk sediaan HL7 `v3-orderableDrugForm`; diterima: TAB, ORTAB, ERTAB, CAP, ORCAP, PILL, SYRUP, ELIXIR, SUSP, ORSUSP, SOL, IVSOL, DROP, OPDROP, OTDROP, NDROP, OINT, CRM, VAGCRM, GEL, LTN, SUPP, INHL, INHLPWD, TOPPWD, SPRY, PATCH. Ditolak ("Code not found"): INJ, INJSOL, INJSUSP, INJEMUL, INJLIPO, IVSUSP, PWD, ORPWD, ORSOL, LIQ, AMP, VIAL, BOTTLE, CHWTAB, MWASH, kode UCUM. Satuan takaran UCUM juga diterima: `mL`, `mg` (ditolak: `1`, `{vial}`, `{ampul}`, `[iU]`); klinik yang mencatat satuan `mL`/`cc`/`mg` dikirim begitu. Infus dikirim `IVSOL`; injeksi per ampul/vial dan satuan tak dikenal: `quantity` tidak dikirim (diterima). Racikan (puyer) tercatat per item obat dengan satuannya sendiri, jadi ikut aturan satuan item |
| Permintaan lab | ServiceRequest | Wajib `performer` |
| Hasil lab | Observation | Wajib `issued`, `performer`; `valueQuantity` wajib kode UCUM (teks saja ditolak). klira memetakan satuan lazim (mis. `ribu/uL` ke `10*3/uL`); satuan tak dikenal dikirim sebagai `valueString` |
| Laporan lab | DiagnosticReport | Wajib `performer` (Practitioner dan Organization) |
| Spesimen | Specimen | Wajib `type` SNOMED dan `request`. Validasinya sekitar 22 detik, sehingga di dalam Bundle membuat jawaban 502. klira mengirimnya **terpisah setelah Bundle**; gagal hanya menjadi peringatan. Jenis diambil dari `jenis_spesimen` master pemeriksaan (darah vena, kapiler, serum, urin, dan lainnya) |
| Gigi | Condition, Observation | Nomor gigi FDI bukan kode SNOMED, dikirim sebagai teks `bodySite` |
| UGD | Observation | Triase memakai CTAS (LOINC `75910-0`): merah `LA6112-2` (1), kuning `LA6114-8` (3), hijau `LA6115-5` (4), hitam SNOMED `63238001` |
| KIA (ANC, KB) | Observation | HPHT dikirim sebagai tanggal-waktu lengkap |
| Imunisasi | Immunization | Wajib `primarySource`, `reasonCode` (`immunization-reason`, mis. `IM-Dasar`), `protocolApplied.doseNumberPositiveInt`, `expirationDate`, `performer` (fungsi `AP`, Practitioner dan Organization). Kategori: IM-Dasar, IM-Baduta, IM-SD, IM-WUS, IM-Tambahan, IM-Khusus, IM-Pilihan. Formulir KIA (Anak/Imunisasi) mencatat kode KFA, kategori, dosis ke-, dan kedaluwarsa; bila salah satu kosong, vaksin dicatat di Composition |
| Rencana rawat | CarePlan | Isian "plan" dikirim sebagai `description`; kategori SNOMED 736271009 (rawat jalan) atau 736353004 (rawat inap) |
| Ringkasan | Composition | Diterima; teks isian petugas di-escape. Memuat keluhan utama, diagnosis, terapi, alergi, dan imunisasi yang tidak terkirim terpisah |

### Kirim ulang dan jawaban yang tidak sampai

- [x] Kiriman yang sama ditolak `duplicate` (RuleNumber 20002), tanpa menyebut ID yang sudah ada.
- [x] Encounter bisa dicari dengan nomor kunjungan: `GET /Encounter?identifier=http://sys-ids.kemkes.go.id/encounter/{Organization ID}|{nomor}`.
- [x] Bundle bisa dijawab **502** setelah 30 detik padahal **datanya tersimpan**; kiriman ulang segera bisa membuat **Encounter kedua**. Pencarian menurut nomor kunjungan baru menemukan data baru setelah jeda.
- [x] Karena itu klira: memeriksa nomor kunjungan **sebelum mengirim** (sudah ada satu: ID disimpan tanpa kirim; lebih dari satu: tidak dikirim, petugas diberi tahu); batas waktu kirim 90 detik; bila jawaban tidak sampai, pesan menyebut data mungkin sudah tersimpan.
- [x] Layar pemantauan integrasi kini tetap menampilkan alasan penolakan dan peringatan (sebelumnya langsung terhapus saat tabel dimuat ulang).

### Data yang berubah setelah terkirim

- [x] Bundle transaksi menerima entri `PUT {Tipe}/{id}` bersama `POST`.
- [x] SATUSEHAT tidak menyediakan hapus; resource ditandai `entered-in-error` (Condition dan AllergyIntolerance lewat `verificationStatus` tanpa `clinicalStatus`, lainnya lewat `status`). Diterima termasuk Medication.
- [x] klira menyimpan peta resource terkirim per kunjungan (`kunjungan.satusehat_terkirim`: kunci, ID, sidik isi). Tombol **Sinkron Ulang SATUSEHAT** di panel penutup: yang sama persis tidak dikirim, yang berubah `PUT`, yang baru `POST`, yang dihapus di klira ditandai `entered-in-error`. Kunjungan yang ID-nya hanya dipulihkan (tanpa peta) tidak bisa dikirim ulang.

### Kunjungan UGD dan resume (diterima sandbox, 7 Des 2026)

- [x] Encounter kunjungan UGD (bercatatan triase, bukan rawat inap) berkelas `EMER`.
- [x] Composition memuat bagian Tindakan (rujukan Procedure), Pemeriksaan Penunjang (rujukan DiagnosticReport), dan isi resume medis dokter.

## 4. Tidak dikerjakan

Semua kebutuhan sudah dikerjakan. Yang berikut tidak dikerjakan karena tidak bisa atau tidak dibutuhkan:

- Injeksi per ampul/vial: kode bentuk sediaan injeksi dan anotasi `{ampul}`/`{vial}` ditolak sandbox, dan isi mL per ampul tidak tercatat di klira (tidak ditebak); `quantity` tidak dikirim (kunjungan tetap diterima).
- Keluhan utama, riwayat penyakit, dan bagian playbook lain sebagai resource tersendiri: wajib berkode SNOMED, sedangkan klira mencatatnya sebagai teks; isinya masuk Composition.
- Organization per poli: tidak diwajibkan untuk kirim kunjungan.
- Data uji tertinggal di sandbox tidak bisa dihapus.

## 5. Ditunda

- Webhook: dipakai untuk kabar balik modul klaim BPJS dan asuransi lewat SATUSEHAT (masih tahap pengembangan, hanya sandbox). Tidak dibutuhkan untuk kirim kunjungan.
- Akses produksi: lewat formulir Registrasi Sistem RME di portal (pengisian, verifikasi, persetujuan). Syaratnya belum diketahui.
