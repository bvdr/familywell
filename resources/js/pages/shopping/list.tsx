import { Head, router } from '@inertiajs/react';
import { ArchiveRestore, Pencil, ShoppingCart, UserPlus, WandSparkles } from 'lucide-react';
import { useState } from 'react';

import { EditListSheet, type EditableList } from '@/components/list-sheets';
import { ModulePage, QuietLink, RoundButton } from '@/components/module-ui';
import { ShareSheet, type ShareState } from '@/components/share-sheet';
import { BottomBar } from '@/components/shopping/bottom-bar';
import { useCapture } from '@/components/shopping/capture';
import { ItemSheet, type ItemTarget } from '@/components/shopping/item-sheet';
import { ItemGroups, useShoppingItems } from '@/components/shopping/items';
import { shoppingKind } from '@/components/shopping/list-kind';
import { useOptimistic } from '@/hooks/use-optimistic';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { aislesOf, type Catalog, type Item, type Member, type Sort } from '@/lib/shopping';
import { PendingAdds } from '@/lib/shopping-outbox';

type List = EditableList & { store: string | null; sort: Sort | null; visibility: string };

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
    const list: List = { ...serverList, ...(edited.get(serverList.id, {}) as Partial<List>) };
    const patch = (data: Record<string, unknown>, fields: Partial<EditableList>) => {
        edited.set(list.id, { ...edited.get(list.id, {}), ...fields });
        void save('patch', route('shopping.lists.update', list.id), data).then(() => edited.clear(list.id));
    };
    // The item sheet's lists are the ones you can add to; an archived one isn't, but its items still say they're on it.
    const catalog = serverCatalog.lists.some((l) => l.id === list.id)
        ? serverCatalog
        : { ...serverCatalog, lists: [{ ...list, people: list.visibility === 'family' ? null : members.map((m) => m.id) }, ...serverCatalog.lists] };

    const api = useShoppingItems(serverItems);
    const bought = api.items.filter(api.isBought).length;
    const aisles = aislesOf(catalog, list.store);
    const [target, setTarget] = useState<ItemTarget | null>(null);
    const [editing, setEditing] = useState(false);
    const [sharing, setSharing] = useState(false);
    const capture = useCapture({ api, aisles, name: list.name, listId: list.id, store: null });
    const add = () => setTarget({ listId: list.id });
    useAddAction(list.archived ? null : add, { label: 'add.page_shopping_item', icon: ShoppingCart, direct: true });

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
            <ModulePage
                back="/m/shopping/lists"
                className="pb-[calc(9rem+env(safe-area-inset-bottom))]"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('lists.share_list')} onClick={() => setSharing(true)} />
                        <RoundButton icon={Pencil} label={t('lists.edit_list')} onClick={() => setEditing(true)} />
                    </>
                }
                title={list.name}
            >
                {list.archived && (
                    <QuietLink icon={ArchiveRestore} onClick={() => patch({ archived: false }, { archived: false })}>
                        {t('lists.archived_restore')}
                    </QuietLink>
                )}
                <ItemGroups
                    api={api}
                    sort={list.sort ?? catalog.defaults.sort}
                    aisles={aisles}
                    hideBought={catalog.hideBought}
                    members={members}
                    // Only the note, as designed: the shop is in the item's sheet, and the shop's own page gathers its items.
                    sub={(i) => i.note ?? ''}
                    onOpen={(item) => setTarget({ item })}
                />
                {api.items.length === 0 && <p className="text-muted-foreground py-10 text-center text-base">{t('shopping.no_items_yet')}</p>}
                <PendingAdds />
            </ModulePage>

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
                kind={shoppingKind(catalog)}
                list={list}
                canDelete={canDelete}
                patch={patch}
                cleanNow={(close) =>
                    bought > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                router.post(route('shopping.lists.clear-bought', list.id), {}, { preserveScroll: true });
                                close();
                            }}
                            className="bg-surface-card text-primary flex min-h-12 items-center justify-center gap-2 rounded-2xl border text-base font-semibold"
                        >
                            <WandSparkles className="size-4" /> {t('shopping.clear_bought_now', { count: bought })}
                        </button>
                    )
                }
            />
            {share && <ShareSheet open={sharing} onOpenChange={setSharing} share={share} eventName={list.name} />}
            {capture.overlay}
        </AppLayout>
    );
}
