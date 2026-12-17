// Pemetaan isian bebas klira ke kode yang diwajibkan SATUSEHAT. Kode yang tidak dikenal tidak ditebak:
// pemanggil memutuskan cara kirim lain (mis. valueString) agar satu isian tidak menolak seluruh Bundle.

const UCUM = 'http://unitsofmeasure.org';
const normal = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/µ|μ/g, 'u');

/** Satuan lab yang lazim di Indonesia ke kode UCUM. */
const SATUAN_UCUM = new Map(Object.entries({
    'mg/dl': 'mg/dL', 'g/dl': 'g/dL', 'g/l': 'g/L', 'mg/l': 'mg/L', 'ug/dl': 'ug/dL', 'ng/ml': 'ng/mL', 'pg/ml': 'pg/mL',
    'mmol/l': 'mmol/L', 'umol/l': 'umol/L', 'meq/l': 'meq/L',
    'u/l': 'U/L', 'iu/l': '[IU]/L', 'miu/ml': 'm[IU]/mL', 'uiu/ml': 'u[IU]/mL',
    '%': '%', 'fl': 'fL', 'pg': 'pg',
    '/ul': '/uL', 'sel/ul': '/uL', '/mm3': '/mm3', 'sel/mm3': '/mm3',
    '10^3/ul': '10*3/uL', '10*3/ul': '10*3/uL', 'ribu/ul': '10*3/uL', 'rb/ul': '10*3/uL', '10^3/mm3': '10*3/mm3', 'ribu/mm3': '10*3/mm3',
    '10^6/ul': '10*6/uL', '10*6/ul': '10*6/uL', 'juta/ul': '10*6/uL', '10^6/mm3': '10*6/mm3', 'juta/mm3': '10*6/mm3',
    'mm/jam': 'mm/h', 'mm/h': 'mm/h', 'detik': 's', 's': 's', 'menit': 'min',
    'mg/24jam': 'mg/(24.h)', 'ml/menit': 'mL/min', 'kg': 'kg', 'g': 'g', 'cm': 'cm', 'mmhg': 'mm[Hg]',
}));

/** valueQuantity bersatuan UCUM, atau null bila satuan tidak dikenal (SATUSEHAT menolak satuan non-UCUM). */
export function kuantitasUcum(nilai, satuan) {
    const kode = SATUAN_UCUM.get(normal(satuan));
    return kode ? { value: nilai, unit: String(satuan).trim(), system: UCUM, code: kode } : null;
}

/**
 * Satuan obat (isian bebas) ke kode bentuk sediaan HL7 v3 orderableDrugForm, urut dari yang paling khusus.
 * Semua kode di sini diterima sandbox (26 Nov 2026). Ditolak sandbox: INJ, INJSOL, INJSUSP, INJEMUL, INJLIPO, PWD, ORPWD,
 * ORSOL, AMP, VIAL, BOTTLE; jadi injeksi (selain infus) dikirim tanpa `quantity`. Racikan (puyer) tercatat per item obat
 * dengan satuannya sendiri, jadi tidak perlu kode tersendiri.
 */
const BENTUK_OBAT = [
    [/infus|infusion/, 'IVSOL', 'Intravenous Solution'],
    [/tetes\s*mata|eye\s*drop/, 'OPDROP', 'Ophthalmic Drops'],
    [/tetes\s*telinga|ear\s*drop/, 'OTDROP', 'Otic Drops'],
    [/tetes\s*hidung|nasal\s*drop/, 'NDROP', 'Nasal Drops'],
    [/^(tab|tablet|kaplet|caplet)/, 'TAB', 'Tablet'],
    [/^(kap|kapsul|capsule)/, 'CAP', 'Capsule'],
    [/^pil\b|^pill/, 'PILL', 'Pill'],
    [/sirup|syrup/, 'SYRUP', 'Syrup'],
    [/eliksir|elixir/, 'ELIXIR', 'Elixir'],
    [/suspensi|suspension/, 'SUSP', 'Suspension'],
    [/tetes|drop/, 'DROP', 'Drops'],
    [/salep|ointment/, 'OINT', 'Ointment'],
    [/krim\s*vagina|vaginal\s*cream/, 'VAGCRM', 'Vaginal Cream'],
    [/krim|cream/, 'CRM', 'Cream'],
    [/gel/, 'GEL', 'Gel'],
    [/losion|lotion/, 'LTN', 'Lotion'],
    [/supositoria|suppositor/, 'SUPP', 'Suppository'],
    [/bedak|serbuk\s*tabur|topical\s*powder/, 'TOPPWD', 'Topical Powder'],
    [/inhaler|inhalasi/, 'INHL', 'Inhalant'],
    [/semprot|spray/, 'SPRY', 'Spray'],
    [/patch|plester/, 'PATCH', 'Patch'],
    [/^(larutan|cairan|solution)/, 'SOL', 'Solution'],
];

