import { Head } from '@inertiajs/react';
import { ArchiveRestore, Pencil, ShoppingCart, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { ShareSheet, type ShareState } from '@/components/share-sheet';
import { BottomBar } from '@/components/shopping/bottom-bar';
import { useCapture } from '@/components/shopping/capture';
import { ItemSheet, type ItemTarget } from '@/components/shopping/item-sheet';
import { ItemGroups, useShoppingItems } from '@/components/shopping/items';
import { EditListSheet, type EditableList } from '@/components/shopping/list-sheets';
import { QuietLink, RoundButton, ShoppingPage } from '@/components/shopping/ui';
import { useOptimistic } from '@/hooks/use-optimistic';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { aislesOf, shopOf, type Catalog, type Item, type Member } from '@/lib/shopping';
import { PendingAdds } from '@/lib/shopping-outbox';

type List = EditableList & { visibility: string };

// A shopping list (design S2): its items by aisle, bought ones below, and the bar with Add item / photo / mic / basket.
// The person opens sharing, the pencil Edit list (S2b).
export default function ListDetail({
    list: serverList,
    canDelete,
    share,
    items: serverItems,
    members,
    catalog: serverCatalog,
}: {
    list: List;
    canDelete: boolean;
    share: ShareState;
    items: Item[];
    members: Member[];
    catalog: Catalog;
}) {
    const t = useT();
    // Edit list saves show at once by shadowing the server's list until the save settles.
    const edited = useOptimistic<Partial<EditableList>>();
    const list: List = { ...serverList, ...edited.get(serverList.id, {}) };
    const patch = (data: Record<string, unknown>, fields: Partial<EditableList>) => {
        edited.set(list.id, { ...edited.get(list.id, {}), ...fields });
        void save('patch', route('shopping.lists.update', list.id), data).then(() => edited.clear(list.id));
    };
    // The item sheet's lists are the ones you can add to; an archived one isn't, but its items still say they're on it.
    const catalog = serverCatalog.lists.some((l) => l.id === list.id)
        ? serverCatalog
        : { ...serverCatalog, lists: [{ ...list, people: list.visibility === 'family' ? null : members.map((m) => m.id) }, ...serverCatalog.lists] };

    const api = useShoppingItems(serverItems);
    const aisles = aislesOf(catalog, list.store);
    const [target, setTarget] = useState<ItemTarget | null>(null);
    const [editing, setEditing] = useState(false);
    const [sharing, setSharing] = useState(false);
    const capture = useCapture({ api, aisles, name: list.name, listId: list.id, store: null });
    const add = () => setTarget({ listId: list.id });
    useAddAction(list.archived ? null : add, { label: 'add.page_shopping_item', icon: ShoppingCart });

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: list.name, href: route('shopping.show', list.id) },
            ]}
        >
            <Head title={list.name} />
            <ShoppingPage
                back="/m/shopping/lists"
                className="pb-[calc(9rem+env(safe-area-inset-bottom))]"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('shopping.share_list')} onClick={() => setSharing(true)} />
                        <RoundButton icon={Pencil} label={t('shopping.edit_list')} onClick={() => setEditing(true)} />
                    </>
                }
                title={list.name}
            >
                {list.archived && (
                    <QuietLink icon={ArchiveRestore} onClick={() => patch({ archived: false }, { archived: false })}>
                        {t('shopping.archived_restore')}
                    </QuietLink>
                )}
                <ItemGroups
                    api={api}
                    sort={list.sort ?? catalog.defaults.sort}
                    aisles={aisles}
                    hideBought={catalog.hideBought}
                    members={members}
                    // The note, and the item's shop when it isn't the list's own.
                    sub={(i) => [i.note, shopOf(i) !== list.store && shopOf(i)].filter(Boolean).join(' · ')}
                    onOpen={(item) => setTarget({ item })}
                />
                {api.items.length === 0 && <p className="text-muted-foreground py-10 text-center text-base">{t('shopping.no_items_yet')}</p>}
                <PendingAdds />
            </ShoppingPage>

            {!list.archived && <BottomBar api={api} catalog={catalog} title={list.name} onAdd={add} onCapture={capture.open} />}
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
            <EditListSheet
                open={editing}
                onClose={() => setEditing(false)}
                list={list}
                catalog={catalog}
                boughtCount={api.items.filter(api.isBought).length}
                canDelete={canDelete}
                patch={patch}
            />
            {share && <ShareSheet open={sharing} onOpenChange={setSharing} share={share} eventName={list.name} />}
            {capture.overlay}
        </AppLayout>
    );
}
