import { Head } from '@inertiajs/react';

import { ArchivedCards } from '@/components/list-sheets';
import { ModulePage } from '@/components/module-ui';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { listIcon } from '@/lib/shopping';

type List = { id: number; name: string; icon: string; itemCount: number; archivedAt: string };

/** Archived lists (design S3a): Restore puts one back; opening it shows its items and, under its pencil, Delete. */
export default function ArchivedLists({ lists }: { lists: List[] }) {
    const t = useT();
    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('lists.archived_lists'), href: '/m/shopping/archived' },
            ]}
        >
            <Head title={t('lists.archived_lists')} />
            <ModulePage back="/m/shopping/lists" title={t('lists.archived_lists')}>
                <ArchivedCards
                    ns="shopping"
                    tile={listIcon}
                    lists={lists.map((l) => ({ ...l, count: t('shopping.n_items', { count: l.itemCount }) }))}
                />
            </ModulePage>
        </AppLayout>
    );
}
