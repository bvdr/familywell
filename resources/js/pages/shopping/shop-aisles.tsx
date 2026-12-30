import { Head, router } from '@inertiajs/react';
import { Check, ImageIcon, ImageUp, LayoutTemplate, Merge, Shapes, Trash2, Type } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { downscale } from '@/components/add-just-say-it';
import { IconSheet } from '@/components/list-sheets';
import {
    CARD,
    Cta,
    EYEBROW_SM,
    LINES,
    ModulePage,
    NameField,
    QuietLink,
    SaveFailed,
    SetRow,
    Sheet,
    SheetCard,
    SheetRow,
} from '@/components/module-ui';
import { ShopLogo } from '@/components/shopping/shop-logo';
import { SortableCard } from '@/components/shopping/sortable';
import { TemplateCards } from '@/components/shopping/templates';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { aisleIcon, callJson, similarShop, type Shop, type Template } from '@/lib/shopping';
import { cn } from '@/lib/utils';

type Aisle = { id: number; slug: string; name: string; icon: string; toBuy: number };
type SheetName = 'name' | 'logo' | 'icon' | 'replace' | 'merge';

// The server takes png / jpg / webp up to 4 MB; anything else (a big photo, a HEIC) is redrawn as a small JPEG first.
async function logoFile(file: File): Promise<Blob> {
    if (file.size <= 4 * 1024 * 1024 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return file;
    const bytes = atob((await downscale(file)).split(',')[1]);
    return new File([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], 'logo.jpg', { type: 'image/jpeg' });
}

// A shop (design S3c): its name and logo, its aisles in walking order (drag; tap to rename), and what to do when the guess
// was wrong or the shop is there twice: replace the aisles, merge it into another, delete it.
export default function ShopAisles({
    shop,
    aisles: server,
    templates,
    suggested,
    others,
}: {
    shop: Shop & { template: string; ownLogo: boolean };
    aisles: Aisle[];
    templates: Template[];
    suggested: string;
    others: Shop[];
}) {
    const t = useT();
    const [aisles, setAisles] = useState(server);
    useEffect(() => setAisles(server), [server]);
    const [sheet, setSheet] = useState<SheetName | null>(null);
    const [editing, setEditing] = useState<Aisle | 'new' | null>(null);
    const [text, setText] = useState(''); // the open name field: the shop's or an aisle's
    const [failed, setFailed] = useState(false);
    const [template, setTemplate] = useState(suggested);
    // Shops with a similar name come first, the best one picked already.
    const similar = others.filter((o) => similarShop(shop.name, o.name));
    const mergeable = [...similar, ...others.filter((o) => !similar.includes(o))];
    const [into, setInto] = useState<Shop | null>(similar[0] ?? null);
    const nameRef = useRef<HTMLInputElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const url = `/m/shopping/shops/${shop.id}`;
    const close = () => setSheet(null);
    const open = (s: SheetName) => {
        setFailed(false);
        if (s === 'name') setText(shop.name);
        setSheet(s);
    };
    const label = (key: string) => templates.find((x) => x.key === key)?.label ?? key;

    // Aisle calls answer with the shop's aisles but no counts: keep each one's by slug.
    const call = async (method: string, to: string, body?: object) => {
        const r = await callJson<{ aisles: Omit<Aisle, 'toBuy'>[] }>(method, to, body);
        setFailed(!r);
        if (r) setAisles(r.aisles.map((a) => ({ ...a, toBuy: aisles.find((x) => x.slug === a.slug)?.toBuy ?? 0 })));
        return !!r;
    };
    const saveAisle = async () => {
        const name = text.trim();
        if (!name || !editing) return;
        const ok =
            editing === 'new'
                ? await call('POST', `${url}/aisles`, { name, icon: 'basket' })
                : await call('PATCH', `/m/shopping/aisles/${editing.id}`, { name });
        if (ok) setEditing(null);
    };
    const editAisle = (a: Aisle | 'new') => {
        setFailed(false);
        setText(a === 'new' ? '' : a.name);
        setEditing(a);
    };
    const saveName = () => {
        const name = text.trim();
        close();
        // Another shop's name merges into it (the server says so on Your shops).
        if (name && name !== shop.name) router.patch(url, { name }, { preserveScroll: true });
    };

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.your_shops'), href: '/m/shopping/settings/shops' },
                { title: shop.name, href: `${url}/aisles` },
            ]}
        >
            <Head title={shop.name} />
            <ModulePage
                className="gap-[22px]"
                back="/m/shopping/settings/shops"
                lead={<ShopLogo {...shop} className="size-8 rounded-[9px] text-sm" />}
                title={shop.name}
            >
                <div className={`${CARD} ${LINES}`}>
                    <SetRow icon={Type} label={t('lists.name_label')} value={shop.name} onClick={() => open('name')} />
                    <SetRow
                        icon={ImageIcon}
                        label={t('shopping.logo')}
                        value={t(shop.logo ? 'lists.change' : 'shopping.add')}
                        onClick={() => open('logo')}
                    />
                </div>

                <section className="flex flex-col gap-2">
                    <h2 className={EYEBROW_SM}>{t('shopping.aisles_drag')}</h2>
                    <SortableCard
                        rows={aisles}
                        onOrder={(next) => {
                            setAisles(next);
                            void callJson('POST', `${url}/aisles/reorder`, { slugs: next.map((a) => a.slug) });
                        }}
                        render={(a) => {
                            const Icon = aisleIcon(a.icon);
                            return (
                                <button
                                    type="button"
                                    onClick={() => editAisle(a)}
                                    className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 text-left"
                                >
                                    <span className="bg-surface text-primary flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                                        <Icon className="size-[18px]" />
                                    </span>
                                    <span className="text-primary min-w-0 flex-1 truncate text-[15.5px] leading-[19px] font-semibold">{a.name}</span>
                                    {a.toBuy > 0 && (
                                        <span className="text-muted-foreground shrink-0 text-[13px] font-medium">
                                            {t('shopping.n_to_buy', { count: a.toBuy })}
                                        </span>
                                    )}
                                </button>
                            );
                        }}
                        add={{ label: t('shopping.add_an_aisle'), onClick: () => editAisle('new') }}
                    />
                    <p className="text-muted-foreground text-[13px] leading-[18px] tracking-[-0.1px]">{t('shopping.aisles_hint')}</p>
                </section>

                <div className="flex flex-col items-center gap-[22px]">
                    <QuietLink
                        icon={LayoutTemplate}
                        onClick={() => {
                            setTemplate(suggested);
                            open('replace');
                        }}
                    >
                        {t('shopping.replace_aisles_link')}
                    </QuietLink>
                    {others.length > 0 && (
                        <QuietLink icon={Merge} onClick={() => open('merge')}>
                            {t('shopping.merge_link')}
                        </QuietLink>
                    )}
                    <div className="flex flex-col items-center gap-1.5 pt-1">
                        <button
                            type="button"
                            onClick={() => confirm(t('shopping.confirm_delete_shop', { name: shop.name })) && router.delete(url)}
                            className="text-destructive flex h-[33px] items-center gap-1.5 text-sm font-semibold"
                        >
                            <Trash2 className="size-4" /> {t('shopping.delete_shop')}
                        </button>
                        <p className="text-muted-foreground text-center text-[13px] leading-4">{t('shopping.delete_shop_sub')}</p>
                    </div>
                </div>
            </ModulePage>

            <Sheet
                open={sheet === 'name'}
                onOpenChange={(o) => !o && close()}
                title={t('lists.name_label')}
                autoFocusRef={nameRef}
                footer={
                    <Cta onClick={saveName} disabled={!text.trim()}>
                        {t('common.save')}
                    </Cta>
                }
            >
                <div>
                    <NameField
                        inputRef={nameRef}
                        label={t('shopping.shop_name')}
                        value={text}
                        onChange={setText}
                        onEnter={saveName}
                        maxLength={120}
                    />
                </div>
            </Sheet>

            <Sheet open={sheet === 'logo'} onOpenChange={(o) => !o && close()} title={t('shopping.logo')}>
                <div className="flex flex-col gap-[18px] pb-6">
                    <SheetCard>
                        <SheetRow icon={ImageUp} label={t('shopping.choose_picture')} value="" onClick={() => fileRef.current?.click()} />
                        {/* An icon only shows where there's no logo, so it's only offered then. */}
                        {!shop.logo && <SheetRow icon={Shapes} label={t('shopping.pick_icon')} value="" onClick={() => setSheet('icon')} />}
                    </SheetCard>
                    {failed && <SaveFailed />}
                    {shop.ownLogo && (
                        <button
                            type="button"
                            onClick={() => {
                                close();
                                router.delete(`${url}/logo`, { preserveScroll: true });
                            }}
                            className="text-destructive flex min-h-11 items-center gap-2 self-center text-sm font-semibold"
                        >
                            <Trash2 className="size-4" /> {t('shopping.remove_picture')}
                        </button>
                    )}
                    <input
                        ref={fileRef}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            const logo = await logoFile(file).catch(() => null); // not a picture this browser can read
                            if (!logo) return setFailed(true);
                            router.post(
                                `${url}/logo`,
                                { logo },
                                { forceFormData: true, preserveScroll: true, onSuccess: close, onError: () => setFailed(true) },
                            );
                        }}
                    />
                </div>
            </Sheet>
            <IconSheet
                open={sheet === 'icon'}
                onClose={close}
                name={shop.name}
                value={shop.icon}
                onPick={(icon) => router.patch(url, { icon }, { preserveScroll: true })}
            />

            <Sheet
                open={sheet === 'replace'}
                onOpenChange={(o) => !o && close()}
                compact
                title={t('shopping.replace_aisles_title', { name: shop.name })}
                footer={
                    <Cta onClick={async () => (await call('POST', `${url}/aisles/template`, { template })) && close()}>
                        {t('shopping.replace_with', { name: label(template) })}
                    </Cta>
                }
            >
                <div className="-mb-0.5 flex flex-col gap-4">
                    <p className="text-primary/90 text-sm leading-5">{t('shopping.replace_aisles_sub')}</p>
                    {failed && <SaveFailed />}
                    <TemplateCards templates={templates} value={template} onPick={setTemplate} />
                </div>
            </Sheet>

            <Sheet
                open={sheet === 'merge'}
                onOpenChange={(o) => !o && close()}
                compact
                title={t('shopping.merge_title')}
                footer={
                    <Cta disabled={!into} onClick={() => into && router.post(`${url}/merge`, { into: into.id })}>
                        <span className="flex items-center justify-center gap-2">
                            <Merge className="size-[18px] shrink-0" />{' '}
                            {into ? t('shopping.merge_into', { name: into.name }) : t('shopping.merge_pick')}
                        </span>
                    </Cta>
                }
            >
                <div className="-mb-0.5 flex flex-col gap-4">
                    <p className="text-primary/90 text-sm leading-5">{t('shopping.merge_sub', { name: shop.name })}</p>
                    <SheetCard>
                        {mergeable.map((o) => {
                            const on = o.id === into?.id;
                            return (
                                <button
                                    key={o.id}
                                    type="button"
                                    onClick={() => setInto(o)}
                                    aria-pressed={on}
                                    className={cn(
                                        'flex min-h-[52px] items-center gap-3 py-2 pr-4 pl-3 text-left',
                                        on ? 'bg-sun-soft text-ink' : 'text-primary',
                                    )}
                                >
                                    <ShopLogo {...o} className="size-8 rounded-[10px] text-[13px]" />
                                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{o.name}</span>
                                    {similar.includes(o) && (
                                        <span className={cn('shrink-0 text-[13px]', on ? 'text-ink-2' : 'text-muted-foreground')}>
                                            {t('shopping.similar_name')}
                                        </span>
                                    )}
                                    {on && <Check className="size-[18px] shrink-0" />}
                                </button>
                            );
                        })}
                    </SheetCard>
                </div>
            </Sheet>

            <Sheet
                open={editing !== null}
                onOpenChange={(o) => !o && setEditing(null)}
                title={t(editing === 'new' ? 'shopping.add_an_aisle' : 'shopping.rename_aisle')}
                autoFocusRef={nameRef}
                footer={
                    <Cta onClick={() => void saveAisle()} disabled={!text.trim()}>
                        {t('common.save')}
                    </Cta>
                }
            >
                <div className="flex flex-col gap-[18px]">
                    <NameField
                        inputRef={nameRef}
                        label={t('shopping.aisle_name')}
                        value={text}
                        onChange={setText}
                        onEnter={() => void saveAisle()}
                        maxLength={60}
                    />
                    {failed && <SaveFailed />}
                    {editing && editing !== 'new' && (
                        <button
                            type="button"
                            onClick={async () => (await call('DELETE', `/m/shopping/aisles/${editing.id}`)) && setEditing(null)}
                            className="text-destructive flex min-h-11 items-center gap-2 self-center text-sm font-semibold"
                        >
                            <Trash2 className="size-4" /> {t('shopping.remove_aisle')}
                        </button>
                    )}
                </div>
            </Sheet>
        </AppLayout>
    );
}
