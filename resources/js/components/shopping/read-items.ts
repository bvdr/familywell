import { downscale } from '@/components/add-just-say-it';
import { xsrf } from '@/lib/save';

/** An item read from speech, a photo or pasted lines. on_list: the server says it's already on the list. */
export type Parsed = { name: string; quantity: string; department: string; note: string; on_list?: boolean };

// Offline fallback (used only if the AI parse can't be reached): split a run-on list on commas,
// semicolons, newlines and conjunctions in the languages our users actually speak (en "and/then",
// ro "și/şi", es "y", de "und", it/pt "e"). No aisle guessing (all 'other'). It can't separate
// space-only lists ("milk eggs") the way the AI can, but it beats leaving the whole line as one item.
export const naiveParse = (text: string): Parsed[] =>
    text
        // Drop a leading command verb ("buy", "get", "cumpără", ...) so it isn't glued to the first item.
        .replace(/^\s*(buy|get|grab|need|cump[ăa]r[ăa]|ia)\b[:,]?\s*/i, '')
        .split(/[,;\n]|\band\b|\bthen\b|\bplus\b|&|\bși\b|\bşi\b|\by\b|\bund\b|\be\b/giu)
        .map((s) => s.replace(/^\s*(a few|some|a|an|the|ni[șs]te|un|o)\s+/i, '').trim())
        .filter(Boolean)
        .map((name) => ({ name, quantity: '', department: 'other', note: '' }));

const post = (url: string, body: object) =>
    fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf(), Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
    });

/** Split what was said or pasted into items. Always answers: the splitter above stands in when the server can't. */
export async function readText(text: string, from: 'voice' | 'paste', listId: number | null, store: string | null): Promise<Parsed[]> {
    try {
        // Relative URL (route(..., false)): a same-origin fetch must hit the exact origin the user is
        // on, or the session cookie isn't sent and the AI parse silently fails to the naive split.
        // Paste hits the always-available line splitter (AI-sorted when configured); voice hits the
        // AI-only parse, which 404s without a key and drops us to the naive split.
        const url = route(from === 'paste' ? 'shopping.items.paste' : 'shopping.items.parse', undefined, false);
        const res = await post(url, { [from === 'paste' ? 'text' : 'transcript']: text, list_id: listId, store });
        if (!res.ok) return naiveParse(text);
        // The server sends null for an empty quantity/note; Parsed (and the steppers) want strings.
        return ((await res.json()).items as Parsed[]).map((x) => ({ ...x, quantity: x.quantity ?? '', note: x.note ?? '' }));
    } catch {
        return naiveParse(text);
    }
}

/**
 * A photo of a list (paper, a recipe, a chat): the reader behind "Just say it" splits it into items. Hosted only, so the
 * camera shows only where that reader is set up. Their aisles are filled in when they're saved. `error`: a string key.
 */
export async function readPhoto(file: File): Promise<{ items: Parsed[]; error?: undefined } | { error: string; items?: undefined }> {
    try {
        const res = await post('/add/read', { text: '', images: [await downscale(file)], path: window.location.pathname });
        if (!res.ok) return { error: res.status === 409 ? 'shopping.photo_out_of_points' : 'shopping.photo_failed' };
        const cards = ((await res.json()).items ?? []) as { kind: string; fields: Record<string, { value: unknown }> }[];
        const items = cards
            .filter((c) => c.kind === 'shopping_item')
            .flatMap((c) => (Array.isArray(c.fields.items?.value) ? c.fields.items.value : []) as (string | { name?: string; quantity?: string })[])
            .map((x) => (typeof x === 'string' ? { name: x } : x))
            .filter((x) => x.name?.trim())
            .map((x) => ({ name: x.name!.trim(), quantity: x.quantity ?? '', department: 'other', note: '' }));
        return items.length ? { items } : { error: 'shopping.photo_nothing' };
    } catch {
        return { error: 'shopping.photo_failed' };
    }
}
