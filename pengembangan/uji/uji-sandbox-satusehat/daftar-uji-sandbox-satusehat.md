| No | Kategori | Skenario Uji | Endpoint / Resource FHIR | Status |
|---:|---|---|---|---|
| 1 | Akses | Baca konfigurasi `.env` (deteksi `sandbox`/`produksi`, `client_secret` disamarkan, validasi URL) | `GET /api/satusehat/konfigurasi` | `[x]` Lulus |
| 2 | Akses | Tolak uji koneksi saat konfigurasi `.env` belum lengkap (`409`) | `POST /api/satusehat/konfigurasi/uji` | `[x]` Lulus |
| 3 | Akses | OAuth2 Token (`client_credentials`), cache token, & coba ulang 1x saat `401` | `POST /oauth2/v1/accesstoken` | `[!]` Gagal (Timeout/504 Staging) |
| 4 | Akses | Read Organization fasyankes & uji hak akses (`Organization ID` cocok) | `GET /fhir-r4/v1/Organization/{id}` | `[!]` Gagal (Timeout/504 Staging) |
| 5 | Akses | Otorisasi RBAC rute (`satusehat:lihat`, `satusehat:perbaikan`, `pasien:perbaikan`, `kunjungan:perbaikan`) | Semua rute SATUSEHAT & integrasi | `[x]` Lulus |
| 6 | Terminologi | Lookup Produk KFA v2 | `GET /kfa-v2/products` | `[!]` Gagal (Timeout/504 Staging) |
| 7 | Master | Cari Patient via NIK resmi (abaikan non-resmi, `total: 0` jika tidak ada, tolak jika >1 IHS resmi) | `GET /fhir-r4/v1/Patient` | `[!]` Gagal (Timeout/504 Staging) |
| 8 | Master | Sinkron ulang paksa IHS satu pasien (termasuk reset IHS bila NIK berubah) | `POST /api/satusehat/pasien/:id/ihs` | `[!]` Gagal (Timeout/504 Staging) |
| 9 | Master | Cari & daftar bayi baru lahir (NIK ibu, kode wilayah 4 tingkat, `multipleBirthInteger: 0`) | `GET/POST /fhir-r4/v1/Patient` | `[!]` Gagal (Timeout/504 Staging) |
| 10 | Master | Cari & daftar WNA via Paspor (cari `name+birthdate+gender`, tolak KITAS) | `GET/POST /fhir-r4/v1/Patient` | `[!]` Gagal (Timeout/504 Staging) |
| 11 | Master | Penanganan `duplicate` (`20002`) saat `POST /Patient` & bayi/WNA tanpa wilayah 4 tingkat (`tanpa_wilayah`) | `POST /fhir-r4/v1/Patient` | `[!]` Gagal (Timeout/504 Staging) |
| 12 | Master | Resiliensi pendaftaran lokal tetap sukses walau SATUSEHAT timeout (`4000 ms`) / mati | Alur daftar pasien | `[x]` Lulus |
| 13 | Master | Cari Practitioner via NIK resmi (Dokter & Perawat) & tolak jika >1 Nakes IHS resmi | `GET /fhir-r4/v1/Practitioner` | `[!]` Gagal (Timeout/504 Staging) |
| 14 | Master | Buat Location poli/ruangan baru & fallback `GET /Location` saat nama duplikat | `POST/GET /fhir-r4/v1/Location` | `[!]` Gagal (Timeout/504 Staging) |
| 15 | Poli Umum | Rawat Jalan (`AMB`) inti: Encounter (`in-progress` vs `finished`), ICD-10 utama & penyerta, CarePlan (`736271009`), Composition | `POST /fhir-r4/v1` (Bundle) | `[!]` Gagal (Timeout/504 Staging) |
| 16 | Poli Umum | Tanda vital (`Cel`, `mm[Hg]`, `/min`) dengan `performer` perawat & fallback ke dokter bila perawat tanpa NIK | `Observation` (LOINC TTV) | `[!]` Gagal (Timeout/504 Staging) |
| 17 | Poli Umum | Tindakan medis ICD-9-CM | `Procedure` | `[!]` Gagal (Timeout/504 Staging) |
| 18 | Poli Umum | Alergi berkode SNOMED (51 kamus) & alergi teks bebas (fallback `Composition`) | `AllergyIntolerance` & `Composition` | `[!]` Gagal (Timeout/504 Staging) |
| 19 | Poli Gigi | Odontogram FDI (`Condition` + `bodySite`) & pemeriksaan intraoral (`Observation` LOINC `10201-2`) | `Condition`, `Observation` | `[!]` Gagal (Timeout/504 Staging) |
| 20 | Poli KIA | Layanan ANC (`Observation`: HPHT `8665-2`, TFU `11881-0`, DJJ `55283-6`, LILA `56072-2`) | `Observation` | `[!]` Gagal (Timeout/504 Staging) |
| 21 | Poli KIA | Layanan KB (`Observation` LOINC `86653-3`) | `Observation` | `[!]` Gagal (Timeout/504 Staging) |
| 22 | Poli KIA | Anak & Imunisasi lengkap (`Observation` LK `9843-4` + `Immunization` KFA, `reasonCode`, dosis, kedaluwarsa, `AP`) | `Observation`, `Immunization` | `[!]` Gagal (Timeout/504 Staging) |
| 23 | Poli KIA | Imunisasi data tidak lengkap (fallback aman ke `Composition`) | `Composition` | `[!]` Gagal (Timeout/504 Staging) |
| 24 | UGD | Kunjungan `EMER`: Triase Merah/Kuning/Hijau (CTAS `75910-0`) & `Composition` (`97663-9`) | `Encounter` (`EMER`), `Observation`, `Composition` | `[!]` Gagal (Timeout/504 Staging) |
| 25 | UGD | Kunjungan `EMER`: Triase Hitam (`SNOMED 63238001`) | `Encounter` (`EMER`), `Observation` | `[!]` Gagal (Timeout/504 Staging) |
| 26 | Rawat Inap | Kunjungan `IMP`: `Encounter` (`IMP`), CarePlan (`736353004`), & Resume Medis (`Composition` `18842-5`) | `Encounter` (`IMP`), `CarePlan`, `Composition` | `[!]` Gagal (Timeout/504 Staging) |
| 27 | Farmasi | Resep & penyerahan obat non-racikan (`TAB`, `CAP`, `SYRUP`, dll.) | `Medication`, `MedicationRequest`, `MedicationDispense` | `[!]` Gagal (Timeout/504 Staging) |
| 28 | Farmasi | Resep & penyerahan obat racikan/puyer (tiap bahan sebagai `MedicationType: NC`, tanpa `quantity` bungkus) | `Medication`, `MedicationRequest`, `MedicationDispense` | `[!]` Gagal (Timeout/504 Staging) |
| 29 | Farmasi | Resep & penyerahan infus (`IVSOL`) dan takaran UCUM (`mL`, `mg`) | `MedicationDispense` | `[!]` Gagal (Timeout/504 Staging) |
| 30 | Farmasi | Resep & penyerahan injeksi ampul/vial & satuan tak dikenal (terkirim aman tanpa `quantity`) | `MedicationDispense` | `[!]` Gagal (Timeout/504 Staging) |
| 31 | Farmasi | Resep belum diserahkan (hanya `Medication` + `MedicationRequest` tanpa `MedicationDispense`) | `Medication`, `MedicationRequest` | `[!]` Gagal (Timeout/504 Staging) |
| 32 | Farmasi | Obat tanpa kode KFA sah (`LOKAL-*`/kosong) dilewati dengan `peringatan` tanpa menggagalkan Bundle | Validasi & `peringatan` | `[!]` Gagal (Timeout/504 Staging) |
| 33 | Lab | Order lab belum ada hasil (`ServiceRequest` `active` saja) & tanpa kode LOINC (dilewati dengan `peringatan`) | `ServiceRequest` | `[!]` Gagal (Timeout/504 Staging) |
| 34 | Lab | Hasil lab kuantitatif berkode UCUM (`valueQuantity`, pemetaan mis. `ribu/uL` -> `10*3/uL`) + `DiagnosticReport` | `ServiceRequest`, `Observation`, `DiagnosticReport` | `[!]` Gagal (Timeout/504 Staging) |
| 35 | Lab | Hasil lab kualitatif / satuan tak dikenal (`valueString`) | `Observation` | `[!]` Gagal (Timeout/504 Staging) |
| 36 | Lab | Kirim `Specimen` terpisah pasca-Bundle (`darah vena`, `kapiler`, `serum`, `urin`) | `POST /fhir-r4/v1/Specimen` | `[!]` Gagal (Timeout/504 Staging) |
| 37 | Lab | Spesimen tak dikenal / gagal `POST Specimen` pasca-Bundle (peringatan non-fatal + coba ulang saat sinkron) | `POST /fhir-r4/v1/Specimen` | `[!]` Gagal (Timeout/504 Staging) |
| 38 | Sinkron | Single-flight lock (`sedangDikirim`) saat 2 permintaan kirim paralel untuk kunjungan yang sama | `POST /api/satusehat/kunjungan/:id/kirim` | `[x]` Lulus |
| 39 | Sinkron | Cek duplikasi `Encounter` sebelum kirim (`1` -> pulihkan ID; `>1` -> tolak `konflik`) | `GET /fhir-r4/v1/Encounter` | `[!]` Gagal (Timeout/504 Staging) |
| 40 | Sinkron | Pemulihan ID `Encounter` saat `POST` Bundle ditolak `duplicate resource: Encounter` | `POST /fhir-r4/v1` & `GET /Encounter` | `[!]` Gagal (Timeout/504 Staging) |
| 41 | Sinkron | Kunjungan ber-`encounter_id` hasil pemulihan tanpa peta `satusehat_terkirim` (`sudah_ada: true`, tanpa `PUT`) | `kunjungan.satusehat_terkirim` | `[x]` Lulus |
| 42 | Sinkron | Penanganan timeout / HTTP 502 (pesan data mungkin tersimpan + cek ulang sebelum kirim) | `POST /fhir-r4/v1` | `[x]` Lulus |
| 43 | Sinkron | Sinkron ulang tanpa perubahan (`tidak_berubah: true`) | `satusehat_terkirim` | `[x]` Lulus |
| 44 | Sinkron | Sinkron ulang campuran (`POST` item baru + `PUT` berubah + re-aktivasi item terhapus) | `POST/PUT` dalam Bundle | `[!]` Gagal (Timeout/504 Staging) |
| 45 | Sinkron | Hapus item setelah terkirim (`verificationStatus` tanpa `clinicalStatus` untuk `Condition`/`Allergy`, `status` untuk lainnya) | `PUT` `entered-in-error` | `[!]` Gagal (Timeout/504 Staging) |
| 46 | Validasi | Tolak kirim bila prasyarat tidak lengkap (tanpa diagnosis, `patientIhs`, `practitionerIhs`, atau `locationIhs` kosong) | Validasi sebelum kirim | `[x]` Lulus |
| 47 | Validasi | Penolakan tanggal tidak valid (`< 2014-06-03` / masa depan), atomisitas Bundle, HTTP `429`/`413`, & saring `"due to previous error"` | `OperationOutcome` | `[!]` Gagal (Timeout/504 Staging) |
| 48 | Monitoring | Dashboard pemantauan integrasi (filter, ringkasan, pesan error bertahan saat reload) & QR TTE | `GET /api/integrasi/sinkronisasi`, `POST /api/integrasi/tte-qr` | `[x]` Lulus |
