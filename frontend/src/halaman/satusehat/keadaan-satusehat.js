import { PENGATURAN_SATUSEHAT as S } from '@klira/shared';

/** Hasil uji berupa teks; berhasil bila diawali "Terhubung". */
export const ujiBerhasil = (hasil) => typeof hasil === 'string' && hasil.startsWith('Terhubung');

/** Baris label-nilai kartu koneksi dari DTO API. Rahasia tidak pernah dikirim ke layar. */
export function barisKoneksi(k) {
    const H = S.halaman;
    return [
        [H.lingkunganJudul, H.lingkungan[k.environment]],
        [H.alamat, k.base_url],
        [H.organisasi, k.organization_id ?? H.belumTerisi],
        [H.clientId, k.client_id || H.belumTerisi],
        [H.clientSecret, k.client_secret_terisi ? H.terisi : H.belumTerisi],
    ];
}

/** Ringkasan status IHS untuk petugas pendaftaran; null bila tidak perlu ditampilkan (hanya yang butuh perhatian). */
export function ringkasStatusIhs(s) {
    if (!s || s.status === 'sudah' || s.status === 'terhubung')
        return s?.status === 'terhubung' ? { nada: 'hijau', teks: S.halaman.status.terhubung } : null;
    if (s.status === 'dilewati' && s.alasan === 'belum_dikonfigurasi')
        return null;
    return { nada: s.status === 'gagal' ? 'merah' : 'kuning', teks: s.pesan || S.halaman.status[s.status] || S.halaman.status.gagal };
}

/** Pesan hasil kirim kunjungan: berhasil, ID dipulihkan (sudah ada di SATUSEHAT), dan peringatan (mis. spesimen belum terkirim). */
export function ringkasKirimKunjungan(h) {
    const rincianUbah = () => [h.jumlah_diubah && `${h.jumlah_diubah} diperbarui`, h.jumlah_baru && `${h.jumlah_baru} ditambah`, h.jumlah_dihapus && `${h.jumlah_dihapus} ditandai salah input`].filter(Boolean).join(', ');
    const utama = h.tidak_berubah
        ? 'Tidak ada perubahan sejak kiriman terakhir ke SATUSEHAT.'
        : h.diperbarui
            ? `Perubahan terkirim ke SATUSEHAT (${rincianUbah() || 'spesimen'}).`
            : h.sudah_ada && !h.dipulihkan
                ? `Kunjungan sudah terkirim ke SATUSEHAT (Encounter/${h.encounter_id}); perubahan tidak dapat dikirim karena rincian kiriman lamanya tidak tercatat.`
                : h.dipulihkan
                    ? `Kunjungan sudah ada di SATUSEHAT; ID Encounter/${h.encounter_id} disimpan.`
                    : `Kunjungan berhasil dikirim ke SATUSEHAT (Encounter/${h.encounter_id}).`;
    return [utama, ...(h.peringatan ?? [])].join(' ');
}
