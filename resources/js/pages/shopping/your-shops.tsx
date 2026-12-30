import { Head, Link, router } from '@inertiajs/react';
import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ShopLogo } from '@/components/shopping/shop-logo';
import { NewShopSheet } from '@/components/shopping/shop-sheets';
import { SortableCard } from '@/components/shopping/sortable';
import { EYEBROW_SM, ShoppingPage, UndoToast } from '@/components/shopping/ui';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { type Shop, type Template } from '@/lib/shopping';

type Row = Shop & { toBuy: number };

// Your shops (design S3b), from Shopping settings: drag sets the order shops show up in (the Shops tab, the pickers, shop
// mode); a tap opens the shop (S3c). A merge lands here, with its Undo.
export default function YourShops({
    shops: server,
    templates,
    merged,
}: {
    shops: Row[];
    templates: Template[];
    merged: { name: string; token: string } | null;
}) {
    const t = useT();
    const [shops, setShops] = useState(server);
    useEffect(() => setShops(server), [server]); // an added shop, an undone merge
    const [adding, setAdding] = useState(false);
    const [toast, setToast] = useState(merged);
    useEffect(() => {
        setToast(merged);
        if (!merged) return;
        const id = setTimeout(() => setToast(null), 8000);
        return () => clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a background reload sends the same merge again as a new object
    }, [merged?.token]);
    const order = (next: Row[]) => {
        setShops(next);
        void save('post', route('shopping.shops.reorder'), { ids: next.map((s) => s.id) });
    };
    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.your_shops'), href: '/m/shopping/settings/shops' },
            ]}
        >
            <Head title={t('shopping.your_shops')} />
            <ShoppingPage className="gap-[22px]" back="/m/shopping/settings" title={t('shopping.your_shops')}>
                <section className="flex flex-col gap-2">
                    {shops.length > 1 && <h2 className={EYEBROW_SM}>{t('shopping.drag_to_reorder')}</h2>}
                    <SortableCard
                        rows={shops}
                        onOrder={order}
                        render={(s) => (
                            <Link href={route('shopping.shops.aisles', s.id)} prefetch className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-4">
                                <ShopLogo {...s} />
                                <span className="min-w-0 flex-1">
                                    <span className="text-primary block truncate text-base leading-[19px] font-semibold">{s.name}</span>
                                    <span className="text-muted-foreground mt-[3px] block truncate text-[13px] leading-4 font-medium">
                                        {s.toBuy ? t('shopping.n_to_buy', { count: s.toBuy }) : t('shopping.nothing_to_buy')}
                                    </span>
                                </span>
                                <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                            </Link>
                        )}
                        add={{ label: t('shopping.add_a_shop'), sub: t('shopping.add_a_shop_sub'), onClick: () => setAdding(true) }}
                    />
                    <p className="text-muted-foreground text-[13px] leading-[18px]">{t('shopping.remove_shop_hint')}</p>
                </section>
            </ShoppingPage>
            {toast && (
                <div className="fixed inset-x-0 bottom-[max(1.75rem,calc(0.5rem+env(safe-area-inset-bottom)))] z-30 md:bottom-6 md:left-(--sidebar-width)">
                    <div className="mx-auto w-full max-w-2xl px-4">
                        <UndoToast
                            onUndo={() => {
                                setToast(null);
                                router.post(route('shopping.shops.unmerge'), { token: toast.token }, { preserveScroll: true });
                            }}
                        >
                            {t('shopping.merged_into', { name: toast.name })}
                        </UndoToast>
                    </div>
                </div>
            )}
            <NewShopSheet open={adding} onClose={() => setAdding(false)} catalog={{ templates }} onCreated={() => {}} />
        </AppLayout>
    );
}
