import { Check, CircleCheck, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { MemberAvatar } from '@/components/member-avatar';
import { CARD, EYEBROW, LINES } from '@/components/shopping/ui';
import { useOptimistic } from '@/hooks/use-optimistic';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { aisleIcon, groupByAisle, type Aisle, type Item, type Member, type Sort } from '@/lib/shopping';
import { newClientKey, saveTick, useQueuedBought } from '@/lib/shopping-outbox';
import { cn } from '@/lib/utils';

export type ItemsApi = ReturnType<typeof useShoppingItems>;

// The items on screen, with every tick / edit / delete applied at once and saved in the background: what the Items tab,
// a list and a shop share. Render `items` and isBought(), never the raw props.
export function useShoppingItems(server: Item[]) {
    const bought = useOptimistic<boolean>();
    const removed = useOptimistic<boolean>();
    const edited = useOptimistic<Partial<Item>>();
    // A tick queued offline (lib/shopping-outbox) wins over everything until it has synced.
    const queued = useQueuedBought();
    const items = server.filter((i) => !removed.get(i.id, false)).map((i) => (edited.has(i.id) ? { ...i, ...edited.get(i.id, {}) } : i));
    const isBought = (i: Item) => queued.get(i.id) ?? bought.get(i.id, i.bought);

    // "Bananas in the cart · Undo" after a tick: a few seconds, or until the next one.
    const [toast, setToast] = useState<Item | null>(null);
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(id);
    }, [toast]);

    // Sends the new value, not a bare toggle: a queued tick that replays (or a fast double tap) sets, never flips.
    const setBought = (i: Item, next: boolean) => {
        bought.set(i.id, next);
        setToast(next ? i : null);
        void saveTick({
            kind: 'bought',
            key: newClientKey(),
            method: 'patch',
            url: route('shopping.items.update', i.id),
            data: { bought: next },
            itemId: i.id,
        }).then(() => bought.clear(i.id));
    };
    const toggle = (i: Item) => setBought(i, !isBought(i));
    const remove = (id: number) => {
        removed.set(id, true);
        void save('delete', route('shopping.items.destroy', id)).then(() => removed.clear(id));
    };
    /** `payload` is what the controller takes, `fields` the same change in the Item's own shape, shown right away. */
    const saveItem = (id: number, payload: Record<string, unknown>, fields: Partial<Item>) => {
        edited.set(id, { ...edited.get(id, {}), ...fields });
        void save('patch', route('shopping.items.update', id), payload).then(() => edited.clear(id));
    };
    return { items, isBought, setBought, toggle, remove, saveItem, toast };
}

function Row({
    item,
    done,
    sub,
    member,
    onToggle,
    onOpen,
}: {
    item: Item;
    done: boolean;
    sub: string;
    member?: Member;
    onToggle: () => void;
    onOpen: () => void;
}) {
    const t = useT();
    return (
        <div className={cn('flex min-h-[54px] items-stretch pr-4', done && 'opacity-55')}>
            {/* The whole left edge ticks, so the target is bigger than the circle. */}
            <button
                type="button"
                onClick={onToggle}
                aria-label={`${t(done ? 'shopping.mark_not_bought' : 'shopping.mark_bought')}: ${item.name}`}
                className="flex shrink-0 items-center py-3 pr-3.5 pl-4"
            >
                <span
                    className={cn(
                        'flex size-[26px] items-center justify-center rounded-full border-2',
                        done ? 'border-primary bg-primary text-accent-strong' : 'border-primary/90',
                    )}
                >
                    {done && <Check className="size-4" />}
                </span>
            </button>
            <button type="button" onClick={onOpen} className={cn('flex min-w-0 flex-1 items-center gap-2 text-left', sub ? 'py-3.5' : 'py-[13px]')}>
                <span className="mr-1.5 min-w-0 flex-1">
                    <span className={cn('block truncate text-base leading-[19px] font-semibold', done ? 'text-muted-foreground' : 'text-primary')}>
                        {item.name}
                    </span>
                    {sub && <span className="text-muted-foreground mt-[3px] block truncate text-[13px] leading-4 font-medium">{sub}</span>}
                </span>
                {item.quantity && (
                    <span
                        className={cn(
                            'max-w-[45%] shrink-0 truncate text-[19px] leading-[23px] font-bold',
                            done ? 'text-muted-foreground' : 'text-primary',
                        )}
                    >
                        {item.quantity}
                    </span>
                )}
                {member && <MemberAvatar userId={member.id} name={member.name} className="border-surface-card size-7 border-2 text-xs font-bold!" />}
            </button>
        </div>
    );
}

// Items in white cards: one per aisle in walking order (sort 'aisle'), else a single card. With Hide bought on (Shopping
// settings) the ticked ones leave for a faded Bought card at the end; off, they stay where they are, faded.
export function ItemGroups({
    api,
    sort,
    aisles,
    hideBought,
    members,
    sub,
    onOpen,
}: {
    api: ItemsApi;
    sort: Sort;
    aisles: Aisle[];
    hideBought: boolean;
    members: Member[];
    sub: (i: Item) => string;
    onOpen: (i: Item) => void;
}) {
    const t = useT();
    const { items, isBought } = api;
    const shown = hideBought ? items.filter((i) => !isBought(i)) : items;
    const done = hideBought ? items.filter(isBought) : [];
    const card = (xs: Item[], bought = false) => (
        // The Bought card fades as a whole; a ticked row that stays in place fades on its own (Row).
        <div className={cn(CARD, LINES, bought && 'opacity-55 [&>*]:opacity-100')}>
            {xs.map((i) => (
                <Row
                    key={i.id}
                    item={i}
                    done={isBought(i)}
                    sub={sub(i)}
                    member={members.find((m) => m.id === i.assignedTo)}
                    onToggle={() => api.toggle(i)}
                    onOpen={() => onOpen(i)}
                />
            ))}
        </div>
    );
    return (
        <>
            {sort === 'aisle'
                ? groupByAisle(shown, aisles, t('shopping.other')).map((g) => (
                      <section key={g.aisle.slug} className="flex flex-col gap-2.5">
                          <GroupLabel icon={aisleIcon(g.aisle.icon)} name={g.aisle.name} count={g.items.filter((i) => !isBought(i)).length} />
                          {card(g.items)}
                      </section>
                  ))
                : shown.length > 0 && card(sort === 'az' ? [...shown].sort((a, b) => a.name.localeCompare(b.name)) : shown)}
            {done.length > 0 && (
                <section className="flex flex-col gap-2.5">
                    <GroupLabel icon={CircleCheck} name={t('shopping.bought_heading')} count={done.length} muted />
                    {card(done, true)}
                </section>
            )}
        </>
    );
}

function GroupLabel({ icon: Icon, name, count, muted }: { icon: LucideIcon; name: string; count: number; muted?: boolean }) {
    return (
        <h2 className={`${EYEBROW} flex items-center gap-2 px-1`}>
            <Icon className="size-[15px] shrink-0" /> <span className="min-w-0 truncate">{name}</span>
            <span className={cn('ml-auto tracking-normal tabular-nums', !muted && 'text-primary')}>{count}</span>
        </h2>
    );
}
