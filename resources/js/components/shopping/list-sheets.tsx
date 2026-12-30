import { router } from '@inertiajs/react';
import { Archive, ArchiveRestore, ArrowDownUp, Copy, Store, Timer, Trash2, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { iconName, IconSheet, NameField, SaveFailed, ShopPicker } from '@/components/shopping/shop-sheets';
import { AddRow, ChoiceSheet, Cta, DetailsToggle, PickRow, Sheet, SheetCard, SheetRow } from '@/components/shopping/ui';
import { useT } from '@/lib/i18n';
import { iconsFor } from '@/lib/list-icons';
import { callJson, listIcon, type Catalog, type ListRef, type Sort } from '@/lib/shopping';

/** null = the family's default (Shopping settings); cleanAfterDays 0 = never. */
export type ListPrefs = { icon: string; store: string | null; sort: Sort | null; cleanAfterDays: number | null };
export type EditableList = ListPrefs & { id: number; name: string; archived: boolean };
const DAYS = [1, 3, 7, 14, 30];

// The four rows New list (More details) and Edit list share, each opening its own picker. `strong`: values in ink, as
// Edit list draws them. `children`: extra under the Auto-clean choices.
function ListRows({
    name,
    prefs,
    onChange,
    catalog,
    strong,
    children,
}: {
    name: string;
    prefs: ListPrefs;
    onChange: (p: Partial<ListPrefs>) => void;
    catalog: Catalog;
    strong?: boolean;
    children?: React.ReactNode;
}) {
    const t = useT();
    const [sub, setSub] = useState<'icon' | 'shop' | 'sort' | 'clean' | null>(null);
    const close = () => setSub(null);
    const d = catalog.defaults;
    const sorts: Record<Sort, string> = { aisle: t('shopping.sort_aisle'), az: t('shopping.sort_az'), added: t('shopping.sort_added') };
    const days = (n: number) => (n ? t('shopping.n_days', { count: n }) : t('shopping.clean_off'));
    const clean = prefs.cleanAfterDays;
    return (
        <>
            <SheetCard className={strong ? 'rounded-[18px] font-medium [&>button]:min-h-[46px]' : undefined}>
                <SheetRow
                    icon={listIcon(prefs.icon)}
                    label={t('shopping.icon')}
                    value={iconName(t, prefs.icon)}
                    strong={strong}
                    onClick={() => setSub('icon')}
                />
                <SheetRow
                    icon={Store}
                    label={t('shopping.default_shop')}
                    value={prefs.store ?? t('shopping.none')}
                    strong={strong}
                    onClick={() => setSub('shop')}
                />
                <SheetRow
                    icon={ArrowDownUp}
                    label={t('shopping.sort_items')}
                    value={sorts[prefs.sort ?? d.sort]}
                    strong={strong}
                    onClick={() => setSub('sort')}
                />
                <SheetRow
                    icon={Timer}
                    label={t('shopping.auto_clean_short')}
                    value={
                        clean === null
                            ? t('shopping.default_value', { value: days(d.cleanAfterDays) })
                            : clean === 0
                              ? t('shopping.never')
                              : days(clean)
                    }
                    strong={strong}
                    onClick={() => setSub('clean')}
                />
            </SheetCard>
            <IconSheet open={sub === 'icon'} onClose={close} name={name} value={prefs.icon} onPick={(icon) => onChange({ icon })} />
            <ShopPicker
                open={sub === 'shop'}
                onClose={close}
                catalog={catalog}
                title={t('shopping.default_shop')}
                none={t('shopping.none')}
                help={t('shopping.list_shop_hint')}
                value={prefs.store}
                onPick={(store) => onChange({ store })}
            />
            <ChoiceSheet
                open={sub === 'sort'}
                onClose={close}
                title={t('shopping.sort_items')}
                value={prefs.sort ?? d.sort}
                options={(Object.keys(sorts) as Sort[]).map((value) => ({ value, label: sorts[value] }))}
                onPick={(sort) => onChange({ sort })}
            />
            <ChoiceSheet
                open={sub === 'clean'}
                onClose={close}
                title={t('shopping.auto_clean_short')}
                lead={t('shopping.clean_lead')}
                value={clean}
                options={[
                    {
                        value: null as number | null,
                        label: t('shopping.use_default'),
                        sub: t('shopping.from_settings', {
                            value: d.cleanAfterDays ? t('shopping.after_n_days', { count: d.cleanAfterDays }) : t('shopping.clean_off'),
                        }),
                    },
                    ...DAYS.filter((n) => n !== d.cleanAfterDays).map((n) => ({ value: n, label: t('shopping.after_n_days', { count: n }) })),
                    { value: 0, label: t('shopping.never'), sub: t('shopping.never_sub') },
                ]}
                onPick={(cleanAfterDays) => onChange({ cleanAfterDays })}
            >
                {children}
            </ChoiceSheet>
        </>
    );
}

// New list: just a name; the rest starts from the defaults under More details (skip it and nothing breaks).
export function NewListSheet({
    open,
    onClose,
    catalog,
    onCreated,
}: {
    open: boolean;
    onClose: () => void;
    catalog: Catalog;
    onCreated: (list: ListRef) => void;
}) {
    const t = useT();
    const nameRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState('');
    const fresh = (): ListPrefs => ({ icon: 'cart', store: catalog.defaults.shop, sort: null, cleanAfterDays: null });
    const [prefs, setPrefs] = useState<ListPrefs>(fresh);
    const [iconPicked, setIconPicked] = useState(false);
    const [details, setDetails] = useState(false);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!open) return;
        setName('');
        setPrefs(fresh());
        setIconPicked(false);
        setDetails(false);
        setFailed(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a reload of the defaults mustn't wipe what's typed
    }, [open]);
    // Until one is picked, the icon follows the name ("Camping trip" -> a tent), else the cart.
    const icon = iconPicked ? prefs.icon : (iconsFor(name)[0]?.key ?? 'cart');
    const create = async () => {
        if (!name.trim() || saving) return;
        setSaving(true);
        const r = await callJson<{ list: ListRef }>('POST', '/m/shopping/lists', {
            name: name.trim(),
            icon,
            store: prefs.store,
            sort: prefs.sort,
            clean_after_days: prefs.cleanAfterDays,
        });
        setSaving(false);
        setFailed(!r);
        if (!r) return;
        router.reload({ async: true }); // the list joins the picker and the Lists tab
        onClose();
        onCreated(r.list);
    };
    return (
        <Sheet
            open={open}
            onOpenChange={(o) => !o && onClose()}
            title={t('shopping.new_list')}
            autoFocusRef={nameRef}
            footer={
                <Cta onClick={() => void create()} disabled={!name.trim() || saving}>
                    {t('shopping.create_list')}
                </Cta>
            }
        >
            <div className="flex flex-col gap-[18px]">
                <NameField
                    inputRef={nameRef}
                    label={t('shopping.list_name')}
                    value={name}
                    onChange={setName}
                    onEnter={() => void create()}
                    maxLength={255}
                />
                {failed && <SaveFailed />}
                <DetailsToggle open={details} onToggle={() => setDetails(!details)} />
                {details && (
                    <ListRows
                        name={name}
                        prefs={{ ...prefs, icon }}
                        catalog={catalog}
                        onChange={(p) => {
                            if (p.icon) setIconPicked(true);
                            setPrefs((v) => ({ ...v, ...p }));
                        }}
                    />
                )}
            </div>
        </Sheet>
    );
}

