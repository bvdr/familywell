import { router } from '@inertiajs/react';
import { LayoutList, MapPin, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { IconBrowser } from '@/components/list-picker';
import { ShopLogo } from '@/components/shopping/shop-logo';
import { TemplateCards } from '@/components/shopping/templates';
import { AddRow, Cta, DetailsToggle, PickRow, Sheet, SheetCard, SheetRow } from '@/components/shopping/ui';
import { Input } from '@/components/ui/input';
import { useT, type TFn } from '@/lib/i18n';
import { callJson, listIcon, type Catalog, type Shop } from '@/lib/shopping';

/** The icon's name in a row ("Cart"), for the ones lists and shops mostly have; the row's own icon shows any other. */
const NAMED = ['cart', 'basket', 'store', 'shop', 'tent', 'campfire', 'pill', 'utensils', 'gift', 'party', 'home', 'tools'];
export const iconName = (t: TFn, icon: string) => (NAMED.includes(icon) ? t(`shopping.icon_name_${icon}`) : t('shopping.change'));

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
        <Sheet open={open} onOpenChange={(o) => !o && onClose()} title={t('shopping.icon')}>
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

// Where to buy: any shop, one the family has, or a new one, which is the only way the first shop gets made. Past 8 shops
// a search box joins and the shops run A to Z in a card of their own. Also picks a default shop (`none`: "None").
export function ShopPicker({
    open,
    onClose,
    catalog,
    value,
    onPick,
    title,
    none,
    help,
}: {
    open: boolean;
    onClose: () => void;
    catalog: Pick<Catalog, 'shops' | 'templates' | 'defaults'>;
    value: string | null;
    onPick: (name: string | null) => void;
    title?: string;
    none?: string;
    help?: string;
}) {
    const t = useT();
    const [q, setQ] = useState('');
    const [creating, setCreating] = useState(false);
    const [adding, setAdding] = useState(false);
    useEffect(() => {
        if (open) setQ('');
    }, [open]);
    const pick = (name: string | null) => {
        onPick(name);
        onClose();
    };
    const many = catalog.shops.length > 8;
    const s = q.trim().toLocaleLowerCase();
    // A merged shop's old name finds the shop it went into.
    const names = (x: Shop) => [x.name, ...x.aliases].map((n) => n.toLocaleLowerCase());
    const shops = (many ? [...catalog.shops].sort((a, b) => a.name.localeCompare(b.name)) : catalog.shops).filter(
        (x) => !s || names(x).some((n) => n.includes(s)),
    );
    const exact = catalog.shops.some((x) => names(x).includes(s));
    const addTyped = async () => {
        setAdding(true);
        const r = await callJson<{ shop: Shop }>('POST', '/m/shopping/shops', { name: q.trim() });
        setAdding(false);
        if (!r) return;
        router.reload({ async: true }); // the new shop joins the picker and the Shops tab
        pick(r.shop.name);
    };
    const rows = shops.map((x) => (
        <PickRow
            key={x.id}
            on={x.name === value}
            onClick={() => pick(x.name)}
            title={x.name}
            lead={<ShopLogo {...x} className="size-8 rounded-[10px] text-[13px]" />}
        />
    ));
    const any = <PickRow on={value === null} onClick={() => pick(null)} title={none ?? t('shopping.any_shop')} />;
    const add = (
        <AddRow wide={shops.length > 0} onClick={() => setCreating(true)}>
            {t('shopping.add_new_shop')}
        </AddRow>
    );

    return (
        <>
            {/* New shop takes the picker's place, as in ListPickSheet. */}
            <Sheet
                open={open && !creating}
                onOpenChange={(o) => !o && onClose()}
                title={title ?? t('shopping.where_to_buy')}
                // Searchable, so it keeps its height while the results shrink.
                className={many ? 'max-md:h-[91.5dvh]' : undefined}
            >
                <div className="flex flex-col gap-[18px] pb-6">
                    {many && (
                        <label className="group bg-surface focus-within:border-primary focus-within:bg-surface-card flex h-12 items-center gap-2.5 rounded-[14px] border-2 border-transparent pr-2 pl-3">
                            <Search className="text-muted-foreground group-focus-within:text-primary size-[18px] shrink-0" />
                            <input
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                placeholder={t('shopping.search_or_add_shop')}
                                autoComplete="off"
                                className="text-primary placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-base outline-none"
                            />
                            {q && (
                                <button
                                    type="button"
                                    onClick={() => setQ('')}
                                    aria-label={t('shopping.clear')}
                                    className="bg-surface text-primary flex size-[26px] shrink-0 items-center justify-center rounded-full"
                                >
                                    <X className="size-[13px]" />
                                </button>
                            )}
                        </label>
                    )}
                    {s ? (
                        <SheetCard dense>
                            {rows}
                            {!exact && (
                                <AddRow wide disabled={adding} onClick={() => void addTyped()}>
                                    {t('shopping.add_typed_shop', { name: q.trim() })}
                                </AddRow>
                            )}
                        </SheetCard>
                    ) : many ? (
                        <>
                            <SheetCard dense>
                                {any}
                                {add}
                            </SheetCard>
                            <SheetCard dense>{rows}</SheetCard>
                        </>
                    ) : (
                        <SheetCard>
                            {any}
                            {rows}
                            {add}
                        </SheetCard>
                    )}
                    {!many && <p className="text-muted-foreground text-[13px] leading-[19px]">{help ?? t('shopping.shop_help')}</p>}
                </div>
            </Sheet>
            <NewShopSheet open={creating} onClose={() => setCreating(false)} catalog={catalog} onCreated={(x) => pick(x.name)} />
        </>
    );
}

// New shop: just a name. Its icon, aisles (guessed from the name, never asked) and "default shop" sit under More details.
export function NewShopSheet({
    open,
    onClose,
    catalog,
    onCreated,
}: {
    open: boolean;
    onClose: () => void;
    catalog: Pick<Catalog, 'templates'>;
    onCreated: (shop: Shop) => void;
}) {
    const t = useT();
    const nameRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState('');
    const [icon, setIcon] = useState('store');
    const [template, setTemplate] = useState<string | null>(null); // null = the guess
    const [guess, setGuess] = useState('grocery');
    const [isDefault, setDefault] = useState(false);
    const [details, setDetails] = useState(false);
    const [sub, setSub] = useState<'icon' | 'aisles' | null>(null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!open) return;
        setName('');
        setIcon('store');
        setTemplate(null);
        setGuess('grocery');
        setDefault(false);
        setDetails(false);
        setFailed(false);
    }, [open]);
    // The set the name suggests, for the Aisles row; asked only while that row is on screen. The server guesses again
    // on create, so a shop made without opening the details still gets it.
    useEffect(() => {
        const n = name.trim();
        if (!details || !n) return;
        const ctrl = new AbortController();
        const timer = setTimeout(async () => {
            const url = `/m/shopping/shops/guess-template?name=${encodeURIComponent(n)}`;
            const r = await callJson<{ template: string }>('GET', url, undefined, ctrl.signal);
            if (r) setGuess(r.template);
        }, 300);
        return () => {
            clearTimeout(timer);
            ctrl.abort();
        };
    }, [name, details]);
    const label = (key: string) => catalog.templates.find((x) => x.key === key)?.label ?? key;
    const create = async () => {
        if (!name.trim() || saving) return;
        setSaving(true);
        const r = await callJson<{ shop: Shop }>('POST', '/m/shopping/shops', { name: name.trim(), icon, template, is_default: isDefault });
        setSaving(false);
        setFailed(!r);
        if (!r) return;
        router.reload({ async: true });
        onClose();
        onCreated(r.shop);
    };
    const Icon = listIcon(icon);

    return (
        <>
            <Sheet
                open={open}
                onOpenChange={(o) => !o && onClose()}
                title={t('shopping.new_shop')}
                autoFocusRef={nameRef}
                footer={
                    <Cta onClick={() => void create()} disabled={!name.trim() || saving}>
                        {t('shopping.create_shop')}
                    </Cta>
                }
            >
                <div className="flex flex-col gap-[18px]">
                    <NameField
                        inputRef={nameRef}
                        label={t('shopping.shop_name')}
                        value={name}
                        onChange={setName}
                        onEnter={() => void create()}
                        maxLength={120}
                    />
                    {failed && <SaveFailed />}
                    <DetailsToggle open={details} onToggle={() => setDetails(!details)} />
                    {details && (
                        <SheetCard>
                            <SheetRow icon={Icon} label={t('shopping.icon')} value={iconName(t, icon)} onClick={() => setSub('icon')} />
                            <SheetRow
                                icon={LayoutList}
                                label={t('shopping.aisles')}
                                value={label(template ?? guess)}
                                onClick={() => setSub('aisles')}
                            />
                            {/* Two states, so the tap just flips it. */}
                            <SheetRow
                                icon={MapPin}
                                label={t('shopping.default_shop')}
                                value={t(isDefault ? 'shopping.yes' : 'shopping.no')}
                                onClick={() => setDefault(!isDefault)}
                            />
                        </SheetCard>
                    )}
                </div>
            </Sheet>
            <IconSheet open={sub === 'icon'} onClose={() => setSub(null)} name={name} value={icon} onPick={setIcon} />
            <Sheet
                open={sub === 'aisles'}
                onOpenChange={(o) => !o && setSub(null)}
                compact
                title={name.trim() ? t('shopping.aisles_for', { name: name.trim() }) : t('shopping.aisles')}
            >
                <div className="flex flex-col gap-4 pb-6">
                    <p className="text-primary/90 text-sm leading-5">{t('shopping.aisles_guessed', { set: label(guess) })}</p>
                    <TemplateCards
                        templates={catalog.templates}
                        value={template ?? guess}
                        onPick={(k) => {
                            setTemplate(k);
                            setSub(null);
                        }}
                    />
                </div>
            </Sheet>
        </>
    );
}

export function SaveFailed() {
    const t = useT();
    return (
        <p role="alert" className="text-destructive text-sm">
            {t('shopping.save_failed')}
        </p>
    );
}

/** A sheet's one main field: its label above it, big enough that iOS doesn't zoom. */
export function NameField({
    label,
    value,
    onChange,
    onEnter,
    onPaste,
    inputRef,
    maxLength,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    onEnter?: () => void;
    onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
    inputRef?: React.RefObject<HTMLInputElement | null>;
    maxLength?: number;
}) {
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-primary text-[13px] leading-4 font-semibold">{label}</span>
            <Input
                ref={inputRef}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
                onPaste={onPaste}
                maxLength={maxLength}
                autoComplete="off"
                className="bg-surface-card focus-visible:border-primary h-[52px] rounded-[14px] px-[15px] text-[17px] focus-visible:border-2 focus-visible:px-3.5 focus-visible:ring-0 md:text-[17px]"
            />
        </label>
    );
}
