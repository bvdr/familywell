import { Head, Link } from '@inertiajs/react';
import { Archive, Lock, Plus, Settings, ShoppingCart, UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { BoughtToast } from '@/components/shopping/bottom-bar';
import { useCapture } from '@/components/shopping/capture';
import { ItemSheet, listOrShop, type ItemTarget } from '@/components/shopping/item-sheet';
import { ItemGroups, useShoppingItems } from '@/components/shopping/items';
import { ShopLogo } from '@/components/shopping/shop-logo';
import { CARD, QuietLink, RoundButton, ShoppingPage } from '@/components/shopping/ui';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { openNewOnArrival } from '@/lib/create-intent';
import { useT } from '@/lib/i18n';
import { listIcon, type Catalog, type Item, type Shop } from '@/lib/shopping';
import { PendingAdds } from '@/lib/shopping-outbox';
import { cn } from '@/lib/utils';

type View = 'items' | 'lists' | 'shops';
type List = { id: number; name: string; icon: string; itemCount: number; boughtCount: number; visibility: string };

const TAB_KEY = 'familywell:shoppingTab';
const lastTab = (): View | null => {
    try {
        return localStorage.getItem(TAB_KEY) as View | null;
    } catch {
        return null; // storage blocked (private mode): Items
    }
};

/** One list or shop: tile, name, "4 of 12 bought", and what's left on the right. */
function NavCard({
    href,
    tile,
    name,
    mark,
    sub,
    left,
    faded,
}: {
    href: string;
    tile: ReactNode;
    name: string;
    mark?: ReactNode;
    sub: string;
    left: number;
    faded?: boolean;
}) {
    const t = useT();
    return (
        <Link href={href} prefetch className={cn(`${CARD} flex items-center gap-3.5 p-4`, faded && 'opacity-55')}>
            {tile}
            <span className="min-w-0 flex-1">
                <span className="text-primary flex items-center gap-1.5 text-[17px] leading-[21px] font-bold">
                    <span className="truncate">{name}</span> {mark}
                </span>
                <span className="text-muted-foreground mt-[3px] block truncate text-[13px] leading-4">{sub}</span>
            </span>
            {left > 0 && (
                <span className="flex shrink-0 flex-col items-end">
                    <span className="text-primary text-[22px] leading-[27px] font-bold tabular-nums">{left}</span>
                    <span className="text-muted-foreground/85 text-xs leading-[15px]">{t('shopping.left')}</span>
                </span>
            )}
        </Link>
    );
}

// Nothing to buy yet (design S0): a drawing and a handwritten hint whose arrow ends at the tab bar's +. A computer has no
// + down there, so it gets a button instead.
function EmptyShopping({ onAdd }: { onAdd: () => void }) {
    const t = useT();
    return (
        <div className="flex min-h-[calc(100dvh-16.625rem)] flex-col">
            <div className="flex-1" />
            {/* Dark mode: a thin light glow, or the basket's dark lines disappear into the page. */}
            <img
                src="/images/shopping/empty.webp"
                alt=""
                width={1050}
                height={573}
                className="mx-auto h-[200px] w-full max-w-[350px] object-contain dark:[filter:drop-shadow(0_0_0.6px_#f7f5ee)_drop-shadow(0_0_0.6px_#f7f5ee)]"
            />
            {/* On a phone the hint keeps its distance to the right edge, like the + does, so the arrow always starts at its end. */}
            <p className="font-hand text-primary mt-3.5 mr-[85px] self-end text-right text-[28px] leading-[35px] font-bold text-balance md:mr-0 md:self-center md:text-center">
                {t('shopping.add_first_item')}
            </p>
            <div className="relative flex-1">
                {/* From the hint down to the +, however tall the screen: the line stretches, the arrowhead doesn't. Sideways phones have no room for it. */}
                <div
                    aria-hidden
                    className="text-primary pointer-events-none absolute -top-6 right-0.5 -bottom-[49px] w-20 md:hidden [@media(max-height:560px)]:hidden"
                >
                    <svg viewBox="0 0 80 204" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" {...PEN}>
                        <path d="M4 12c46-8 74 78 54 192" vectorEffect="non-scaling-stroke" />
                    </svg>
                    <svg viewBox="0 188 80 16" className="absolute inset-x-0 bottom-0 h-4 overflow-visible" {...PEN}>
                        <path d="M52.5 189l5.5 15 10.3-12.3" />
                    </svg>
                </div>
                <button
                    type="button"
                    onClick={onAdd}
                    className="bg-primary text-primary-foreground mx-auto mt-5 hidden h-14 items-center gap-2.5 rounded-full px-7 text-[17px] font-bold md:flex"
                >
                    <Plus className="size-5" /> {t('shopping.add_item')}
                </button>
            </div>
        </div>
    );
}
const PEN = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

// Shopping (design S0 to S1b): one page with Items, Lists and Shops. It starts with a hint to add something; each tab joins
// once there's something in it. Switching is client-side, so it's instant and the header never moves; the page reopens
// on the tab used last unless the URL names one.
export default function Shopping({
    initialView,
    items: serverItems,
    lists,
    archivedCount,
    shops,
    catalog,
}: {
    initialView: 'lists' | 'shops' | null;
    items: Item[];
    lists: List[];
    archivedCount: number;
    shops: (Shop & { total: number; toBuy: number })[];
    catalog: Catalog;
}) {
    const t = useT();
    const api = useShoppingItems(serverItems);
    const [chosen, setChosen] = useState<View>(() => initialView ?? lastTab() ?? 'items');
    const [target, setTarget] = useState<ItemTarget | null>(() => (openNewOnArrival() ? {} : null));
    const capture = useCapture({ api, aisles: catalog.defaultAisles, name: t('nav.shopping'), listId: null, store: null });
    useAddAction(() => setTarget({}), { label: 'add.page_shopping_item', icon: ShoppingCart });

    const tabs: { key: View; label: string }[] = [{ key: 'items', label: t('shopping.tab_items') }];
    if (lists.length) tabs.push({ key: 'lists', label: t('shopping.tab_lists') });
    if (shops.length) tabs.push({ key: 'shops', label: t('shopping.tab_shops') });
    const view = tabs.some((x) => x.key === chosen) ? chosen : 'items'; // its last list or shop is gone
    const pick = (v: View) => {
        setChosen(v);
        try {
            localStorage.setItem(TAB_KEY, v);
        } catch {
            /* not remembered, still applies for this visit */
        }
    };

    return (
        <AppLayout hideMobileHeader breadcrumbs={[{ title: t('nav.shopping'), href: '/m/shopping' }]}>
            <Head title={t('nav.shopping')} />
            <ShoppingPage
                className="gap-6"
                back="/dashboard"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('family.invite_member')} href="/family/members" />
                        <RoundButton icon={Settings} label={t('shopping.shopping_settings')} href="/m/shopping/settings" />
                    </>
                }
                lead={
                    <span className="bg-accent-strong text-accent-strong-foreground flex size-8 shrink-0 items-center justify-center rounded-[9px]">
                        <ShoppingCart className="size-[17px]" />
                    </span>
                }
                title={t('nav.shopping')}
            >
                {tabs.length > 1 && (
                    <div role="tablist" className="bg-primary/[0.07] flex h-9 rounded-full p-0.5">
                        {tabs.map((x) => (
                            <button
                                key={x.key}
                                type="button"
                                role="tab"
                                aria-selected={view === x.key}
                                onClick={() => pick(x.key)}
                                className={cn(
                                    'text-primary min-w-0 flex-1 truncate rounded-full px-2 text-[13px] font-medium tracking-[-0.1px]',
                                    view === x.key && 'bg-surface-card font-semibold shadow-[0_3px_8px_#1211001f,0_1px_1px_#1211000a]',
                                )}
                            >
                                {x.label}
                            </button>
                        ))}
                    </div>
                )}

                {view === 'items' && (
                    <>
                        <ItemGroups
                            api={api}
                            sort="added" // newest first, as the server sends them
                            aisles={[]}
                            hideBought={catalog.hideBought}
                            members={catalog.members}
                            sub={listOrShop}
                            onOpen={(item) => setTarget({ item })}
                        />
                        <PendingAdds />
                        {api.items.length === 0 && <EmptyShopping onAdd={() => setTarget({})} />}
                    </>
                )}

                {view === 'lists' && (
                    <div className="flex flex-col gap-3">
                        {lists.map((l) => {
                            const Icon = listIcon(l.icon);
                            return (
                                <NavCard
                                    key={l.id}
                                    href={route('shopping.show', l.id)}
                                    tile={
                                        <span className="bg-surface text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                                            <Icon className="size-5" />
                                        </span>
                                    }
                                    name={l.name}
                                    mark={
                                        l.visibility === 'private' && (
                                            <Lock
                                                aria-label={t('shopping.visibility_private_title')}
                                                className="text-muted-foreground size-3.5 shrink-0"
                                            />
                                        )
                                    }
                                    sub={
                                        l.itemCount
                                            ? t('shopping.x_of_y_bought', { bought: l.boughtCount, total: l.itemCount })
                                            : t('shopping.nothing_to_buy')
                                    }
                                    left={l.itemCount - l.boughtCount}
                                />
                            );
                        })}
                    </div>
                )}
                {view === 'lists' && archivedCount > 0 && (
                    <QuietLink icon={Archive} href="/m/shopping/archived">
                        {t('shopping.n_archived_lists', { count: archivedCount })}
                    </QuietLink>
                )}

                {view === 'shops' && (
                    <div className="flex flex-col gap-3">
                        {/* Shops with nothing left to buy fade to the bottom. */}
                        {[...shops.filter((s) => s.toBuy > 0), ...shops.filter((s) => s.toBuy === 0)].map((s) => (
                            <NavCard
                                key={s.id}
                                href={route('shopping.shops.show', s.id)}
                                tile={<ShopLogo {...s} />}
                                name={s.name}
                                sub={
                                    s.toBuy
                                        ? t('shopping.x_of_y_bought', { bought: s.total - s.toBuy, total: s.total })
                                        : t('shopping.nothing_to_buy')
                                }
                                left={s.toBuy}
                                faded={s.toBuy === 0}
                            />
                        ))}
                    </div>
                )}
            </ShoppingPage>

            {/* Above the phone's tab bar. */}
            <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 md:bottom-6 md:left-(--sidebar-width)">
                <div className="pointer-events-auto mx-auto w-full max-w-2xl px-4 empty:hidden">
                    <BoughtToast api={api} />
                </div>
            </div>

            <ItemSheet
                target={target}
                onClose={() => setTarget(null)}
                catalog={catalog}
                api={api}
                onPasteLines={(text) => {
                    setTarget(null);
                    capture.open('paste', text);
                }}
            />
            {capture.overlay}
        </AppLayout>
    );
}