// The item's List row: no list, one it can go on, or a new one, which is the only way the first list gets made.
export function ListPickSheet({
    open,
    onClose,
    catalog,
    value,
    onPick,
}: {
    open: boolean;
    onClose: () => void;
    catalog: Catalog;
    value: number | null;
    onPick: (list: ListRef | null) => void;
}) {
    const t = useT();
    const [creating, setCreating] = useState(false);
    const pick = (l: ListRef | null) => {
        onPick(l);
        onClose();
    };
    return (
        <>
            {/* New list takes the picker's place, so there's never a third sheet (and a third dim) on the pile. */}
            <Sheet open={open && !creating} onOpenChange={(o) => !o && onClose()} title={t('shopping.list_label')}>
                <div className="flex flex-col gap-[18px] pb-6">
                    <SheetCard>
                        <PickRow on={value === null} onClick={() => pick(null)} title={t('shopping.none')} />
                        {catalog.lists.map((l) => {
                            const Icon = listIcon(l.icon);
                            return (
                                <PickRow
                                    key={l.id}
                                    on={l.id === value}
                                    onClick={() => pick(l)}
                                    title={l.name}
                                    lead={
                                        <span className="bg-surface text-primary flex size-8 shrink-0 items-center justify-center rounded-[10px]">
                                            <Icon className="size-4" />
                                        </span>
                                    }
                                />
                            );
                        })}
                        <AddRow onClick={() => setCreating(true)}>{t('shopping.add_new_list')}</AddRow>
                    </SheetCard>
                    <p className="text-muted-foreground text-[13px] leading-[19px]">{t('shopping.list_help')}</p>
                </div>
            </Sheet>
            <NewListSheet open={creating} onClose={() => setCreating(false)} catalog={catalog} onCreated={pick} />
        </>
    );
}

