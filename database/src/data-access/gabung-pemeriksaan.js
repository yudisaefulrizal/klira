/**
 * `pemeriksaan` disimpan satu baris per bagian (tanda_vital, subjek, objek, ...) dan per versi.
 * Gabungkan versi terbaru tiap bagian menjadi satu objek untuk pengiriman ke SATUSEHAT/PCare.
 * Kolom pencatat (dibuat_oleh, dibuat_pada, pemeriksa_*) diambil dari baris tanda vital bila ada.
 */
export function gabungPemeriksaan(baris) {
    const terbaru = new Map();
    for (const b of [...baris].sort((a, c) => a.versi - c.versi || a.id - c.id))
        terbaru.set(b.bagian, b);
    if (!terbaru.size)
        return undefined;
    const urut = [...terbaru.values()].sort((a, c) => a.id - c.id);
    const vital = terbaru.get('tanda_vital');
    if (vital)
        urut.push(vital);
    const hasil = {};
    for (const b of urut)
        for (const [kunci, nilai] of Object.entries(b))
            if (nilai !== null || !(kunci in hasil))
                hasil[kunci] = nilai;
    return hasil;
}
