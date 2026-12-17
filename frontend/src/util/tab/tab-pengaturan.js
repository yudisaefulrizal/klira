import { punyaIzin } from '@klira/shared';
/** Pengaturan dipecah menjadi halaman menurut kebutuhan: akses dan keamanan, serta pengaturan klinik. Master data tidak punya halaman sendiri: dikelola dari modul pemiliknya. */
export const HALAMAN_PENGATURAN = {
    akses: {
        path: '/akses',
        judul: 'Akses dan keamanan',
        tab: [
            { id: 'pengguna', label: 'Pengguna dan akses', izin: ['akses', 'lihat'] },
            { id: 'jenis-akun', label: 'Jenis akun', izin: ['akses', 'lihat'] },
            { id: 'peringatan', label: 'Daftar peringatan izin', izin: ['akses', 'lihat'], atau: ['audit', 'lihat'] },
            { id: 'keamanan', label: 'Keamanan', izin: ['akses', 'lihat'] },
            { id: 'satusehat', label: 'SATUSEHAT', izin: ['satusehat', 'lihat'] },
            { id: 'test-endpoint', label: 'Test endpoint', izin: ['satusehat', 'lihat'] },
            { id: 'pelindungan-data', label: 'Pelindungan data', izin: ['pdp', 'lihat'] },
            { id: 'log-audit', label: 'Log audit', izin: ['audit', 'lihat'] },
            { id: 'arsitektur', label: 'Diagram DB & Alur', izin: ['akses', 'lihat'] },
        ],
    },
    klinik: {
        path: '/pengaturan-klinik',
        judul: 'Pengaturan klinik',
        tab: [
            { id: 'profil', label: 'Profil klinik', izin: ['profil-klinik', 'lihat'] },
            { id: 'poli', label: 'Poli', izin: ['master', 'lihat'] },
            { id: 'shift', label: 'Shift', izin: ['master', 'lihat'] },
            { id: 'backup', label: 'Backup', izin: ['akses', 'lihat'] },
            { id: 'migrasi', label: 'Migrasi data', izin: ['akses', 'perbaikan'] },
        ],
    },
};
/** Tab halaman ini yang boleh dilihat akun ini (tab tak diizinkan tidak ditampilkan, 5.1m).
 * Daftar peringatan terlihat bagi pemegang izin akses atau audit (2.2). */
export function tabDiizinkan(daftar, pengguna) {
    return daftar.filter((t) => {
        const alternatif = t.atau ? [t.izin, t.atau] : [t.izin];
        return alternatif.some(([fitur, aksi]) => punyaIzin(pengguna, fitur, aksi));
    });
}
