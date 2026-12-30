import { Calendar, CalendarDays, Check, CircleCheck, Sun, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { MemberAvatar } from '@/components/member-avatar';
import { CARD, GroupLabel, LINES, UndoToast } from '@/components/module-ui';
import { useOptimistic } from '@/hooks/use-optimistic';
import { useT, type TFn } from '@/lib/i18n';
import { save } from '@/lib/save';
import { cap, dueGroup, dueText, isOverdue, rhythmText, type Task, type TaskMember } from '@/lib/tasks';
import { cn } from '@/lib/utils';

export type TasksApi = ReturnType<typeof useTasks>;

// The tasks on screen, with every tick / edit / delete applied at once and saved in the background: what the Tasks tab, a
// list and a person share. Render `tasks` and isDone(), never the raw props.
export function useTasks(server: Task[], canEdit = true) {
    const t = useT();
    const done = useOptimistic<boolean>();
    const removed = useOptimistic<boolean>();
    const edited = useOptimistic<Partial<Task>>();
    // A task that goes takes its sub-tasks along, as on the server.
    const gone = (x: Task) => removed.get(x.id, false) || (x.parentId !== null && removed.get(x.parentId, false));
    const tasks = server.filter((x) => !gone(x)).map((x) => (edited.has(x.id) ? { ...x, ...edited.get(x.id, {}) } : x));
    const isDone = (x: Task) => done.get(x.id, x.done);

    // After a tick, "Pay daycare is done · Undo"; or why something didn't save. A few seconds, or until the next one.
    const [toast, setToast] = useState<{ done: Task } | { error: string } | null>(null);
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => setToast(null), 'error' in toast ? 7000 : 4000);
        return () => clearTimeout(id);
    }, [toast]);
    const send = (method: 'patch' | 'delete', id: number, body: Record<string, unknown> | undefined, settled: () => void) =>
        save(method, route(method === 'patch' ? 'tasks.tasks.update' : 'tasks.tasks.destroy', id), body).then((r) => {
            settled();
            // The server allows three open starred tasks per person: a 4th is the one refusal a person can run into here.
            if (r !== 'ok')
                setToast({ error: body?.important && r === 'rejected' ? t('important_todos.limit_ui', { limit: 3 }) : t('lists.save_failed') });
        });

    // Sends the new value, not a bare toggle: a fast double tap sets, never flips.
    const setDone = (x: Task, next: boolean) => {
        done.set(x.id, next);
        setToast(next ? { done: x } : null);
        void send('patch', x.id, { done: next }, () => done.clear(x.id));
    };
    const remove = (id: number) => {
        removed.set(id, true);
        void send('delete', id, undefined, () => removed.clear(id));
    };
    /** `payload` is what the controller takes, `fields` the same change in the Task's own shape, shown right away. */
    const saveTask = (id: number, payload: Record<string, unknown>, fields: Partial<Task>) => {
        edited.set(id, { ...edited.get(id, {}), ...fields });
        void send('patch', id, payload, () => edited.clear(id));
    };
    return { tasks, isDone, setDone, remove, saveTask, toast, setToast, canEdit };
}

/** The dark pill after a tick, or a red line when something didn't save. */
export function TaskToast({ api }: { api: TasksApi }) {
    const t = useT();
    const { toast, setDone } = api;
    if (!toast) return null;
    if ('error' in toast)
        return (
            <p role="alert" className="bg-surface-card text-destructive rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg">
                {toast.error}
            </p>
        );
    // Set, not toggle: `toast` is the task as it was before the tick, so once the tick has saved it reads as not done.
    return <UndoToast onUndo={() => setDone(toast.done, false)}>{t('tasks.is_done', { name: toast.done.title })}</UndoToast>;
}

/** The line under a task on its list: when, how often, the note. `dated`: it sits under a Today label, so "Today" is left out. */
export function listLine(t: TFn, x: Task, dated: boolean): string {
    const due = x.dueDate && !(dated && dueGroup(x.dueDate) === 'today' && !isOverdue(x.dueDate)) ? dueText(t, x.dueDate) : '';
    const repeat = x.recurrence && x.recurrence !== 'none' ? rhythmText(t, x.recurrence) : '';
    return [due, due ? repeat : cap(repeat), x.note].filter(Boolean).join(' · ');
}

