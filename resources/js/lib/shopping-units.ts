// Quantities are one free-text field on the server ("2 bags", "3", "a few"): voice, paste, recipes and MCP all write it.
// The item sheet shows it as a number and a unit, and guesses the unit from the name ("Milk" -> bottle).
export const UNITS = ['bottle', 'carton', 'loaf', 'bag', 'box', 'can', 'jar', 'pack', 'kg', 'g', 'l', 'ml'] as const;
export type Unit = (typeof UNITS)[number];

// What each unit is usually bought in, as word beginnings (accents off), in the app's languages.
// ponytail: a short list of everyday things, no match = no unit; the AI aisle guess could return one if this gets thin.
const GUESS: [Unit, string[]][] = [
    ['carton', ['egg', 'oua', 'eier', 'huevo', 'oeuf', 'ovo', 'agg', 'eieren']],
    ['loaf', ['bread', 'paine', 'brot', 'pan', 'pain', 'pao', 'brod', 'brood']],
    [
        'bottle',
        [
            'milk',
            'lapte',
            'milch',
            'leche',
            'lait',
            'leite',
            'melk',
            'mjolk',
            'wine',
            'vin',
            'wein',
            'vino',
            'vinho',
            'wijn',
            'shampoo',
            'sampon',
            'ketchup',
        ],
    ],
    [
        'can',
        [
            'sparkling',
            'cola',
            'beer',
            'bere',
            'bier',
            'cerveza',
            'biere',
            'cerveja',
            'tuna',
            'ton',
            'thunfisch',
            'atun',
            'thon',
            'atum',
            'tonijn',
            'tonfisk',
        ],
    ],
    [
        'jar',
        ['jam', 'gem', 'marmelade', 'mermelada', 'confiture', 'honey', 'miere', 'honig', 'miel', 'mel', 'honning', 'honung', 'pickle', 'muraturi'],
    ],
    [
        'bag',
        ['chips', 'crisps', 'flour', 'faina', 'mehl', 'harina', 'farine', 'farinha', 'rice', 'orez', 'reis', 'arroz', 'riz', 'rijst', 'ris', 'trail'],
    ],
    ['box', ['cereal', 'cereale', 'granola', 'tea', 'ceai', 'tee', 'the']],
    [
        'pack',
        [
            'pasta',
            'paste',
            'nudeln',
            'pates',
            'massa',
            'butter',
            'unt',
            'mantequilla',
            'beurre',
            'manteiga',
            'boter',
            'smor',
            'diaper',
            'scutece',
            'windeln',
        ],
    ],
];

const plain = (s: string) => s.toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'a').normalize('NFD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe');

export function guessUnit(name: string): Unit | null {
    const words = plain(name)
        .split(/[^\p{L}]+/u)
        .filter(Boolean);
    // Whole words, plus a plural ending: "eggs" yes, "eggplant" no.
    const hit = (w: string, stem: string) => w === stem || (stem.length > 2 && w.startsWith(stem) && w.length - stem.length <= 2);
    return GUESS.find(([, stems]) => words.some((w) => stems.some((s) => hit(w, s))))?.[0] ?? null;
}

/** "2 bags" -> 2 + "bags"; "a few" -> no number, all of it as the unit text; "" -> 1 (nothing said means one). */
export function splitQuantity(q: string | null | undefined): { n: number | null; unit: string } {
    const cur = (q ?? '').trim();
    if (cur === '') return { n: 1, unit: '' };
    const m = /^(\d+(?:[.,]\d+)?)\s*x?\s*(.*)$/i.exec(cur);
    return m ? { n: Number(m[1].replace(',', '.')), unit: m[2] } : { n: null, unit: cur };
}
