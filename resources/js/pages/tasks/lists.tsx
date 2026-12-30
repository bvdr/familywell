import { Head, usePage } from '@inertiajs/react';
import { Archive, ListChecks, Lock, Settings, UserPlus, UserRound, Users } from 'lucide-react';
import { useState } from 'react';

import { MemberAvatar } from '@/components/member-avatar';
import { EmptyHint, IconTile, ModulePage, NavCard, QuietLink, RoundButton, useView, ViewTabs } from '@/components/module-ui';
import { TaskFormSheet, type TaskTarget } from '@/components/tasks/task-form';
import { personOf, TaskGroups, TaskToast, useTasks, type Group } from '@/components/tasks/tasks';
import AppLayout from '@/layouts/app-layout';
import { useAddAction } from '@/lib/add-action';
import { openNewOnArrival } from '@/lib/create-intent';
import { useT } from '@/lib/i18n';
import { dueText, isOverdue, listIcon, type Task, type TaskCatalog } from '@/lib/tasks';
import { type SharedData } from '@/types';

type View = 'tasks' | 'lists' | 'people';
type List = { id: number; name: string; icon: string; visibility: string; total: number; done: number };
type Person = { id: number | null; total: number; done: number }; // id null = Anyone

// Tasks (design T0 to T1, l8eUU, R4DG7b): one page with Tasks, Lists and People. It starts with a hint to add something;
// Lists joins with the first list, People once somebody else has a task. It reopens on the tab used last unless the URL
// names one.
export default function Tasks({
    initialView,
    tasks: serverTasks,
    lists,
    archivedCount,
    people,
    catalog,
}: {
    initialView: 'lists' | 'people' | null;
    tasks: Task[];
    lists: List[];
    archivedCount: number;
    people: Person[];
    catalog: TaskCatalog;
}) {
    const t = useT();
    const me = usePage<SharedData>().props.auth.user.id;
    const api = useTasks(serverTasks);
    const [target, setTarget] = useState<TaskTarget | null>(() => (openNewOnArrival() ? {} : null));
    useAddAction(() => setTarget({}), { label: 'add.page_task', icon: ListChecks });

    const tabs: { key: View; label: string }[] = [{ key: 'tasks', label: t('tasks.tab_tasks') }];
    // An archive with no list left keeps its tab: the way back to it is there.
    if (lists.length || archivedCount) tabs.push({ key: 'lists', label: t('tasks.tab_lists') });
    if (people.some((p) => p.id !== me)) tabs.push({ key: 'people', label: t('tasks.tab_people') });
    const [view, setView] = useView('familywell:tasksTab', initialView, tabs);

    const others = catalog.members.filter((m) => m.id !== me);
    const known = new Set(catalog.members.map((m) => m.id));
    // Yours, then each person's, then what nobody has taken (someone who left the family counts as nobody).
    const byPerson = (tasks: Task[]): Group[] => {
        const of = (x: Task) => {
            const p = personOf(x, tasks);
            return p !== null && known.has(p) ? p : null;
        };
        const groups: Group[] = [
            { key: 'me', label: t('tasks.mine'), icon: UserRound, tasks: tasks.filter((x) => of(x) === me) },
            ...others.map((m) => ({ key: String(m.id), label: m.name, icon: UserRound, tasks: tasks.filter((x) => of(x) === m.id) })),
            { key: 'anyone', label: t('lists.anyone'), icon: Users, tasks: tasks.filter((x) => of(x) === null) },
        ].filter((g) => g.tasks.length);
        // Only your own tasks and no lists yet: one plain card, there's nothing to tell apart.
        return groups.length === 1 && groups[0].key === 'me' && tabs.length === 1 ? [{ key: 'me', tasks: groups[0].tasks }] : groups;
    };
    const stats = (id: number | null) => people.find((p) => p.id === id) ?? { id, total: 0, done: 0 };
    const cards = [
        { id: me as number | null, name: t('tasks.you'), face: catalog.members.find((m) => m.id === me)?.name ?? '' },
        ...others.map((m) => ({ id: m.id as number | null, name: m.name, face: m.name })),
        { id: null, name: t('lists.anyone'), face: '' },
    ].map((p) => ({ ...p, ...stats(p.id) }));
    // Whoever has nothing fades to the bottom; Anyone only shows while there's something to take.
    const busy = cards.filter((p) => p.total > 0);
    const idle = cards.filter((p) => p.total === 0 && p.id !== null);

    return (
        <AppLayout hideMobileHeader breadcrumbs={[{ title: t('nav.tasks'), href: '/m/tasks' }]}>
            <Head title={t('nav.tasks')} />
            <ModulePage
                className="gap-6"
                back="/dashboard"
                actions={
                    <>
                        <RoundButton icon={UserPlus} label={t('family.invite_member')} href="/family/members" />
                        <RoundButton icon={Settings} label={t('tasks.tasks_settings')} href="/m/tasks/settings" />
                    </>
                }
                lead={
                    <span className="bg-mint text-ink flex size-8 shrink-0 items-center justify-center rounded-[9px]">
                        <ListChecks className="size-[17px]" />
                    </span>
                }
                title={t('nav.tasks')}
            >
                <ViewTabs tabs={tabs} view={view} onPick={setView} />

                {view === 'tasks' && (
                    <>
                        <TaskGroups
                            api={api}
                            hideDone={catalog.hideDone}
                            members={catalog.members}
                            group={byPerson}
                            faces="done"
                            line={(x) => ({
                                text: [x.listName, x.dueDate && dueText(t, x.dueDate)].filter(Boolean).join(' · '),
                                late: !!x.dueDate && isOverdue(x.dueDate),
                            })}
                            onOpen={(task) => setTarget({ task })}
                        />
                        {api.tasks.length === 0 && (
                            <EmptyHint
                                image="/images/tasks/empty.webp"
                                hint={t('tasks.add_first_task')}
                                button={t('tasks.add_task')}
                                onAdd={() => setTarget({})}
                            />
                        )}
                    </>
                )}

                {view === 'lists' && (
                    <>
                        <div className="flex flex-col gap-3">
                            {lists.map((l) => (
                                <NavCard
                                    key={l.id}
                                    href={route('tasks.show', l.id)}
                                    tile={<IconTile icon={listIcon(l.icon)} />}
                                    name={l.name}
                                    mark={
                                        l.visibility === 'private' && (
                                            <Lock
                                                aria-label={t('lists.visibility_private_title')}
                                                className="text-muted-foreground size-3.5 shrink-0"
                                            />
                                        )
                                    }
                                    sub={l.total ? t('tasks.x_of_y_done', { done: l.done, total: l.total }) : t('tasks.nothing_to_do')}
                                    left={l.total - l.done}
                                />
                            ))}
                        </div>
                        {archivedCount > 0 && (
                            <QuietLink icon={Archive} href="/m/tasks/archived">
                                {t('lists.n_archived_lists', { count: archivedCount })}
                            </QuietLink>
                        )}
                    </>
                )}

                {view === 'people' && (
                    <div className="flex flex-col gap-3">
                        {[...busy, ...idle].map((p) => (
                            <NavCard
                                key={p.id ?? 'anyone'}
                                href={route('tasks.people.show', p.id ?? 'anyone')}
                                tile={
                                    p.id === null ? (
                                        <span className="bg-surface text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
                                            <Users className="size-5" />
                                        </span>
                                    ) : (
                                        <MemberAvatar userId={p.id} name={p.face} className="size-10 text-[15px] font-bold!" />
                                    )
                                }
                                name={p.name}
                                sub={
                                    p.total === 0
                                        ? t('tasks.nothing_to_do')
                                        : p.id === null
                                          ? t('tasks.nobody_took')
                                          : t('tasks.x_of_y_done', { done: p.done, total: p.total })
                                }
                                left={p.total - p.done}
                                faded={p.total === 0}
                            />
                        ))}
                    </div>
                )}
            </ModulePage>

            {/* Above the phone's tab bar. */}
            <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 md:bottom-6 md:left-(--sidebar-width)">
                <div className="pointer-events-auto mx-auto w-full max-w-2xl px-4 empty:hidden">
                    <TaskToast api={api} />
                </div>
            </div>

            <TaskFormSheet target={target} onClose={() => setTarget(null)} catalog={catalog} api={api} />
        </AppLayout>
    );
}
