import { Head, usePage } from '@inertiajs/react';
import { ListChecks, Pencil, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';

import { MemberAvatar } from '@/components/member-avatar';
import { ModulePage, RoundButton } from '@/components/module-ui';
import { AddBar } from '@/components/tasks/add-bar';
import { TaskFormSheet, type TaskTarget } from '@/components/tasks/task-form';
import { byDate, TaskGroups, useTasks } from '@/components/tasks/tasks';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { useT } from '@/lib/i18n';
import { type Task, type TaskCatalog, type TaskMember } from '@/lib/tasks';
import { type SharedData } from '@/types';

// One person's tasks (design L2v6I), from every list you can see and from none; person null = the ones nobody has taken.
// A new task added here is theirs.
export default function PersonTasks({ person, tasks: serverTasks, catalog }: { person: TaskMember | null; tasks: Task[]; catalog: TaskCatalog }) {
    const t = useT();
    const me = usePage<SharedData>().props.auth.user.id;
    const api = useTasks(serverTasks);
    const [target, setTarget] = useState<TaskTarget | null>(null);
    const add = (title?: string) => setTarget({ assignedTo: person?.id ?? null, title });
    useAddAction(() => add(), { label: 'add.page_task', icon: ListChecks });
    const mine = person?.id === me;
    const name = !person ? t('lists.anyone') : mine ? t('tasks.you') : person.name;

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.tasks'), href: '/m/tasks' },
                { title: name, href: route('tasks.people.show', person?.id ?? 'anyone') },
            ]}
        >
            <Head title={name} />
            <ModulePage
                back="/m/tasks/people"
                className="pb-[calc(9rem+env(safe-area-inset-bottom))]"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('family.invite_member')} href="/family/members" />
                        {/* Your own name and photo are in your settings; the others are managed under Members. */}
                        {person && <RoundButton icon={Pencil} label={t('common.edit')} href={mine ? '/settings/profile' : '/family/members'} />}
                    </>
                }
                lead={
                    person ? (
                        <MemberAvatar userId={person.id} name={person.name} className="size-8 text-[15px] font-bold! tracking-normal" />
                    ) : (
                        <span className="bg-surface flex size-8 shrink-0 items-center justify-center rounded-full">
                            <Users className="size-4" />
                        </span>
                    )
                }
                title={name}
            >
                <TaskGroups
                    api={api}
                    hideDone={catalog.hideDone}
                    members={catalog.members}
                    group={byDate(t)}
                    faces="done"
                    line={(x) => ({ text: x.listName ?? '' })}
                    onOpen={(task) => setTarget({ task })}
                />
                {api.tasks.length === 0 && <p className="text-muted-foreground py-10 text-center text-base">{t('tasks.nothing_to_do')}</p>}
            </ModulePage>
            <AddBar
                api={api}
                placeholder={person && !mine ? t('tasks.add_task_for', { name: person.name.split(' ')[0] }) : t('tasks.add_task_placeholder')}
                onAdd={add}
            />
            <TaskFormSheet target={target} onClose={() => setTarget(null)} catalog={catalog} api={api} />
        </AppLayout>
    );
}
