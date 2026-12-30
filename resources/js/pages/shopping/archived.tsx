import { Head, Link } from '@inertiajs/react';

import { CARD, ShoppingPage } from '@/components/shopping/ui';
import { useOptimistic } from '@/hooks/use-optimistic';
import AppLayout from '@/layouts/app-layout';
import { appLocale, useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { listIcon } from '@/lib/shopping';

type List = { id: number; name: string; icon: string; itemCount: number; archivedAt: string };

/** Archived lists (design S3a): Restore puts one back; opening it shows its items and, under its pencil, Delete. */
export default function ArchivedLists({ lists }: { lists: List[] }) {
    const t = useT();
    const restored = useOptimistic<boolean>();
    const shown = lists.filter((l) => !restored.get(l.id, false));
    const restore = (l: List) => {
        restored.set(l.id, true);
        void save('patch', route('shopping.lists.update', l.id), { archived: false }).then(() => restored.clear(l.id));
    };
    const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' });
    return (
        <AppLayout
            hideMobileHeader
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.archived_lists'), href: '/m/shopping/archived' },
            ]}
        >
            <Head title={t('shopping.archived_lists')} />
            <ShoppingPage back="/m/shopping/lists" title={t('shopping.archived_lists')}>
                {shown.length > 0 && (
                    <div className={`${CARD} divide-border divide-y`}>
                        {shown.map((l) => {
                            const Icon = listIcon(l.icon);
                            return (
                                <div key={l.id} className="flex items-center gap-3 pr-4">
                                    <Link href={route('shopping.show', l.id)} prefetch className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4">
                                        <span className="bg-surface text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                                            <Icon className="size-5" />
                                        </span>
                                        <span className="min-w-0">
                                            <span className="text-primary block truncate text-base font-semibold">{l.name}</span>
                                            <span className="text-muted-foreground block truncate text-[13px]">
                                                {t('shopping.n_items', { count: l.itemCount })} · {day(l.archivedAt)}
                                            </span>
                                        </span>
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={() => restore(l)}
                                        aria-label={`${t('shopping.restore')}: ${l.name}`}
                                        className="bg-surface text-primary min-h-9 shrink-0 rounded-full px-4 text-sm font-semibold"
                                    >
                                        {t('shopping.restore')}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
                <p className="text-muted-foreground px-1 text-sm leading-normal">
                    {t(shown.length ? 'shopping.archived_help' : 'shopping.archived_none')}
                </p>
            </ShoppingPage>
        </AppLayout>
    );
}
