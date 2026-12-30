import { Store } from 'lucide-react';
import { useState } from 'react';

import { type ListKind, type ListPrefs } from '@/components/list-sheets';
import { SheetRow } from '@/components/module-ui';
import { ShopPicker } from '@/components/shopping/shop-sheets';
import { useT } from '@/lib/i18n';
import { listIcon, type Catalog } from '@/lib/shopping';

/** What makes the shared list sheets (components/list-sheets) shopping lists: a default shop, and sorting by aisle. */
export const shoppingKind = (catalog: Catalog): ListKind => ({
    ns: 'shopping',
    icon: 'cart',
    tile: listIcon,
    sorts: ['aisle', 'az', 'added'],
    defaults: catalog.defaults,
    fresh: { store: catalog.defaults.shop },
    extra: (prefs, onChange, strong) => <ShopRow catalog={catalog} prefs={prefs} onPick={(store) => onChange({ store })} strong={strong} />,
});

function ShopRow({
    catalog,
    prefs,
    onPick,
    strong,
}: {
    catalog: Catalog;
    prefs: ListPrefs;
    onPick: (store: string | null) => void;
    strong?: boolean;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const store = prefs.store ?? null;
    return (
        <>
            <SheetRow
                icon={Store}
                label={t('shopping.default_shop')}
                value={store ?? t('lists.none')}
                strong={strong}
                onClick={() => setOpen(true)}
            />
            <ShopPicker
                open={open}
                onClose={() => setOpen(false)}
                catalog={catalog}
                title={t('shopping.default_shop')}
                none={t('lists.none')}
                help={t('shopping.list_shop_hint')}
                value={store}
                onPick={onPick}
            />
        </>
    );
}
