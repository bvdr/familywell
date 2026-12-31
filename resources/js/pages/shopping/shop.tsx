import { Head } from '@inertiajs/react';
import { Pencil, ShoppingCart, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { ModulePage, RoundButton } from '@/components/module-ui';
import { BottomBar } from '@/components/shopping/bottom-bar';
import { useCapture } from '@/components/shopping/capture';
import { ItemSheet, type ItemTarget } from '@/components/shopping/item-sheet';
import { ItemGroups, useShoppingItems } from '@/components/shopping/items';
import { ShopLogo } from '@/components/shopping/shop-logo';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { useT } from '@/lib/i18n';
import { aislesOf, type Catalog, type Item, type Shop } from '@/lib/shopping';
import { PendingAdds } from '@/lib/shopping-outbox';

// Inside a shop (design S2c): what to buy here from every list and from none, in this shop's aisle order, each with its
// list under it. Works like a list; the pencil opens the shop itself (name, logo, aisles: S3c).
export default function ShopDetail({ shop, items, catalog }: { shop: Shop; items: Item[]; catalog: Catalog }) {
    const t = useT();
    const api = useShoppingItems(items);
    const aisles = aislesOf(catalog, shop.name);
    const [target, setTarget] = useState<ItemTarget | null>(null);
    const capture = useCapture({ api, aisles, name: shop.name, listId: null, store: shop.name });
    const add = () => setTarget({ store: shop.name });
    useAddAction(add, { label: 'add.page_shopping_item', icon: ShoppingCart, direct: true });

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: shop.name, href: route('shopping.shops.show', shop.id) },
            ]}
        >
            <Head title={shop.name} />
            <ModulePage
                back="/m/shopping/shops"
                className="pb-[calc(9rem+env(safe-area-inset-bottom))]"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('family.invite_member')} href="/family/members" />
                        <RoundButton icon={Pencil} label={t('shopping.edit_shop')} href={route('shopping.shops.aisles', shop.id)} />
                    </>
                }
                lead={<ShopLogo {...shop} className="size-8 rounded-[9px] text-sm" />}
                title={shop.name}
            >
                <ItemGroups
                    api={api}
                    sort="aisle"
                    aisles={aisles}
                    hideBought={catalog.hideBought}
                    members={catalog.members}
                    sub={(i) => [i.listName, i.note].filter(Boolean).join(' · ')}
                    onOpen={(item) => setTarget({ item })}
                />
                {api.items.length === 0 && <p className="text-muted-foreground py-10 text-center text-base">{t('shopping.nothing_to_buy')}</p>}
                <PendingAdds />
            </ModulePage>

            <BottomBar api={api} catalog={catalog} title={shop.name} shop={shop.name} onAdd={add} onCapture={capture.open} />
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
