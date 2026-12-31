import { router, usePage } from '@inertiajs/react';
import {
    Calendar,
    ChevronRight,
    ChevronsUpDown,
    Layers,
    ListChecks,
    Merge,
    Package,
    Ruler,
    Sparkles,
    StickyNote,
    Store,
    Trash2,
    UserRound,
    X,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import { DuplicateWarning } from '@/components/duplicate-warning';
import { ListPickSheet } from '@/components/list-sheets';
import { ChoiceSheet, Cta, DetailsToggle, EYEBROW_SM, NameField, Sheet, SheetCard, SheetRow } from '@/components/module-ui';
import { HeardItems, stepped, Stepper, type HeardRow } from '@/components/shopping/heard-items';
import { ItemField, type Heard } from '@/components/shopping/item-field';
import { type ItemsApi } from '@/components/shopping/items';
import { shoppingKind } from '@/components/shopping/list-kind';
import { ShopPicker } from '@/components/shopping/shop-sheets';
import { Button } from '@/components/ui/button';
import { appLocale, useT, type TFn } from '@/lib/i18n';
import {
    aisleIcon,
    aislesOf,
    bumpQuantity,
    ITEM_FIELDS,
    normalizeItemName,
    shopOf,
    type Catalog,
    type Item,
    type ItemField as ItemFieldKey,
    type ListRef,
} from '@/lib/shopping';
import { newClientKey, send } from '@/lib/shopping-outbox';
import { guessUnit, splitQuantity, UNITS } from '@/lib/shopping-units';
import { cn } from '@/lib/utils';

/** What the sheet is open on: a new item (with the list / shop of the page it was opened from), or an existing one. */
export type ItemTarget = { item: Item } | { listId?: number | null; store?: string | null };

type Draft = {
    name: string;
    n: number | null; // null: the quantity is words only ("a few")
    unit: string; // a UNITS key, or whatever words were there
    store: string | null;
    listId: number | null;
    department: string | null; // null = Auto
    due: string;
    note: string;
    assignedTo: number | null;
};

const isUnit = (u: string) => (UNITS as readonly string[]).includes(u);
const unitText = (t: TFn, unit: string, n: number) => (isUnit(unit) ? t(`shopping.unit_${unit}`, { count: n }) : unit);
// "bags" back to 'bag', in any of the word's plural forms, so the unit chip shows the choice it was saved from.
const unitKey = (t: TFn, words: string) =>
    UNITS.find((u) => [1, 2, 20].some((n) => t(`shopping.unit_${u}`, { count: n }).toLocaleLowerCase() === words.toLocaleLowerCase())) ?? words;
const quantityOf = (t: TFn, d: Draft) => (d.n === null ? d.unit : [d.n, unitText(t, d.unit, d.n)].filter(Boolean).join(' '));

// "500" alone means something else than "500 g", so a measure stays with its number where other units are dropped.
const MEASURES = ['kg', 'g', 'l', 'ml'];
const capital = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

// New item / Edit item (design x9thzX, D7iYJ): a name, and the family's pinned fields (how many, where and the list to
// start with); the rest under More details. No list needed. The name can be typed, said or photographed (ItemField); more
// than one thing at once becomes a row each (HeardItems), with one shop and list for all of them.
// List and Where to buy open their own sheets on top, which is also where the first list and the first shop are made.
// A new item saves with the button; an existing one saves whatever changed when the sheet closes, however it closes.
export function ItemSheet({
    target,
    onClose,
    catalog,
    api,
    onPasteLines,
}: {
    target: ItemTarget | null;
    onClose: () => void;
    catalog: Catalog;
    api: ItemsApi;
    onPasteLines?: (text: string) => void; // several lines pasted into the name: read them as a list instead
}) {
    const t = useT();
    const nameRef = useRef<HTMLInputElement>(null);
    const editing = target && 'item' in target ? target.item : null;
    const blank: Draft = {
        name: '',
        n: 1,
        unit: '',
        store: null,
        listId: null,
        department: null,
        due: '',
        note: '',
        assignedTo: null,
    };
    const [draft, setDraft] = useState<Draft>(blank);
    const [unitPicked, setUnitPicked] = useState(false); // until then the unit follows the name
    const [quantityTouched, setQuantityTouched] = useState(false); // an untouched "a few" is never rewritten
    const [details, setDetails] = useState(false);
    const [sub, setSub] = useState<'shop' | 'list' | 'department' | 'who' | null>(null);
    const [newList, setNewList] = useState<ListRef | null>(null); // made in this sheet; the page's own list of them follows
    const [adding, setAdding] = useState(false);
    const [busy, setBusy] = useState(false); // listening, or reading what came in
    const [heard, setHeard] = useState<{ rows: HeardRow[]; said: string | null } | null>(null); // several at once
    const photos = !!usePage<{ aiAdd?: boolean }>().props.aiAdd;
    const [warning, setWarning] = useState<string | null>(null);
    const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

    useEffect(() => {
        if (!target) return;
        setWarning(null);
        setSub(null);
        setNewList(null);
        setHeard(null);
        setBusy(false);
        setQuantityTouched(false);
        if ('item' in target) {
            const i = target.item;
            const q = splitQuantity(i.quantity);
            setDraft({
                name: i.name,
                n: q.n,
                unit: unitKey(t, q.unit),
                store: i.store,
                listId: i.listId,
                department: i.department,
                due: i.dueDate ?? '',
                note: i.note ?? '',
                assignedTo: i.assignedTo,
            });
            setUnitPicked(true);
            setDetails(true);
        } else {
            setDraft({ ...blank, listId: target.listId ?? null, store: target.store ?? null });
            setUnitPicked(false);
            setDetails(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens on something else
    }, [target]);
    useEffect(() => setWarning(null), [draft.name, draft.listId]);

    const unit = unitPicked ? draft.unit : (guessUnit(draft.name) ?? '');
    const quantity = quantityOf(t, { ...draft, unit });
    const lists = newList && !catalog.lists.some((l) => l.id === newList.id) ? [newList, ...catalog.lists] : catalog.lists;
    const list = lists.find((l) => l.id === draft.listId) ?? null;
    const shop = draft.store ?? list?.store ?? null; // the list's default shop counts until the item has its own
    const aisles = aislesOf(catalog, shop);
    // A list shared with some people: only they can be asked to get something on it.
    const people = catalog.members.filter((m) => !list?.people || list.people.includes(m.id));

    const close = () => {
        if (editing) commit(editing);
        onClose();
    };
    // Send only what changed, so an edit never undoes what someone else changed meanwhile.
    const commit = (i: Item) => {
        const payload: Record<string, unknown> = {};
        const fields: Partial<Item> = {};
        const put = <K extends keyof Item>(key: string, field: K, value: Item[K]) => {
            if (value === i[field]) return;
            payload[key] = value;
            fields[field] = value;
        };
        if (draft.name.trim()) put('name', 'name', draft.name.trim());
        if (quantityTouched) put('quantity', 'quantity', quantity || null);
        put('store', 'store', draft.store);
        put('department', 'department', draft.department ?? 'other');
        put('due_date', 'dueDate', draft.due || null);
        put('note', 'note', draft.note.trim() || null);
        put('assigned_to', 'assignedTo', draft.assignedTo);
        put('list_id', 'listId', draft.listId);
        if ('listId' in fields) Object.assign(fields, { listName: list?.name ?? null, listStore: list?.store ?? null });
        if (Object.keys(payload).length) api.saveItem(i.id, payload, fields);
    };
    const add = (addAnyway = false) => {
        const name = draft.name.trim();
        if (!name || adding) return;
        setAdding(true);
        const key = newClientKey();
        const data = {
            name,
            quantity: quantity || null,
            store: draft.store,
            list_id: draft.listId,
            department: draft.department, // null: the server remembers or guesses the aisle
            due_date: draft.due || null,
            note: draft.note.trim() || null,
            assigned_to: draft.assignedTo,
            add_anyway: addAnyway,
            client_key: key,
        };
        send(
            { kind: 'add', key, method: 'post', url: route('shopping.items.add'), data, page: window.location.pathname, name },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: onClose,
                onQueued: onClose,
                onError: (errors) => setWarning(errors.add_anyway ?? Object.values(errors)[0] ?? null),
                onFinish: () => setAdding(false),
            },
        );
    };
    const onList = (name: string) =>
        api.items.some((i) => !api.isBought(i) && i.listId === draft.listId && normalizeItemName(i.name) === normalizeItemName(name));
    const onHeard = ({ items, said }: Heard) => {
        const rows = items.map((x) => {
            const q = splitQuantity(x.quantity);
            const unit = unitKey(t, q.unit);
            return {
                name: capital(x.name),
                n: q.n,
                words: q.n === null ? q.unit : '',
                measure: q.n !== null && MEASURES.includes(unit) ? unit : '',
                unit,
                department: x.department,
                note: x.note,
            };
        });
        if (rows.length > 1) return setHeard({ rows, said });
        // One thing: it fills this item in, to check and add.
        const one = rows[0];
        if (!one) return set({ name: capital((said ?? '').slice(0, 255)) });
        set({ name: one.name, ...(one.note ? { note: one.note } : {}), ...(items[0].quantity ? { n: one.n, unit: one.unit } : {}) });
        if (items[0].quantity && one.unit) setUnitPicked(true);
    };
    const named = heard?.rows.filter((r) => r.name.trim()) ?? [];
    const addHeard = () => {
        if (!named.length || adding) return;
        setAdding(true);
        router.post(
            route('shopping.items.add-many'),
            {
                items: named.map((r) => ({
                    name: r.name.trim(),
                    quantity: r.n === null ? r.words : [r.n, r.measure].filter(Boolean).join(' '),
                    department: r.department,
                    note: r.note,
                })),
                list_id: draft.listId,
                store: draft.store,
            },
            { preserveScroll: true, preserveState: true, onSuccess: onClose, onFinish: () => setAdding(false) },
        );
    };
    // "Bump to 3" on the one that's already there, when this page can see it and its quantity starts with a number.
    const dup = warning
        ? api.items.find((i) => !api.isBought(i) && i.listId === draft.listId && normalizeItemName(i.name) === normalizeItemName(draft.name))
        : undefined;
    const bumped = dup ? bumpQuantity(dup.quantity) : null;
    const step = (by: number) => {
        setQuantityTouched(true);
        set({ n: stepped(draft.n, by) });
    };
    const dueText = draft.due
        ? new Date(`${draft.due}T12:00`).toLocaleDateString(appLocale(), { weekday: 'short', month: 'short', day: 'numeric' })
        : t('lists.none');

    const rows: Record<ItemFieldKey, ReactNode> = {
        quantity: (
            <SheetRow icon={Package} label={t('shopping.quantity')}>
                <Stepper n={draft.n} onStep={step} className="-mr-2 ml-auto" />
            </SheetRow>
        ),
        store: (
            <SheetRow icon={Store} label={t('shopping.where_to_buy')} value={shop ?? t('shopping.any_shop')} strong onClick={() => setSub('shop')} />
        ),
        list: (
            <SheetRow
                icon={ListChecks}
                label={t('lists.list_label')}
                value={list?.name ?? t('lists.none')}
                strong={!!list}
                onClick={() => setSub('list')}
            />
        ),
        department: (
            <SheetRow
                icon={Layers}
                label={t('shopping.department_label')}
                value={draft.department ? (aisles.find((a) => a.slug === draft.department)?.name ?? t('shopping.other')) : t('shopping.auto')}
                onClick={() => setSub('department')}
            />
        ),
        // The phone's own date picker and select, laid invisibly over the row's value.
        due: (
            <SheetRow icon={Calendar} label={t('shopping.needed_by')}>
                <span className="text-muted-foreground ml-auto truncate text-[15px]">{dueText}</span>
                {!draft.due && <ChevronRight className="text-muted-foreground size-4 shrink-0" />}
                <input
                    type="date"
                    value={draft.due}
                    onChange={(e) => set({ due: e.target.value })}
                    onClick={(e) => e.currentTarget.showPicker?.()}
                    aria-label={t('shopping.needed_by')}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
                {draft.due && (
                    <button
                        type="button"
                        onClick={() => set({ due: '' })}
                        aria-label={t('lists.clear')}
                        className="bg-surface text-primary relative flex size-8 shrink-0 items-center justify-center rounded-full"
                    >
                        <X className="size-4" />
                    </button>
                )}
            </SheetRow>
        ),
        unit: (
            <SheetRow icon={Ruler} label={t('shopping.unit')}>
                <span className="bg-border text-primary relative ml-auto flex h-[31px] min-w-0 items-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold">
                    {!unitPicked && unit && <Sparkles className="text-muted-foreground size-[13px] shrink-0" />}
                    <span className="truncate first-letter:uppercase">{unit ? unitText(t, unit, 1) : t('lists.none')}</span>
                    <ChevronsUpDown className="text-muted-foreground size-3.5 shrink-0" />
                    <select
                        value={unit}
                        onChange={(e) => {
                            setUnitPicked(true);
                            setQuantityTouched(true);
                            set({ unit: e.target.value, n: draft.n ?? 1 });
                        }}
                        aria-label={t('shopping.unit')}
                        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                    >
                        <option value="">{t('lists.none')}</option>
                        {/* Words someone typed or said ("gallon") stay a choice of their own. */}
                        {unit && !isUnit(unit) && <option value={unit}>{unit}</option>}
                        {UNITS.map((u) => (
                            <option key={u} value={u}>
                                {unitText(t, u, 1)}
                            </option>
                        ))}
                    </select>
                </span>
            </SheetRow>
        ),
        note: (
            <label className="flex min-h-14 items-center gap-3 px-4">
                <StickyNote className="text-muted-foreground size-[18px] shrink-0" />
                <input
                    value={draft.note}
                    onChange={(e) => set({ note: e.target.value })}
                    maxLength={255}
                    placeholder={t('shopping.note_hint')}
                    aria-label={t('lists.note_label')}
                    className="text-primary placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[15px]"
                />
            </label>
        ),
    };
    // Pinned fields (Shopping settings) show right away, the others under More details; both keep the same order.
    const field = (f: { key: ItemFieldKey }) => <Fragment key={f.key}>{rows[f.key]}</Fragment>;
    const front = ITEM_FIELDS.filter((f) => catalog.pinned.includes(f.key));
    const under = ITEM_FIELDS.filter((f) => !catalog.pinned.includes(f.key));
    const hasWho = editing !== null && people.length > 1;

    const nameField = {
        inputRef: nameRef,
        value: draft.name,
        onChange: (name: string) => set({ name }),
        onEnter: () => (editing ? close() : add()),
        maxLength: 255,
        onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => {
            const text = e.clipboardData.getData('text');
            if (!onPasteLines || editing || text.trim().split('\n').length < 2) return;
            e.preventDefault();
            onPasteLines(text);
        },
    };
    return (
        <>
            <Sheet
                open={target !== null}
                onOpenChange={(o) => !o && close()}
                title={
                    heard
                        ? t(heard.said ? 'shopping.n_heard' : 'shopping.n_found', { count: heard.rows.length })
                        : t(editing ? 'shopping.edit_item' : 'shopping.new_item')
                }
                viewKey={heard ? 'heard' : 'item'}
                autoFocusRef={editing ? undefined : nameRef}
                footer={
                    heard ? (
                        <Cta onClick={addHeard} disabled={!named.length || adding}>
                            {t('shopping.add_n', { count: named.length })}
                        </Cta>
                    ) : warning && !editing ? (
                        <DuplicateWarning message={warning}>
                            <Button size="sm" disabled={adding} onClick={() => add(true)}>
                                {t('lists.add_anyway')}
                            </Button>
                            {dup && bumped !== null && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        api.saveItem(dup.id, { quantity: bumped }, { quantity: bumped });
                                        onClose();
                                    }}
                                >
                                    {t('shopping.bump_to', { n: bumped })}
                                </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={onClose}>
                                {t('common.cancel')}
                            </Button>
                        </DuplicateWarning>
                    ) : editing ? (
                        <Cta onClick={close}>{t('common.done')}</Cta>
                    ) : (
                        // The button names the list it goes on.
                        <Cta onClick={() => add()} disabled={!draft.name.trim() || adding || busy}>
                            {list ? t('shopping.add_to', { list: list.name }) : t('shopping.add_item')}
                        </Cta>
                    )
                }
            >
                {heard ? (
                    <div className="flex flex-col gap-[18px] max-md:pb-[19px]">
                        <div className="flex flex-col gap-2.5">
                            {heard.said && (
                                <>
                                    <p className="text-primary text-[13px] leading-4 font-semibold">{t('shopping.you_said')}</p>
                                    <p className="text-muted-foreground text-sm italic">“{heard.said}”</p>
                                </>
                            )}
                            <HeardItems
                                rows={heard.rows.map((r) => ({
                                    ...r,
                                    dup: onList(r.name)
                                        ? t(list ? 'shopping.already_on_list' : 'shopping.already_in_items', { name: r.name })
                                        : undefined,
                                }))}
                                // The last one removed: back to an empty New item.
                                onChange={(rows) => setHeard(rows.length ? { ...heard, rows } : null)}
                            />
                        </div>
                        <h3 className={EYEBROW_SM}>{t('shopping.for_all_n', { count: heard.rows.length })}</h3>
                        <SheetCard>
                            {rows.store}
                            {rows.list}
                        </SheetCard>
                        {heard.said && (
                            <button
                                type="button"
                                onClick={() => {
                                    set({ name: capital(heard.said!.slice(0, 255)) });
                                    setHeard(null);
                                }}
                                className="text-muted-foreground relative flex h-[25px] items-center gap-2 self-start px-1 text-sm font-semibold before:absolute before:-inset-x-2 before:-inset-y-2.5"
                            >
                                <Merge className="size-4" /> {t('shopping.keep_as_one')}
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        {/* The design leaves more air before the button here than on the other sheets. */}
                        <div className={cn('flex flex-col gap-[18px]', !editing && 'max-md:pb-[19px]')}>
                            {editing ? (
                                <NameField {...nameField} label={t('shopping.item_label')} />
                            ) : (
                                <ItemField {...nameField} photos={photos} listId={draft.listId} store={shop} onHeard={onHeard} onBusy={setBusy} />
                            )}
                            <div inert={busy} className={cn('flex flex-col gap-[18px] transition-opacity', busy && 'opacity-35')}>
                                {front.length > 0 && <SheetCard>{front.map(field)}</SheetCard>}
                                {(under.length > 0 || hasWho) && <DetailsToggle open={details} onToggle={() => setDetails(!details)} />}
                                {details && (under.length > 0 || hasWho) && (
                                    <SheetCard>
                                        {under.map(field)}
                                        {/* Who gets it: only when editing (the design's New item has no such row), where the face on the
                                row comes from. */}
                                        {hasWho && (
                                            <SheetRow
                                                icon={UserRound}
                                                label={t('shopping.for_label')}
                                                value={people.find((m) => m.id === draft.assignedTo)?.name ?? t('lists.anyone')}
                                                onClick={() => setSub('who')}
                                            />
                                        )}
                                    </SheetCard>
                                )}
                            </div>
                            {editing && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        api.remove(editing.id);
                                        onClose();
                                    }}
                                    className="text-destructive flex min-h-11 items-center gap-2 self-center text-sm font-semibold"
                                >
                                    <Trash2 className="size-4" /> {t('shopping.delete_item')}
                                </button>
                            )}
                        </div>
                    </>
                )}
            </Sheet>
            <ShopPicker open={sub === 'shop'} onClose={() => setSub(null)} catalog={catalog} value={shop} onPick={(store) => set({ store })} />
            <ListPickSheet
                open={sub === 'list'}
                onClose={() => setSub(null)}
                kind={shoppingKind(catalog)}
                lists={lists}
                value={draft.listId}
                onPick={(l) => {
                    if (l) setNewList(l);
                    // Someone who can't see the new list can't be the one to get it.
                    const keep = !l?.people || draft.assignedTo === null || l.people.includes(draft.assignedTo);
                    set({ listId: l?.id ?? null, ...(keep ? {} : { assignedTo: null }) });
                }}
            />
            <ChoiceSheet
                open={sub === 'department'}
                onClose={() => setSub(null)}
                title={t('shopping.department_label')}
                value={draft.department}
                options={[
                    ...(editing ? [] : [{ value: null as string | null, label: t('shopping.auto'), sub: t('shopping.auto_sub') }]),
                    ...aisles.map((a) => {
                        const Icon = aisleIcon(a.icon);
                        return { value: a.slug, label: a.name, lead: <Icon className="text-primary size-5 shrink-0" /> };
                    }),
                ]}
                onPick={(department) => set({ department })}
            />
            <ChoiceSheet
                open={sub === 'who'}
                onClose={() => setSub(null)}
                title={t('shopping.for_label')}
                value={draft.assignedTo}
                options={[{ value: null as number | null, label: t('lists.anyone') }, ...people.map((m) => ({ value: m.id, label: m.name }))]}
                onPick={(assignedTo) => set({ assignedTo })}
            />
        </>
    );
}

/** The line under an item on the Items tab: its list, else its shop. */
export const listOrShop = (i: Item) => i.listName ?? shopOf(i) ?? '';
