import { Link, router } from '@inertiajs/react';
import { Archive, ArchiveRestore, ArrowDownUp, Copy, Timer, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { IconBrowser } from '@/components/list-picker';
import {
    AddRow,
    CARD,
    ChoiceSheet,
    Cta,
    DetailsToggle,
    IconTile,
    NameField,
    PickRow,
    SaveFailed,
    Sheet,
    SheetCard,
    SheetRow,
} from '@/components/module-ui';
import { useOptimistic } from '@/hooks/use-optimistic';
import { appLocale, useT, type TFn } from '@/lib/i18n';
import { iconsFor } from '@/lib/list-icons';
import { save } from '@/lib/save';
import { callJson } from '@/lib/shopping';

// The list sheets Shopping and Tasks share: pick a list, New list, Edit list. They differ in one row (a shopping list has
// a default shop, a task list has who sees it), their sorts and their words; that's what a ListKind says.

/** null = the family's default (the module's settings); cleanAfterDays 0 = never. */
export type ListPrefs = { icon: string; sort: string | null; cleanAfterDays: number | null; store?: string | null; visibility?: string };
export type EditableList = ListPrefs & { id: number; name: string; archived: boolean };
type BaseRef = { id: number; name: string; icon: string };
type OnPrefs = (p: Partial<ListPrefs>) => void;
export type ListKind = {
    ns: 'shopping' | 'tasks'; // whose words and routes
    icon: string; // a new list's, until its name or the person says otherwise
    tile: (slug: string) => LucideIcon;
    sorts: string[];
    defaults: { sort: string; cleanAfterDays: number };
    fresh: Partial<ListPrefs>; // what the extra row starts from
    extra: (prefs: ListPrefs, onChange: OnPrefs, strong?: boolean) => ReactNode; // its row, with the sheet it opens
};

const DAYS = [1, 3, 7, 14, 30];
const SORT_LABEL: Record<string, string> = {
    aisle: 'shopping.sort_aisle',
    date: 'tasks.sort_date',
    az: 'lists.sort_az',
    added: 'lists.sort_added',
};
export const sortLabel = (t: TFn, sort: string) => t(SORT_LABEL[sort] ?? 'lists.sort_added');

/** The icon's name in a row ("Cart"), for the ones lists and shops mostly have; the row's own icon shows any other. */
const NAMED = ['cart', 'basket', 'store', 'shop', 'tent', 'campfire', 'pill', 'utensils', 'gift', 'party', 'home', 'tools', 'list'];
export const iconName = (t: TFn, icon: string) => (NAMED.includes(icon) ? t(`lists.icon_name_${icon}`) : t('lists.change'));

/** Every icon, by word or category; one tap picks it. */
export function IconSheet({
    open,
    onClose,
    name,
    value,
    onPick,
}: {
    open: boolean;
    onClose: () => void;
    name: string;
    value: string;
    onPick: (k: string) => void;
}) {
    const t = useT();
    return (
        <Sheet open={open} onOpenChange={(o) => !o && onClose()} title={t('lists.icon')}>
            <div className="pb-4">
                <IconBrowser
                    name={name}
                    value={value}
                    onPick={(k) => {
                        onPick(k);
                        onClose();
                    }}
                />
            </div>
        </Sheet>
    );
}

// The four rows New list (More details) and Edit list share, each opening its own picker. `strong`: values in ink, as
// Edit list draws them. `children`: extra under the Auto-clean choices.
function ListRows({
    kind,
    name,
    prefs,
    onChange,
    strong,
    children,
}: {
    kind: ListKind;
    name: string;
    prefs: ListPrefs;
    onChange: OnPrefs;
    strong?: boolean;
    children?: ReactNode;
}) {
    const t = useT();
    const [sub, setSub] = useState<'icon' | 'sort' | 'clean' | null>(null);
    const close = () => setSub(null);
    const { ns, defaults: d } = kind;
    const days = (n: number) => (n ? t('lists.n_days', { count: n }) : t('lists.clean_off'));
    const clean = prefs.cleanAfterDays;
    return (
        <>
            <SheetCard className={strong ? 'rounded-[18px] font-medium [&>button]:min-h-[46px]' : undefined}>
                <SheetRow
                    icon={kind.tile(prefs.icon)}
                    label={t('lists.icon')}
                    value={iconName(t, prefs.icon)}
                    strong={strong}
                    onClick={() => setSub('icon')}
                />
                {kind.extra(prefs, onChange, strong)}
                <SheetRow
                    icon={ArrowDownUp}
                    label={t(`${ns}.sort_items`)}
                    value={sortLabel(t, prefs.sort ?? d.sort)}
                    strong={strong}
                    onClick={() => setSub('sort')}
                />
                <SheetRow
                    icon={Timer}
                    label={t('lists.auto_clean_short')}
                    value={
                        clean === null ? t('lists.default_value', { value: days(d.cleanAfterDays) }) : clean === 0 ? t('lists.never') : days(clean)
                    }
                    strong={strong}
                    onClick={() => setSub('clean')}
                />
            </SheetCard>
            <IconSheet open={sub === 'icon'} onClose={close} name={name} value={prefs.icon} onPick={(icon) => onChange({ icon })} />
            <ChoiceSheet
                open={sub === 'sort'}
                onClose={close}
                title={t(`${ns}.sort_items`)}
                value={prefs.sort ?? d.sort}
                options={kind.sorts.map((value) => ({ value, label: sortLabel(t, value) }))}
                onPick={(sort) => onChange({ sort })}
            />
            <ChoiceSheet
                open={sub === 'clean'}
                onClose={close}
                title={t('lists.auto_clean_short')}
                lead={t(`${ns}.clean_lead`)}
                value={clean}
                options={[
                    {
                        value: null as number | null,
                        label: t('lists.use_default'),
                        sub: t(`${ns}.from_settings`, {
                            value: d.cleanAfterDays ? t('lists.after_n_days', { count: d.cleanAfterDays }) : t('lists.clean_off'),
                        }),
                    },
                    ...DAYS.filter((n) => n !== d.cleanAfterDays).map((n) => ({ value: n, label: t('lists.after_n_days', { count: n }) })),
                    { value: 0, label: t('lists.never'), sub: t(`${ns}.never_sub`) },
                ]}
                onPick={(cleanAfterDays) => onChange({ cleanAfterDays })}
            >
                {children}
            </ChoiceSheet>
        </>
    );
}

// New list: just a name; the rest starts from the defaults under More details (skip it and nothing breaks).
export function NewListSheet<L extends BaseRef>({
    open,
    onClose,
    kind,
    onCreated,
}: {
    open: boolean;
    onClose: () => void;
    kind: ListKind;
    onCreated: (list: L) => void;
}) {
    const t = useT();
    const nameRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState('');
    const fresh = (): ListPrefs => ({ icon: kind.icon, sort: null, cleanAfterDays: null, ...kind.fresh });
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
    // Until one is picked, the icon follows the name ("Camping trip" -> a tent).
    const icon = iconPicked ? prefs.icon : (iconsFor(name)[0]?.key ?? kind.icon);
    const create = async () => {
        if (!name.trim() || saving) return;
        setSaving(true);
        const { cleanAfterDays, ...rest } = prefs;
        const r = await callJson<{ list: L }>('POST', `/m/${kind.ns}/lists`, { ...rest, name: name.trim(), icon, clean_after_days: cleanAfterDays });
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
            title={t('lists.new_list')}
            autoFocusRef={nameRef}
            footer={
                <Cta onClick={() => void create()} disabled={!name.trim() || saving}>
                    {t('lists.create_list')}
                </Cta>
            }
        >
            <div className="flex flex-col gap-[18px]">
                <NameField
                    inputRef={nameRef}
                    label={t('lists.list_name')}
                    value={name}
                    onChange={setName}
                    onEnter={() => void create()}
                    maxLength={255}
                />
                {failed && <SaveFailed />}
                <DetailsToggle open={details} onToggle={() => setDetails(!details)} />
                {details && (
                    <ListRows
                        kind={kind}
                        name={name}
                        prefs={{ ...prefs, icon }}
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

// The sheet's List row: no list, one it can go on, or a new one, which is the only way the first list gets made.
export function ListPickSheet<L extends BaseRef>({
    open,
    onClose,
    kind,
    lists,
    value,
    suggested,
    onPick,
}: {
    open: boolean;
    onClose: () => void;
    kind: ListKind;
    lists: L[];
    value: number | null;
    suggested?: number | null; // the list it most likely belongs on, marked as such
    onPick: (list: L | null) => void;
}) {
    const t = useT();
    const [creating, setCreating] = useState(false);
    const pick = (l: L | null) => {
        onPick(l);
        onClose();
    };
    return (
        <>
            {/* New list takes the picker's place, so there's never a third sheet (and a third dim) on the pile. */}
            <Sheet open={open && !creating} onOpenChange={(o) => !o && onClose()} title={t('lists.list_label')}>
                <div className="flex flex-col gap-[18px] pb-6">
                    <SheetCard>
                        <PickRow on={value === null} onClick={() => pick(null)} title={t('lists.none')} />
                        {lists.map((l) => (
                            <PickRow
                                key={l.id}
                                on={l.id === value}
                                onClick={() => pick(l)}
                                title={l.name}
                                sub={l.id === suggested && l.id !== value ? t('lists.suggested') : undefined}
                                lead={<IconTile small icon={kind.tile(l.icon)} />}
                            />
                        ))}
                        <AddRow onClick={() => setCreating(true)}>{t('lists.add_new_list')}</AddRow>
                    </SheetCard>
                    <p className="text-muted-foreground text-[13px] leading-[19px]">{t(`${kind.ns}.list_help`)}</p>
                </div>
            </Sheet>
            <NewListSheet<L> open={creating} onClose={() => setCreating(false)} kind={kind} onCreated={pick} />
        </>
    );
}

// Edit list (S2b, vLlqx), the pencil on a list. Every row saves at once through `patch` (optimistic in the page); the name
// saves when the sheet closes. `cleanNow`: a button under the Auto-clean choices; it gets the sheet's close.
export function EditListSheet({
    open,
    onClose,
    kind,
    list,
    canDelete,
    patch,
    cleanNow,
}: {
    open: boolean;
    onClose: () => void;
    kind: ListKind;
    list: EditableList;
    canDelete: boolean; // whoever made the list; the server refuses everyone else
    patch: (data: Record<string, unknown>, fields: Partial<EditableList>) => void;
    cleanNow?: (close: () => void) => ReactNode;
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
            title={t('lists.edit_list')}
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
                <NameField label={t('lists.name_label')} value={name} onChange={setName} onEnter={close} maxLength={255} />
                <ListRows
                    kind={kind}
                    name={name}
                    prefs={list}
                    strong
                    onChange={(p) => {
                        const { cleanAfterDays, ...rest } = p;
                        patch('cleanAfterDays' in p ? { ...rest, clean_after_days: cleanAfterDays } : rest, p);
                    }}
                >
                    {cleanNow?.(close)}
                </ListRows>
                <div className="flex flex-wrap items-center gap-x-4">
                    <button
                        type="button"
                        onClick={() => router.post(route(`${kind.ns}.lists.duplicate`, list.id))}
                        className={`text-primary ${link}`}
                    >
                        <Copy className="size-4" /> {t('lists.duplicate')}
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
                        {t(list.archived ? 'lists.restore' : 'lists.archive')}
                    </button>
                    {canDelete && (
                        <button
                            type="button"
                            onClick={() => confirm(t(`${kind.ns}.confirm_delete_list`)) && router.delete(route(`${kind.ns}.lists.destroy`, list.id))}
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

/** The archive's cards, latest first, and what being archived means. `count`: "18 tasks", in the module's words. */
export function ArchivedCards({
    ns,
    tile,
    lists,
}: {
    ns: ListKind['ns'];
    tile: ListKind['tile'];
    lists: (BaseRef & { count: string; archivedAt: string })[];
}) {
    const t = useT();
    const restored = useOptimistic<boolean>();
    const shown = lists.filter((l) => !restored.get(l.id, false));
    const restore = (id: number) => {
        restored.set(id, true);
        void save('patch', route(`${ns}.lists.update`, id), { archived: false }).then(() => restored.clear(id));
    };
    const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' });
    return (
        <>
            {shown.length > 0 && (
                <div className="flex flex-col gap-3">
                    {shown.map((l) => (
                        <div key={l.id} className={`${CARD} flex items-center gap-3.5 pr-4`}>
                            <Link href={route(`${ns}.show`, l.id)} prefetch className="flex min-w-0 flex-1 items-center gap-3.5 py-4 pl-4">
                                <IconTile icon={tile(l.icon)} />
                                <span className="min-w-0">
                                    <span className="text-primary block text-[17px] leading-[21px] font-bold break-words">{l.name}</span>
                                    <span className="text-muted-foreground mt-[3px] block truncate text-[13px] leading-4">
                                        {`${l.count} · ${day(l.archivedAt)}`}
                                    </span>
                                </span>
                            </Link>
                            <button
                                type="button"
                                onClick={() => restore(l.id)}
                                aria-label={`${t('lists.restore')}: ${l.name}`}
                                className="bg-surface text-primary h-[34px] shrink-0 rounded-full px-3.5 text-[13px] font-semibold"
                            >
                                {t('lists.restore')}
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <p className="text-muted-foreground text-[12.5px] leading-[18px] font-medium">
                {t(shown.length ? `${ns}.archived_help` : 'lists.archived_none')}
            </p>
        </>
    );
}
