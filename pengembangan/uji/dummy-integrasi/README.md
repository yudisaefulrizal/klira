# Dummy integrasi (PCare BPJS)

SATUSEHAT tidak lagi ditiru: klira memakai sandbox resmi lewat variabel `SATUSEHAT_*` di `.env`. Server tiruan SATUSEHAT yang lama tersimpan di branch `sebelum-hapus-dummy-integrasi`.

Tujuan: endpoint tiruan untuk layanan eksternal supaya klira bisa dibangun dan diuji tanpa kredensial asli. Folder ini berisi **catatan permintaan, respons, struktur data**, dan **server tiruan yang berjalan**.

Dicatat: 14 November 2026.

## Menjalankan (service-dummy)

```
npm run service-dummy                     # atau: node uji/dummy-integrasi/server.mjs
npm test -- uji/dummy-integrasi
```

Ubah port dengan `DUMMY_PORT_PCARE`. Kredensial PCare diisi dari halamannya di aplikasi.

| Layanan | Alamat | Kredensial bawaan (dicetak saat mulai) |
|---|---|---|
| PCare | `http://localhost:8075/pcare-rest/...` | `cons_id=2112121`, `secret_key=1a2b1a2b1a2b`, `user_key=1a2b3c1a2b3c`, `username-pcare` / `password-pcare` / `012` |

Kode: `server.mjs`, `p-care/pcare.js` (+ `pcare-crypto.js`, `pcare-data.js`, `antrean.js`, `mobile-jkn.js`, `mobile-jkn.html`), `lib/lz-string.js` (salinan lz-string 1.4.5). Data ICD-10, ICD-9-CM, LOINC, dan KFA dibaca dari `backend/api/data`. Data disimpan di memori dan hilang saat server dimatikan.

### Yang sudah ditiru

- **PCare:** verifikasi header (cons-id, timestamp, signature, user_key, X-Authorization, jendela waktu 5 menit), respons dienkripsi AES-256-CBC dan dikompres LZString persis seperti klien repo mendekripsi, semua jalur GET di `02-daftar-endpoint.md`, serta tulis: pendaftaran, kunjungan (POST/PUT/DELETE), obat dan tindakan kunjungan, kegiatan dan peserta Prolanis. Validasi tulis: peserta aktif, pendaftaran harus ada sebelum kunjungan, diagnosa dari ICD-10, rujuk wajib `rujukLanjut`.
- **Antrean online FKTP:** layanan `antreanfktp` pada port PCare (referensi poli dan dokter, tambah, panggil, batal antrean) dan simulator Mobile JKN di `http://localhost:8075/mobile-jkn/` yang menulis pendaftaran ke PCare tiruan untuk ditarik klira. Lihat [p-care/04-antrean-online.md](p-care/04-antrean-online.md).

### Batas yang perlu diingat

- Validasi tulis PCare dan bentuk respons PCare adalah **[dugaan]** (lihat bawah); aturan asli BPJS bisa lebih ketat atau beda kode galat.
- `lz-string` hanya diuji bolak-balik di sini; belum dibandingkan keluarannya dengan pustaka lz-string asli.

## Sumber (hanya dipelajari, kodenya tidak dipakai)

| Layanan | Repo | Bahasa | Yang dipelajari |
|---|---|---|---|
| PCare | https://github.com/indravscode/bridging-bpjs | PHP/Laravel | Header, tanda tangan, dekripsi respons, daftar jalur endpoint |

## Isi

- [p-care/](p-care/README.md)
  - [01-autentikasi-dan-amplop.md](p-care/01-autentikasi-dan-amplop.md): header, signature, enkripsi respons, amplop `metaData`.
  - [02-daftar-endpoint.md](p-care/02-daftar-endpoint.md): semua jalur, metode, parameter.
  - [03-struktur-data.md](p-care/03-struktur-data.md): bentuk data respons dan body tulis.
  - [04-antrean-online.md](p-care/04-antrean-online.md): antrean online (kabar antrean ke BPJS, tarik pendaftaran Mobile JKN) dan simulator Mobile JKN.

## Tingkat kepastian

Setiap fakta diberi salah satu penanda:

- **[repo]**: terbaca langsung dari kode repo di atas.
- **[dugaan]**: tidak ada di repo; berasal dari pengetahuan umum tentang layanan tersebut. Wajib dicocokkan dengan katalog resmi BPJS atau dokumentasi SATUSEHAT sebelum jadi acuan.

Repo bridging-bpjs hanya meneruskan data (`$data`) tanpa skema, jadi hampir semua isi respons dan body PCare berstatus **[dugaan]**.

## Catatan nama folder

Nama folder `dummy-intergrasi` ditulis persis seperti permintaan. Bila maksudnya `dummy-integrasi`, cukup ganti nama folder.