// Edit list (S2b), the pencil on a list. Every row saves at once through `patch` (optimistic in the page); the name saves
// when the sheet closes. Who sees the list is the share button's job, so there's no row for it here.
export function EditListSheet({
    open,
    onClose,
    list,
    catalog,
    boughtCount,
    canDelete,
    patch,
}: {
    open: boolean;
    onClose: () => void;
    list: EditableList;
    catalog: Catalog;
    boughtCount: number;
    canDelete: boolean; // whoever made the list; the server refuses everyone else
    patch: (data: Record<string, unknown>, fields: Partial<EditableList>) => void;
}) {
    const t = useT();
    const [name, setName] = useState(list.name);
    useEffect(() => {
        if (open) setName(list.name);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a background reload mustn't overwrite what's typed
    }, [open]);
    const close = () => {
        const n = name.trim();
        if (n && n !== list.name) patch({ name: n }, { name: n });
        onClose();
    };
    const link = 'relative flex h-[33px] items-center before:absolute before:-inset-x-1 before:-inset-y-1 gap-1.5 text-sm font-semibold';
    return (
        <Sheet
            open={open}
            onOpenChange={(o) => !o && close()}
            title={t('shopping.edit_list')}
            compact
            // This one is a white sheet with 46px rows, softer labels and a slightly smaller button.
            className="bg-surface-card max-md:[&>div:nth-child(4)]:bg-surface-card [&_label>span]:text-primary/90 [&_button>svg+span]:text-primary/90 max-md:[--sheet-foot:30px] [&_h2]:tracking-[-0.6px] [&_input]:text-base [&_input]:font-medium [&_label]:gap-2 max-md:[&>div:nth-child(1)]:mt-2.5 max-md:[&>div:nth-child(2)]:my-[18px]"
            footer={
                <Cta className="h-[52px] text-base" onClick={close}>
                    {t('common.done')}
                </Cta>
            }
        >
            <div className="flex flex-col gap-4">
                <NameField label={t('shopping.name_label')} value={name} onChange={setName} onEnter={close} maxLength={255} />
                <ListRows
                    name={name}
                    prefs={list}
                    catalog={catalog}
                    strong
                    onChange={(p) => {
                        const { cleanAfterDays, ...rest } = p;
                        patch('cleanAfterDays' in p ? { ...rest, clean_after_days: cleanAfterDays } : rest, p);
                    }}
                >
                    {boughtCount > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                router.post(route('shopping.lists.clear-bought', list.id), {}, { preserveScroll: true });
                                close();
                            }}
                            className="bg-surface-card text-primary flex min-h-12 items-center justify-center gap-2 rounded-2xl border text-base font-semibold"
                        >
                            <WandSparkles className="size-4" /> {t('shopping.clear_bought_now', { count: boughtCount })}
                        </button>
                    )}
                </ListRows>
                <div className="flex flex-wrap items-center gap-x-4">
                    <button type="button" onClick={() => router.post(route('shopping.lists.duplicate', list.id))} className={`text-primary ${link}`}>
                        <Copy className="size-4" /> {t('shopping.duplicate')}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            patch({ archived: !list.archived }, { archived: !list.archived });
                            close();
                        }}
                        className={`text-primary ${link}`}
                    >
                        {list.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                        {t(list.archived ? 'shopping.restore' : 'shopping.archive')}
                    </button>
                    {canDelete && (
                        <button
                            type="button"
                            onClick={() => confirm(t('shopping.confirm_delete_list')) && router.delete(route('shopping.lists.destroy', list.id))}
                            className={`text-destructive ml-auto ${link}`}
                        >
                            <Trash2 className="size-4" /> {t('common.delete')}
                        </button>
                    )}
                </div>
            </div>
        </Sheet>
    );
}
