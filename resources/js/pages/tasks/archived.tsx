import { Head } from '@inertiajs/react';

import { ArchivedCards } from '@/components/list-sheets';
import { ModulePage } from '@/components/module-ui';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { listIcon } from '@/lib/tasks';

type List = { id: number; name: string; icon: string; taskCount: number; archivedAt: string };

/** Archived lists (design yWIqm): Restore puts one back; opening it shows its tasks and, under its pencil, Delete. */
export default function ArchivedLists({ lists }: { lists: List[] }) {
    const t = useT();
    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.tasks'), href: '/m/tasks' },
                { title: t('lists.archived_lists'), href: '/m/tasks/archived' },
            ]}
        >
            <Head title={t('lists.archived_lists')} />
            <ModulePage back="/m/tasks/lists" title={t('lists.archived_lists')}>
                <ArchivedCards ns="tasks" tile={listIcon} lists={lists.map((l) => ({ ...l, count: t('tasks.n_tasks', { count: l.taskCount }) }))} />
            </ModulePage>
        </AppLayout>
    );
}
