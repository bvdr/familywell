import { Head } from '@inertiajs/react';
import { ArchiveRestore, ListChecks, Pencil, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { EditListSheet, type EditableList } from '@/components/list-sheets';
import { ModulePage, QuietLink, RoundButton } from '@/components/module-ui';
import { ShareSheet, type ShareState } from '@/components/share-sheet';
import { AddBar } from '@/components/tasks/add-bar';
import { taskKind } from '@/components/tasks/list-kind';
import { TaskFormSheet, type TaskTarget } from '@/components/tasks/task-form';
import { byDate, listLine, TaskGroups, TaskToast, useTasks, type Group } from '@/components/tasks/tasks';
import { useOptimistic } from '@/hooks/use-optimistic';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { isOverdue, type Task, type TaskCatalog } from '@/lib/tasks';

// A task list (design T2): what's for today, this week and later, done ones below, and the bar with Add a task and the
// mic. The person opens sharing, the pencil Edit list. Sorted another way (A to Z, as added) it's one card.
export default function ListDetail({
    list: serverList,
    canEdit,
    canDelete,
    share,
    tasks: serverTasks,
    catalog,
}: {
    list: EditableList;
    canEdit: boolean;
    canDelete: boolean;
    share: ShareState;
    tasks: Task[];
    catalog: TaskCatalog;
}) {
    const t = useT();
    // Edit list saves show at once by shadowing the server's list until the save settles.
    const edited = useOptimistic<Partial<EditableList>>();
    const list = { ...serverList, ...edited.get(serverList.id, {}) };
    const patch = (data: Record<string, unknown>, fields: Partial<EditableList>) => {
        edited.set(list.id, { ...edited.get(list.id, {}), ...fields });
        void save('patch', route('tasks.lists.update', list.id), data).then(() => edited.clear(list.id));
    };

    const api = useTasks(serverTasks, canEdit);
    const [target, setTarget] = useState<TaskTarget | null>(null);
    const [editing, setEditing] = useState(false);
    const [sharing, setSharing] = useState(false);
    const add = (title?: string) => setTarget({ listId: list.id, title });
    const adds = canEdit && !list.archived;
    useAddAction(adds ? () => add() : null, { label: 'add.page_task', icon: ListChecks });

    const sort = list.sort ?? catalog.defaults.sort;
    const dated = sort === 'date';
    const group = dated
        ? byDate(t)
        : (tasks: Task[]): Group[] => [
              { key: 'all', tasks: [...tasks].sort((a, b) => (sort === 'az' ? a.title.localeCompare(b.title) : a.id - b.id)) },
          ];

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.tasks'), href: '/m/tasks' },
                { title: list.name, href: route('tasks.show', list.id) },
            ]}
        >
            <Head title={list.name} />
            <ModulePage
                back="/m/tasks/lists"
                className="pb-[calc(9rem+env(safe-area-inset-bottom))]"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('lists.share_list')} onClick={() => setSharing(true)} />
                        {canEdit && <RoundButton icon={Pencil} label={t('lists.edit_list')} onClick={() => setEditing(true)} />}
                    </>
                }
                title={list.name}
            >
                {list.archived && canEdit && (
                    <QuietLink icon={ArchiveRestore} onClick={() => patch({ archived: false }, { archived: false })}>
                        {t('lists.archived_restore')}
                    </QuietLink>
                )}
                <TaskGroups
                    api={api}
                    hideDone={catalog.hideDone}
                    members={catalog.members}
                    group={group}
                    line={(x) => ({ text: listLine(t, x, dated), late: !!x.dueDate && isOverdue(x.dueDate) })}
                    onOpen={(task) => canEdit && setTarget({ task })}
                />
                {api.tasks.length === 0 && (
                    <p className="text-muted-foreground py-10 text-center text-base">{t(adds ? 'tasks.empty_tasks' : 'tasks.empty_tasks_short')}</p>
                )}
            </ModulePage>

            {adds ? (
                <AddBar api={api} placeholder={t('tasks.add_task_placeholder')} onAdd={add} />
            ) : (
                <div className="fixed inset-x-0 bottom-8 z-30 md:left-(--sidebar-width)">
                    <div className="mx-auto w-full max-w-2xl px-4">
                        <TaskToast api={api} />
                    </div>
                </div>
            )}
            <TaskFormSheet target={target} onClose={() => setTarget(null)} catalog={catalog} api={api} />
            <EditListSheet
                open={editing}
                onClose={() => setEditing(false)}
                kind={taskKind(catalog, share?.canManage)}
                list={list}
                canDelete={canDelete}
                patch={patch}
            />
            {share && <ShareSheet open={sharing} onOpenChange={setSharing} share={share} eventName={list.name} />}
        </AppLayout>
    );
}