/**
 * Jumlah obat diserahkan. SATUSEHAT menolak satuan kemasan bebas (mis. `botol`) dan anotasi UCUM (`{vial}`, `{ampul}`, `1`);
 * yang diterima adalah kode bentuk sediaan HL7, atau UCUM takaran (`mL`, `mg`) bila klinik memang mencatat per takaran. Satuan tidak dikenal: null, pemanggil tidak mengirim `quantity` (diterima sandbox).
 */
/** Satuan takaran yang ditulis klinik apa adanya (mis. sirup per mL): kode UCUM, diterima sandbox 26 Nov 2026. */
const TAKARAN_UCUM = new Map([['ml', 'mL'], ['cc', 'mL'], ['mg', 'mg']]);

export function kuantitasObat(jumlah, satuan) {
    const t = String(satuan ?? '').trim().toLowerCase();
    const takaran = TAKARAN_UCUM.get(t);
    if (takaran)
        return { value: Number(jumlah) || 1, unit: takaran, system: UCUM, code: takaran };
    const cocok = t && BENTUK_OBAT.find(([pola]) => pola.test(t));
    return cocok ? { value: Number(jumlah) || 1, unit: cocok[2], system: 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm', code: cocok[1] } : null;
}

/** Jenis spesimen (isian bebas) ke SNOMED CT, urut dari yang paling khusus. */
const SPESIMEN = [
    [/darah\s*vena|vena/, '122555007', 'Venous blood specimen'],
    [/darah\s*kapiler|kapiler/, '122554006', 'Capillary blood specimen'],
    [/darah\s*arteri|arteri/, '122552005', 'Arterial blood specimen'],
    [/serum/, '119364003', 'Serum specimen'],
    [/plasma/, '119361006', 'Plasma specimen'],
    [/darah|blood/, '119297000', 'Blood specimen'],
    [/urin/, '122575003', 'Urine specimen'],
    [/feses|tinja|stool/, '119339001', 'Stool specimen'],
    [/sputum|dahak/, '119334006', 'Sputum specimen'],
];

/** CodeableConcept SNOMED jenis spesimen, atau null bila tidak dikenal. */
export function jenisSpesimen(teks) {
    const t = String(teks ?? '').toLowerCase();
    if (!t.trim())
        return null;
    const cocok = SPESIMEN.find(([pola]) => pola.test(t));
    return cocok ? { coding: [{ system: 'http://snomed.info/sct', code: cocok[1], display: cocok[2] }], text: String(teks).trim() } : null;
}

/**
 * Kamus alergen umum ke SNOMED CT (arti kode dicek di tx.fhir.org, semua diterima sandbox 26 Nov 2026).
 * Dicocokkan per butir alergi secara utuh (bukan sebagian kata) agar tidak salah kode; butir lain tetap teks di Composition.
 */
const ALERGEN = [
    ['food', '102263004', 'Eggs (edible)', 'telur', 'telor', 'egg', 'eggs'],
    ['food', '256349002', 'Peanut - dietary', 'kacang tanah', 'peanut'],
    ['food', '13577000', 'Nut', 'kacang', 'nut', 'kacang-kacangan'],
    ['food', '256350002', 'Almond', 'almond'],
    ['food', '227037002', 'Fish - dietary', 'ikan', 'fish'],
    ['food', '44027008', 'Seafood', 'seafood', 'makanan laut', 'hasil laut'],
    ['food', '735029006', 'Shellfish', 'kerang', 'shellfish'],
    ['food', '227151004', 'Prawns', 'udang', 'shrimp', 'prawn'],
    ['food', '736159005', 'Crab', 'kepiting', 'rajungan', 'crab'],
    ['food', '3718001', "Cow's milk", 'susu', 'susu sapi', 'milk'],
    ['food', '226916002', 'Beef', 'daging sapi', 'sapi', 'beef'],
    ['food', '226955001', 'Chicken - meat', 'ayam', 'daging ayam', 'chicken'],
    ['food', '412071004', 'Wheat', 'gandum', 'terigu', 'wheat'],
    ['food', '256355007', 'Soyabean', 'kedelai', 'kedele', 'soy', 'soya'],
    ['environment', '128488006', 'House dust', 'debu', 'debu rumah', 'dust'],
    ['environment', '260147004', 'House dust mite', 'tungau', 'tungau debu', 'dust mite'],
    ['environment', '256259004', 'Pollen', 'serbuk sari', 'pollen'],
    ['environment', '256277009', 'Grass pollen', 'serbuk sari rumput', 'rumput'],
    ['environment', '111088007', 'Latex', 'lateks', 'latex', 'karet'],
    ['environment', '264287008', 'Animal dander', 'bulu hewan', 'bulu binatang'],
    ['environment', '260152009', 'Cat dander', 'bulu kucing', 'kucing'],
    ['environment', '710943006', 'Cockroach protein', 'kecoa', 'kecoak'],
    ['environment', '288328004', 'Bee venom', 'sengatan lebah', 'lebah'],
    ['medication', '764146007', 'Penicillin', 'penisilin', 'penicillin', 'pinisilin'],
    ['medication', '372687004', 'Amoxicillin', 'amoksisilin', 'amoxicillin', 'amoxilin', 'amoxcillin'],
    ['medication', '387170002', 'Ampicillin', 'ampisilin', 'ampicillin'],
    ['medication', '387406002', 'Sulfonamide', 'sulfa', 'sulfonamid', 'sulfonamide'],
    ['medication', '363528007', 'Sulfamethoxazole', 'sulfametoksazol', 'sulfamethoxazole', 'kotrimoksazol', 'cotrimoxazole'],
    ['medication', '372651006', 'Cefadroxil', 'sefadroksil', 'cefadroxil'],
    ['medication', '387536009', 'Cefixime', 'sefiksim', 'cefixime'],
    ['medication', '372670001', 'Ceftriaxone', 'seftriakson', 'ceftriaxone'],
    ['medication', '372840008', 'Ciprofloxacin', 'siprofloksasin', 'ciprofloxacin'],
    ['medication', '372602008', 'Metronidazole', 'metronidazol', 'metronidazole'],
    ['medication', '372809001', 'Tetracycline', 'tetrasiklin', 'tetracycline'],
    ['medication', '372694001', 'Erythromycin', 'eritromisin', 'erythromycin'],
    ['medication', '372777009', 'Chloramphenicol', 'kloramfenikol', 'chloramphenicol'],
    ['medication', '387458008', 'Aspirin', 'aspirin', 'asetosal', 'asam asetilsalisilat'],
    ['medication', '387207008', 'Ibuprofen', 'ibuprofen'],
    ['medication', '387517004', 'Acetaminophen', 'parasetamol', 'paracetamol', 'acetaminophen'],
    ['medication', '387185008', 'Mefenamic acid', 'asam mefenamat', 'mefenamic acid'],
    ['medication', '780831000', 'Metamizole', 'metamizol', 'metamizole', 'antalgin', 'metampiron'],
    ['medication', '7034005', 'Diclofenac', 'diklofenak', 'diclofenac'],
    ['medication', '372501008', 'Ketorolac', 'ketorolak', 'ketorolac'],
    ['medication', '372588000', 'Naproxen', 'naproksen', 'naproxen'],
    ['medication', '386858008', 'Tramadol', 'tramadol'],
    ['medication', '387494007', 'Codeine', 'kodein', 'codeine'],
    ['medication', '373529000', 'Morphine', 'morfin', 'morphine'],
    ['medication', '387135004', 'Allopurinol', 'alopurinol', 'allopurinol'],
    ['medication', '387222003', 'Carbamazepine', 'karbamazepin', 'carbamazepine'],
    ['medication', '387480006', 'Lidocaine', 'lidokain', 'lidocaine'],
    ['medication', '426722004', 'Iodinated contrast media', 'kontras', 'kontras iodin', 'zat kontras', 'media kontras'],
];
const PETA_ALERGEN = new Map(ALERGEN.flatMap(([kategori, code, display, ...nama]) => nama.map((n) => [n, { kategori, code, display }])));
const normalAlergen = (t) => String(t ?? '').toLowerCase().replace(/^(alergi|alergen|allergy)\s+(terhadap\s+)?/, '').replace(/[().]/g, ' ').replace(/\s+/g, ' ').trim();

/** Butir alergi dari teks bebas (pemisah baris, koma, titik koma), sama dengan tampilan klira. */
export const butirAlergi = (teks) => String(teks ?? '').split(/[\n,;]+/).map((a) => a.trim()).filter(Boolean);

/** Alergen berkode SNOMED untuk satu butir alergi, atau null bila tidak ada di kamus. */
export function kodeAlergi(butir) {
    const hit = PETA_ALERGEN.get(normalAlergen(butir));
    return hit ? { kategori: hit.kategori, coding: { system: 'http://snomed.info/sct', code: hit.code, display: hit.display } } : null;
}
