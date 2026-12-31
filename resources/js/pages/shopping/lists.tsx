import { Head } from '@inertiajs/react';
import { Archive, Lock, Settings, ShoppingCart, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { EmptyHint, IconTile, ModulePage, NavCard, QuietLink, RoundButton, useView, ViewTabs } from '@/components/module-ui';
import { BoughtToast } from '@/components/shopping/bottom-bar';
import { useCapture } from '@/components/shopping/capture';
import { ItemSheet, listOrShop, type ItemTarget } from '@/components/shopping/item-sheet';
import { ItemGroups, useShoppingItems } from '@/components/shopping/items';
import { ShopLogo } from '@/components/shopping/shop-logo';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { openNewOnArrival } from '@/lib/create-intent';
import { useT } from '@/lib/i18n';
import { listIcon, type Catalog, type Item, type Shop } from '@/lib/shopping';
import { PendingAdds } from '@/lib/shopping-outbox';

type View = 'items' | 'lists' | 'shops';
type List = { id: number; name: string; icon: string; itemCount: number; boughtCount: number; visibility: string };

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
    const [target, setTarget] = useState<ItemTarget | null>(() => (openNewOnArrival() ? {} : null));
    const capture = useCapture({ api, aisles: catalog.defaultAisles, name: t('nav.shopping'), listId: null, store: null });
    useAddAction(() => setTarget({}), { label: 'add.page_shopping_item', icon: ShoppingCart, direct: true });

    const tabs: { key: View; label: string }[] = [{ key: 'items', label: t('shopping.tab_items') }];
    if (lists.length) tabs.push({ key: 'lists', label: t('shopping.tab_lists') });
    if (shops.length) tabs.push({ key: 'shops', label: t('shopping.tab_shops') });
    const [view, setView] = useView('familywell:shoppingTab', initialView, tabs);

    return (
        <AppLayout hideMobileHeader breadcrumbs={[{ title: t('nav.shopping'), href: '/m/shopping' }]}>
            <Head title={t('nav.shopping')} />
            <ModulePage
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
                <ViewTabs tabs={tabs} view={view} onPick={setView} />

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
                        {api.items.length === 0 && (
                            <EmptyHint
                                image="/images/shopping/empty.webp"
                                hint={t('shopping.add_first_item')}
                                button={t('shopping.add_item')}
                                onAdd={() => setTarget({})}
                            />
                        )}
                    </>
                )}

                {view === 'lists' && (
                    <div className="flex flex-col gap-3">
                        {lists.map((l) => {
                            return (
                                <NavCard
                                    key={l.id}
                                    href={route('shopping.show', l.id)}
                                    tile={<IconTile icon={listIcon(l.icon)} />}
                                    name={l.name}
                                    mark={
                                        l.visibility === 'private' && (
                                            <Lock
                                                aria-label={t('lists.visibility_private_title')}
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
                        {t('lists.n_archived_lists', { count: archivedCount })}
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
            </ModulePage>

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
