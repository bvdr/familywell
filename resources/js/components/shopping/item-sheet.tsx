import {
    Calendar,
    ChevronRight,
    ChevronsUpDown,
    Layers,
    ListChecks,
    Minus,
    Package,
    Plus,
    Ruler,
    Sparkles,
    StickyNote,
    Store,
    Trash2,
    UserRound,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { DuplicateWarning } from '@/components/duplicate-warning';
import { ListPickSheet } from '@/components/list-sheets';
import { ChoiceSheet, Cta, DetailsToggle, NameField, Sheet, SheetCard, SheetRow } from '@/components/module-ui';
import { type ItemsApi } from '@/components/shopping/items';
import { shoppingKind } from '@/components/shopping/list-kind';
import { ShopPicker } from '@/components/shopping/shop-sheets';
import { Button } from '@/components/ui/button';
import { appLocale, useT, type TFn } from '@/lib/i18n';
import { aisleIcon, aislesOf, bumpQuantity, normalizeItemName, shopOf, type Catalog, type Item, type ListRef } from '@/lib/shopping';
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

// New item / Edit item (design x9thzX, D7iYJ): a name, how many and where; the rest under More details. No list needed.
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
    const [warning, setWarning] = useState<string | null>(null);
    const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

    useEffect(() => {
        if (!target) return;
        setWarning(null);
        setSub(null);
        setNewList(null);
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
    // "Bump to 3" on the one that's already there, when this page can see it and its quantity starts with a number.
    const dup = warning
        ? api.items.find((i) => !api.isBought(i) && i.listId === draft.listId && normalizeItemName(i.name) === normalizeItemName(draft.name))
        : undefined;
    const bumped = dup ? bumpQuantity(dup.quantity) : null;
    const step = (by: number) => {
        setQuantityTouched(true);
        set({ n: Math.max(1, Math.floor(draft.n ?? 1) + by) });
    };
    const dueText = draft.due
        ? new Date(`${draft.due}T12:00`).toLocaleDateString(appLocale(), { weekday: 'short', month: 'short', day: 'numeric' })
        : t('lists.none');

    return (
        <>
            <Sheet
                open={target !== null}
                onOpenChange={(o) => !o && close()}
                title={t(editing ? 'shopping.edit_item' : 'shopping.new_item')}
                autoFocusRef={editing ? undefined : nameRef}
                footer={
                    warning && !editing ? (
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
                        <Cta onClick={() => add()} disabled={!draft.name.trim() || adding}>
                            {list ? t('shopping.add_to', { list: list.name }) : t('shopping.add_item')}
                        </Cta>
                    )
                }
            >
                {/* The design leaves more air before the button here than on the other sheets, most with the details closed. */}
                <div className={cn('flex flex-col gap-[18px]', !editing && (details ? 'max-md:pb-[19px]' : 'max-md:pb-12'))}>
                    <NameField
                        inputRef={nameRef}
                        label={t('shopping.item_label')}
                        value={draft.name}
                        onChange={(name) => set({ name })}
                        onEnter={() => (editing ? close() : add())}
                        maxLength={255}
                        onPaste={(e) => {
                            const text = e.clipboardData.getData('text');
                            if (!onPasteLines || editing || text.trim().split('\n').length < 2) return;
                            e.preventDefault();
                            onPasteLines(text);
                        }}
                    />
                    <SheetCard>
                        <SheetRow icon={Package} label={t('shopping.quantity')}>
                            <span className="bg-border -mr-2 ml-auto flex shrink-0 items-center rounded-full p-[3px]">
                                <button
                                    type="button"
                                    onClick={() => step(-1)}
                                    aria-label={t('shopping.decrease')}
                                    className="bg-surface-card text-primary flex size-9 items-center justify-center rounded-full"
                                >
                                    <Minus className="size-[18px]" />
                                </button>
                                <span aria-live="polite" className="text-primary min-w-10 px-1.5 text-center text-[17px] font-bold tabular-nums">
                                    {draft.n ?? '–'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => step(1)}
                                    aria-label={t('shopping.increase')}
                                    className="bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground flex size-9 items-center justify-center rounded-full border"
                                >
                                    <Plus className="size-[18px]" />
                                </button>
                            </span>
                        </SheetRow>
                        <SheetRow
                            icon={Store}
                            label={t('shopping.where_to_buy')}
                            value={shop ?? t('shopping.any_shop')}
                            strong
                            onClick={() => setSub('shop')}
                        />
                    </SheetCard>
                    <DetailsToggle open={details} onToggle={() => setDetails(!details)} />
                    {details && (
                        <SheetCard>
                            <SheetRow
                                icon={ListChecks}
                                label={t('lists.list_label')}
                                value={list?.name ?? t('lists.none')}
                                strong={!!list}
                                onClick={() => setSub('list')}
                            />
                            <SheetRow
                                icon={Layers}
                                label={t('shopping.department_label')}
                                value={
                                    draft.department
                                        ? (aisles.find((a) => a.slug === draft.department)?.name ?? t('shopping.other'))
                                        : t('shopping.auto')
                                }
                                onClick={() => setSub('department')}
                            />
                            {/* The phone's own date picker and select, laid invisibly over the row's value. */}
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
                            {/* Who gets it: only when editing (the design's New item has no such row), where the face on the
                                row comes from. */}
                            {editing && people.length > 1 && (
                                <SheetRow
                                    icon={UserRound}
                                    label={t('shopping.for_label')}
                                    value={people.find((m) => m.id === draft.assignedTo)?.name ?? t('lists.anyone')}
                                    onClick={() => setSub('who')}
                                />
                            )}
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
                        </SheetCard>
                    )}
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
