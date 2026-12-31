import {
    Apple,
    Baby,
    Bath,
    Beef,
    Bolt,
    Box,
    Calendar,
    Candy,
    Carrot,
    Coffee,
    Cookie,
    Croissant,
    CupSoda,
    Dog,
    Drill,
    Droplets,
    Egg,
    Fish,
    Flower,
    Gift,
    Ham,
    Hammer,
    HeartPulse,
    Home,
    Layers,
    Leaf,
    ListChecks,
    type LucideIcon,
    Milk,
    Package,
    PaintRoller,
    Pill,
    Plug,
    Ruler,
    Shirt,
    ShoppingBag,
    ShoppingBasket,
    ShoppingCart,
    Shovel,
    Snowflake,
    Sparkles,
    SprayCan,
    Sprout,
    Star,
    StickyNote,
    Store,
    Tablets,
    Tag,
    Wheat,
    Wine,
    Wrench,
    Zap,
} from 'lucide-react';

import { appLocale } from './i18n';
import { LIST_ICON_DEFS } from './list-icons';
import { markChanged } from './live-sync';
import { xsrf } from './save';

// Global aisle icon pack: aisles are per-shop now (see the aisle editor), and each stores an icon
// SLUG from this set. The pack is the single source of truth mapping that slug to a lucide icon, and
// AISLE_ICON_KEYS is the palette the editor's icon picker offers.
export const AISLE_ICONS: Record<string, LucideIcon> = {
    basket: ShoppingBasket,
    carrot: Carrot,
    milk: Milk,
    croissant: Croissant,
    package: Package,
    'spray-can': SprayCan,
    snowflake: Snowflake,
    beef: Beef,
    'cup-soda': CupSoda,
    apple: Apple,
    fish: Fish,
    egg: Egg,
    wheat: Wheat,
    coffee: Coffee,
    wine: Wine,
    cookie: Cookie,
    candy: Candy,
    ham: Ham,
    wrench: Wrench,
    drill: Drill,
    hammer: Hammer,
    shovel: Shovel,
    sprout: Sprout,
    droplets: Droplets,
    zap: Zap,
    'paint-roller': PaintRoller,
    bolt: Bolt,
    ruler: Ruler,
    plug: Plug,
    pill: Pill,
    tablets: Tablets,
    baby: Baby,
    bath: Bath,
    sparkles: Sparkles,
    'heart-pulse': HeartPulse,
    shirt: Shirt,
    'shopping-bag': ShoppingBag,
    gift: Gift,
    flower: Flower,
    leaf: Leaf,
    dog: Dog,
    home: Home,
    star: Star,
    box: Box,
    tag: Tag,
};

export const aisleIcon = (slug: string): LucideIcon => AISLE_ICONS[slug] ?? ShoppingBasket;
export const AISLE_ICON_KEYS = Object.keys(AISLE_ICONS);

// A list's icon: the app's list icon pack (lib/list-icons), a cart when it has none of those. 'store' is an older slug
// some lists still carry. Lists have no colour of their own any more (design XpODZ): the tile is always the paper one.
export const listIcon = (slug: string): LucideIcon => (slug === 'store' ? Store : (LIST_ICON_DEFS.find((d) => d.key === slug)?.icon ?? ShoppingCart));

export type Aisle = { slug: string; name: string; icon: string };
export type Shop = { id: number; name: string; icon: string; logo: string | null; aliases: string[] };
export type ListRef = { id: number; name: string; icon: string; store: string | null; people: number[] | null }; // people: null = the family
export type Template = { key: string; label: string; names: string[] };
export type Sort = 'aisle' | 'az' | 'added';
export type Member = { id: number; name: string };
export type Item = {
    id: number;
    name: string;
    quantity: string | null;
    department: string;
    bought: boolean;
    note: string | null;
    assignedTo: number | null;
    dueDate: string | null; // Y-m-d; also puts the item in Home's Today / This week
    store: string | null; // its own shop; null = its list's, else any shop
    altStores: string[]; // also available at
    listId: number | null; // null = on no list
    listName: string | null;
    listStore: string | null;
};
/** What every Shopping page gets for the item sheet (ShoppingController::catalog). */
// What New item can ask besides the name, in the order it shows them (ShoppingSetting::ITEM_FIELDS on the server).
export const ITEM_FIELDS = [
    { key: 'quantity', icon: Package, label: 'shopping.quantity' },
    { key: 'store', icon: Store, label: 'shopping.where_to_buy' },
    { key: 'list', icon: ListChecks, label: 'lists.list_label' },
    { key: 'department', icon: Layers, label: 'shopping.department_label' },
    { key: 'due', icon: Calendar, label: 'shopping.needed_by' },
    { key: 'unit', icon: Ruler, label: 'shopping.unit' },
    { key: 'note', icon: StickyNote, label: 'lists.note_label' },
] as const;
export type ItemField = (typeof ITEM_FIELDS)[number]['key'];