function Row({
    task,
    api,
    sub,
    late,
    member,
    nested,
    onOpen,
}: {
    task: Task;
    api: TasksApi;
    sub: string;
    late: boolean;
    member?: TaskMember;
    nested: boolean; // a sub-task under its task
    onOpen: () => void;
}) {
    const t = useT();
    const done = api.isDone(task);
    return (
        <div className={cn('flex min-h-[56px] items-stretch pr-4', nested && 'pl-10', done && 'opacity-55')}>
            {/* The whole left edge ticks, so the target is bigger than the circle. */}
            <button
                type="button"
                onClick={() => api.setDone(task, !done)}
                disabled={!api.canEdit}
                aria-label={`${t(done ? 'tasks.mark_not_done' : 'tasks.mark_done')}: ${task.title}`}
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
            <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2 py-3.5 text-left">
                <span className="mr-1.5 min-w-0 flex-1">
                    <span className={cn('block truncate text-base leading-[19px] font-semibold', done ? 'text-muted-foreground' : 'text-primary')}>
                        {task.title}
                    </span>
                    {sub && (
                        <span
                            className={cn(
                                'mt-[3px] block truncate text-[13px] leading-4 font-medium',
                                late && !done ? 'text-destructive' : 'text-muted-foreground',
                            )}
                        >
                            {sub}
                        </span>
                    )}
                </span>
                {task.important && !done && (
                    <span
                        aria-label={t('important_todos.important')}
                        className="bg-sun-soft text-ink flex size-7 shrink-0 items-center justify-center rounded-full text-sm"
                    >
                        ★
                    </span>
                )}
                {member && <MemberAvatar userId={member.id} name={member.name} className="border-surface-card size-7 border-2 text-xs font-bold!" />}
            </button>
        </div>
    );
}

export type Group = { key: string; label?: string; icon?: LucideIcon; tasks: Task[] };

/** Who a task counts for: its own person, or for a sub-task nobody was put on, its task's. */
export const personOf = (x: Task, all: Task[]) => x.assignedTo ?? all.find((p) => p.id === x.parentId)?.assignedTo ?? null;

// Tasks in white cards, one per group, then the done ones in a faded card of their own. With Hide done off (Tasks
// settings) the ticked ones stay where they are, faded. `group` sorts them into groups; starred ones lead each.
export function TaskGroups({
    api,
    hideDone,
    members,
    group,
    line,
    onOpen,
    faces = 'all',
}: {
    api: TasksApi;
    hideDone: boolean;
    members: TaskMember[];
    group: (tasks: Task[]) => Group[];
    line: (x: Task) => { text: string; late?: boolean };
    onOpen: (x: Task) => void;
    faces?: 'all' | 'done' | 'none'; // whose rows carry a face: on one person's page only the done ones do
}) {
    const t = useT();
    const { tasks, isDone } = api;
    const shown = hideDone ? tasks.filter((x) => !isDone(x)) : tasks;
    const done = hideDone ? tasks.filter(isDone) : [];
    // A sub-task sits under its task when both are in the same card, else it's a row like any other.
    const card = (xs: Task[], inDone = false) => {
        const here = new Set(xs.map((x) => x.id));
        const tops = xs.filter((x) => x.parentId === null || !here.has(x.parentId));
        const rows = tops.flatMap((x) => [x, ...xs.filter((s) => s.parentId === x.id)]);
        return (
            // The done card fades as a whole; a ticked row that stays in place fades on its own (Row).
            <div className={cn(CARD, LINES, inDone && 'opacity-55 [&>*]:opacity-100')}>
                {rows.map((x) => {
                    const l = line(x);
                    return (
                        <Row
                            key={x.id}
                            task={x}
                            api={api}
                            sub={l.text}
                            late={!!l.late}
                            nested={x.parentId !== null && here.has(x.parentId)}
                            member={faces === 'all' || (faces === 'done' && inDone) ? members.find((m) => m.id === x.assignedTo) : undefined}
                            onOpen={() => onOpen(x)}
                        />
                    );
                })}
            </div>
        );
    };
    const starred = (xs: Task[]) => [...xs.filter((x) => x.important), ...xs.filter((x) => !x.important)];
    return (
        <>
            {group(shown)
                .filter((g) => g.tasks.length > 0)
                .map((g) => (
                    <section key={g.key} className="flex flex-col gap-2.5">
                        {g.label && g.icon && <GroupLabel icon={g.icon} name={g.label} count={g.tasks.filter((x) => !isDone(x)).length} />}
                        {card(starred(g.tasks))}
                    </section>
                ))}
            {done.length > 0 && (
                <section className="flex flex-col gap-2.5">
                    <GroupLabel icon={CircleCheck} name={t('tasks.group_done')} count={done.length} muted />
                    {card(done, true)}
                </section>
            )}
        </>
    );
}

/** Today (with what's overdue), This week, Later. A sub-task without a date of its own goes with its task. */
export const byDate =
    (t: TFn) =>
    (tasks: Task[]): Group[] => {
        const of = (x: Task) => dueGroup(x.dueDate ?? tasks.find((p) => p.id === x.parentId)?.dueDate ?? null);
        return [
            { key: 'today', label: t('tasks.group_today'), icon: Sun, tasks: tasks.filter((x) => of(x) === 'today') },
            { key: 'week', label: t('tasks.group_week'), icon: CalendarDays, tasks: tasks.filter((x) => of(x) === 'week') },
            { key: 'later', label: t('tasks.group_later'), icon: Calendar, tasks: tasks.filter((x) => of(x) === 'later') },
        ];
    };
