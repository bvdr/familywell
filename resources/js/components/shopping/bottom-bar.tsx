import { usePage } from '@inertiajs/react';
import { Camera, Check, ClipboardPaste, Mic, Plus, ShoppingBasket, Store, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { type CaptureMode } from '@/components/shopping/capture';
import { type ItemsApi } from '@/components/shopping/items';
import { UndoToast } from '@/components/shopping/ui';
import { useT } from '@/lib/i18n';
import { aisleIcon, aislesOf, availableAt, groupByAisle, shopOf, type Catalog, type Item } from '@/lib/shopping';
import { cn } from '@/lib/utils';

/** "Bananas in the cart · Undo", after a tick. */
export function BoughtToast({ api }: { api: ItemsApi }) {
    const t = useT();
    const { toast, setBought } = api;
    if (!toast) return null;
    // Set, not toggle: `toast` is the item as it was before the tick, so once the tick has saved it reads as not bought.
    return <UndoToast onUndo={() => setBought(toast, false)}>{t('shopping.in_the_cart', { name: toast.name })}</UndoToast>;
}

// The bar at the bottom of a list and a shop (S2, S2c), where the thumb is: Add item, a photo of a list, the mic, and the
// basket that starts shop mode. Those pages have no tab bar (Back is the way out), so it's fixed to the bottom at every
// width, over the content column; the page's bottom padding keeps the last row clear of it.
export function BottomBar({
    api,
    catalog,
    title,
    shop,
    onAdd,
    onCapture,
}: {
    api: ItemsApi;
    catalog: Catalog;
    title: string;
    shop?: string; // inside a shop: shop mode is for this one only
    onAdd: () => void;
    onCapture: (from: CaptureMode) => void;
}) {
    const t = useT();
    const [shopping, setShopping] = useState(false);
    // Reading a photo needs the AI reader. Where it isn't set up (self-hosted) the button pastes a list instead.
    const photos = !!usePage<{ aiAdd?: boolean }>().props.aiAdd;
    const round = 'flex size-10 shrink-0 items-center justify-center rounded-full';
    return (
        <>
            <div className="fixed inset-x-0 bottom-0 z-30 md:left-(--sidebar-width)">
                <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pb-[max(2rem,calc(1rem+env(safe-area-inset-bottom)))]">
                    {!shopping && <BoughtToast api={api} />}
                    <div className="flex items-center gap-2.5">
                        <div className="bg-surface-card flex h-14 min-w-0 flex-1 items-center gap-2 rounded-full border pr-[7px] pl-[17px] shadow-[var(--shadow-fw-md)]">
                            <button
                                type="button"
                                onClick={onAdd}
                                className="text-muted-foreground flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-base font-medium"
                            >
                                <Plus className="text-primary size-5 shrink-0" />
                                <span className="truncate">{t('shopping.add_item_placeholder')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onCapture(photos ? 'photo' : 'paste')}
                                aria-label={t(photos ? 'shopping.add_by_photo' : 'shopping.paste_list')}
                                className={`bg-surface text-primary ${round}`}
                            >
                                {photos ? <Camera className="size-[18px]" /> : <ClipboardPaste className="size-[18px]" />}
                            </button>
                            <button
                                type="button"
                                onClick={() => onCapture('voice')}
                                aria-label={t('shopping.add_by_voice')}
                                className={`bg-primary text-accent-strong ${round}`}
                            >
                                <Mic className="size-[18px]" />
                            </button>
                        </div>
                        {api.items.some((i) => !api.isBought(i)) && (
                            <button
                                type="button"
                                onClick={() => setShopping(true)}
                                aria-label={t('shopping.start_shopping')}
                                className="bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground flex size-14 shrink-0 items-center justify-center rounded-full border-2 shadow-[var(--shadow-fw-md)]"
                            >
                                <ShoppingBasket className="size-[22px]" />
                            </button>
                        )}
                    </div>
                </div>
            </div>
            {shopping && <ShopMode api={api} catalog={catalog} title={title} shop={shop} onClose={() => setShopping(false)} />}
        </>
    );
}

/** "Keep screen on in shop mode" (Shopping settings). The browser drops the lock when the app is hidden: ask again on return. */
function useWakeLock(on: boolean) {
    useEffect(() => {
        if (!on || !('wakeLock' in navigator)) return;
        let lock: WakeLockSentinel | null = null;
        let done = false;
        const ask = () => {
            if (document.visibilityState !== 'visible') return;
            navigator.wakeLock.request('screen').then(
                (l) => (done ? void l.release() : (lock = l)),
                () => {}, // refused (low battery): the screen just sleeps as usual
            );
        };
        ask();
        document.addEventListener('visibilitychange', ask);
        return () => {
            done = true;
            document.removeEventListener('visibilitychange', ask);
            void lock?.release();
        };
    }, [on]);
}

// Shop mode: a full-screen, big-tap run through the aisles. On a list with more than one shop, chips switch between All
// and each shop; '' stands for items with no shop. A portal, so it covers the tab bar and the page's own layers.
function ShopMode({ api, catalog, title, shop, onClose }: { api: ItemsApi; catalog: Catalog; title: string; shop?: string; onClose: () => void }) {
    const t = useT();
    useWakeLock(catalog.keepAwake);
    const { items, isBought, toggle } = api;
    const left = items.filter((i) => !isBought(i));
    const order = (s: string) => (s === '' ? Infinity : catalog.shops.findIndex((x) => x.name === s)); // Your shops' order
    const shops =
        shop !== undefined ? [shop] : [...new Set(left.flatMap((i) => [shopOf(i) ?? '', ...i.altStores]))].sort((a, b) => order(a) - order(b));
    const [at, setAt] = useState<string | null>(shops.length === 1 ? shops[0] : null); // null = all shops
    const here = (i: Item, s: string) => (s === '' ? !shopOf(i) : availableAt(i, s));
    const runs = (at === null ? shops : [at])
        // In "All" an item shows once, under its own shop.
        .map((s) => ({ shop: s, items: left.filter((i) => (at === null ? (shopOf(i) ?? '') === s : here(i, s))) }))
        .filter((r) => r.items.length > 0);
    const done = items.filter((i) => isBought(i) && (at === null || here(i, at)));
    const eyebrow = 'text-primary-foreground/65 font-mono text-xs font-semibold tracking-[0.1em] uppercase';
    const name = (s: string | null) => (s === null ? t('shopping.all_shops') : s || t('shopping.any_shop'));

    return createPortal(
        <div className="bg-primary text-primary-foreground fixed inset-0 z-[60] flex flex-col">
            <div className="mx-auto w-full max-w-2xl px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-4">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className={eyebrow}>{t('shopping.focus_mode')}</p>
                        <h2 className="font-display mt-1 truncate text-2xl font-bold">{title}</h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('shopping.exit_shopping_mode')}
                        className="bg-primary-foreground/10 flex size-11 shrink-0 items-center justify-center rounded-full"
                    >
                        <X className="size-5" />
                    </button>
                </div>
                {shops.length > 1 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                        {[null, ...shops].map((s) => (
                            <button
                                key={String(s)}
                                type="button"
                                onClick={() => setAt(s)}
                                aria-pressed={at === s}
                                className={cn(
                                    'min-h-9 rounded-full px-3.5 text-sm font-semibold',
                                    at === s ? 'bg-accent-strong text-accent-strong-foreground' : 'bg-primary-foreground/15',
                                )}
                            >
                                {name(s)}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            <div className="flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
                    {runs.map((r) => (
                        <div key={r.shop} className="flex flex-col gap-4">
                            {at === null && shops.length > 1 && (
                                <p className="flex items-center gap-1.5 text-base font-semibold">
                                    <Store className="size-4" /> {name(r.shop)}
                                </p>
                            )}
                            {groupByAisle(r.items, aislesOf(catalog, r.shop || null), t('shopping.other')).map((g) => {
                                const Icon = aisleIcon(g.aisle.icon);
                                return (
                                    <section key={g.aisle.slug} className="flex flex-col gap-2">
                                        <h3 className={`${eyebrow} flex items-center gap-1.5`}>
                                            <Icon className="size-3.5" /> {g.aisle.name}
                                        </h3>
                                        {g.items.map((i) => (
                                            <button
                                                key={i.id}
                                                type="button"
                                                onClick={() => toggle(i)}
                                                className="border-primary-foreground/20 flex w-full items-center gap-3 rounded-2xl border p-4 text-left"
                                            >
                                                <span className="border-primary-foreground/50 size-7 shrink-0 rounded-full border-2" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-lg font-semibold break-words">{i.name}</span>
                                                    {i.note && <span className="text-primary-foreground/65 block text-sm break-words">{i.note}</span>}
                                                </span>
                                                {i.quantity && <span className="max-w-[40%] shrink-0 truncate text-lg font-bold">{i.quantity}</span>}
                                            </button>
                                        ))}
                                    </section>
                                );
                            })}
                        </div>
                    ))}
                    {runs.length === 0 && <p className="py-10 text-center text-base">{t('shopping.everything_done')}</p>}
                    {done.length > 0 && (
                        <section className="flex flex-col">
                            <h3 className={eyebrow}>{t('shopping.bought_heading')}</h3>
                            {done.map((i) => (
                                <button
                                    key={i.id}
                                    type="button"
                                    onClick={() => toggle(i)}
                                    className="flex w-full items-center gap-3 p-4 text-left opacity-65"
                                >
                                    <span className="bg-accent-strong text-accent-strong-foreground flex size-7 shrink-0 items-center justify-center rounded-full">
                                        <Check className="size-4" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-lg">{i.name}</span>
                                </button>
                            ))}
                        </section>
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
}