export type Catalog = {
    lists: ListRef[];
    shops: Shop[];
    aisles: Record<string, Aisle[]>;
    defaultAisles: Aisle[];
    templates: Template[];
    defaults: { shop: string | null; sort: Sort; cleanAfterDays: number }; // 0 = auto-clean off
    hideBought: boolean;
    keepAwake: boolean;
    pinned: ItemField[]; // the fields New item shows up front (Shopping settings > Pinned fields)
    members: Member[];
};

export const aislesOf = (c: Catalog, shop: string | null): Aisle[] => (shop && c.aisles[shop]) || c.defaultAisles;
/** The shop an item is bought at: its own, else its list's; null = any shop. */
export const shopOf = (i: Item): string | null => i.store || i.listStore;
export const availableAt = (i: Item, shop: string): boolean => shopOf(i) === shop || i.altStores.includes(shop);

/** "Kaufland Militari" and "Kaufland": the same first word, or one name inside the other. For Merge into…. */
export function similarShop(a: string, b: string): boolean {
    const [x, y] = [normalizeItemName(a), normalizeItemName(b)];
    const [p, q] = [x.split(' ')[0], y.split(' ')[0]];
    return x.includes(y) || y.includes(x) || (p.length > 2 && p === q);
}

/** Items under their aisles, in walking order; one whose aisle this shop doesn't have goes under Other. */
export function groupByAisle<T extends { department: string }>(items: T[], aisles: Aisle[], otherName: string): { aisle: Aisle; items: T[] }[] {
    const other = aisles.find((a) => a.slug === 'other') ?? { slug: 'other', name: otherName, icon: 'basket' };
    const known = new Set(aisles.map((a) => a.slug));
    return [...aisles, ...(known.has('other') ? [] : [other])]
        .map((aisle) => ({ aisle, items: items.filter((i) => (known.has(i.department) ? i.department : 'other') === aisle.slug) }))
        .filter((g) => g.items.length > 0);
}

/** A JSON call that needs its answer (create a list or a shop, edit aisles); null when it was refused or offline. */
export async function callJson<T>(method: string, url: string, body?: object, signal?: AbortSignal): Promise<T | null> {
    try {
        const r = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-XSRF-TOKEN': xsrf() },
            credentials: 'same-origin',
            body: body ? JSON.stringify(body) : undefined,
            signal,
        });
        if (r.ok && method !== 'GET') markChanged();
        return r.ok ? ((await r.json()) as T) : null;
    } catch {
        return null;
    }
}

// Voice dictation language. The Web Speech API can't auto-detect the spoken language, so the user
// picks one on the module Settings page. Stored per-device (it's a mic/input preference), default
// the app's own language (it was Romanian for everyone until 2026-12-31). Shared here so both the Settings page and the voice screen agree on the key + options.
export const VOICE_LANGS = [
    { code: 'ro-RO', label: 'Română' },
    { code: 'en-US', label: 'English' },
    { code: 'de-DE', label: 'Deutsch' },
    { code: 'fr-FR', label: 'Français' },
    { code: 'nl-NL', label: 'Nederlands' },
    { code: 'sv-SE', label: 'Svenska' },
    { code: 'nb-NO', label: 'Norsk' },
    { code: 'pt-BR', label: 'Português (Brasil)' },
    { code: 'es-ES', label: 'Español' },
];
const VOICE_LANG_KEY = 'familywell:voiceLang';
export const getVoiceLang = (): string => {
    const own = VOICE_LANGS.find((l) => l.code.startsWith(appLocale()))?.code ?? 'en-US';
    try {
        return localStorage.getItem(VOICE_LANG_KEY) || own;
    } catch {
        return own; // storage blocked (private mode)
    }
};
export const setVoiceLang = (code: string): void => {
    try {
        localStorage.setItem(VOICE_LANG_KEY, code);
    } catch {
        /* private mode: fall back to session default */
    }
};

// "Bump" for the duplicate-item warning: the next quantity for an item already on the list. Leading
// number +1 ("2" -> "3", "1 gallon" -> "2 gallon"); empty means one, so it becomes "2"; free text with no
// leading number ("some") can't be bumped and returns null (the button is hidden).
export const bumpQuantity = (q: string | null | undefined): string | null => {
    const cur = (q ?? '').trim();
    if (cur === '') return '2';
    const m = /^(\d+)(.*)$/.exec(cur);
    return m ? String(Number(m[1]) + 1) + m[2] : null;
};

// Mirror of ShoppingItem::normalizeName (PHP): lower-case, whitespace collapsed, surrounding punctuation
// dropped. Used only to find the existing row the server's duplicate warning refers to (for "Bump").
export const normalizeItemName = (name: string): string =>
    name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '');
