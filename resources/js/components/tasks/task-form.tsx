import { router, usePage } from '@inertiajs/react';
import { Calendar, ListChecks, StickyNote, Trash2, Users } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { DatePick } from '@/components/add-details';
import { DuplicateWarning } from '@/components/duplicate-warning';
import { ListPickSheet } from '@/components/list-sheets';
import { AddRow, Cta, DetailsToggle, NameField, PickRow, Sheet, SheetCard, SheetRow } from '@/components/module-ui';
import { taskKind } from '@/components/tasks/list-kind';
import { type TasksApi } from '@/components/tasks/tasks';
import { Button } from '@/components/ui/button';
import { appLocale, useT } from '@/lib/i18n';
import { Slot } from '@/lib/modules';
import { callJson } from '@/lib/shopping';
import { cap, dueGroup, dueText, isOverdue, type Task, type TaskCatalog, type TaskListRef } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { type SharedData } from '@/types';

/** What the sheet is open on: a new task (with what the page it was opened from implies), or an existing one. */
export type TaskTarget = { task: Task } | { listId?: number | null; assignedTo?: number | null; title?: string };

type Draft = { title: string; due: string; assignedTo: number | null; listId: number | null; note: string };
// The Repeat add-on hands over its own picker: what to draw, and the words over it (task.editor.fields, `push`).
type Pushed = { aside: string; render: (ctx: { task: object; onPatch: (p: Record<string, unknown>) => void }) => ReactNode };

// New task / Edit task (design ozY6N, WN7L9): a name, when and who; the rest under More details. No list or date needed.
// When, Who and List open their own sheets on top, which is also where the first list is made. A new task saves with the
// button; an existing one saves whatever changed when the sheet closes, however it closes.
export function TaskFormSheet({
    target,
    onClose,
    catalog,
    api,
}: {
    target: TaskTarget | null;
    onClose: () => void;
    catalog: TaskCatalog;
    api: TasksApi;
}) {
    const t = useT();
    const me = usePage<SharedData>().props.auth.user.id;
    const nameRef = useRef<HTMLInputElement>(null);
    const editing = target && 'task' in target ? target.task : null;
    const [draft, setDraft] = useState<Draft>({ title: '', due: '', assignedTo: me, listId: null, note: '' });
    const [ext, setExt] = useState<Record<string, unknown>>({}); // the add-ons' fields: {important: true, recurrence: 'monthly'}
    const [details, setDetails] = useState(false);
    const [sub, setSub] = useState<'when' | 'who' | 'list' | null>(null);
    const [pushed, setPushed] = useState<Pushed | null>(null);
    const [newList, setNewList] = useState<TaskListRef | null>(null); // made in this sheet; the page's own lists follow
    const [guess, setGuess] = useState<{ title: string; list: number | null } | null>(null);
    const [adding, setAdding] = useState(false);
    const [warning, setWarning] = useState<string | null>(null); // it's there already: Add anyway?
    const [error, setError] = useState<string | null>(null);
    const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

    useEffect(() => {
        if (!target) return;
        setExt({});
        setSub(null);
        setPushed(null);
        setNewList(null);
        if ('task' in target) {
            const x = target.task;
            setDraft({ title: x.title, due: x.dueDate ?? '', assignedTo: x.assignedTo, listId: x.listId, note: x.note ?? '' });
            setDetails(true);
        } else {
            // New tasks start as yours, except where the page says whose (Dan's page, Anyone's).
            setDraft({
                title: target.title ?? '',
                due: '',
                assignedTo: target.assignedTo === undefined ? me : target.assignedTo,
                listId: target.listId ?? null,
                note: '',
            });
            setDetails(false);
        }
    }, [target, me]);
    useEffect(() => {
        setWarning(null);
        setError(null);
    }, [target, draft.title, draft.listId]);

    const title = draft.title.trim();
    const lists = newList && !catalog.lists.some((l) => l.id === newList.id) ? [newList, ...catalog.lists] : catalog.lists;
    // An archived or view-only list isn't one you can pick, but its tasks still say they're on it.
    const list = lists.find((l) => l.id === draft.listId) ?? null;
    const listName = list?.name ?? (editing && editing.listId === draft.listId ? editing.listName : null);
    // A list shared with some people: only they can be asked to do something on it.
    const people = catalog.members.filter((m) => !list?.people || list.people.includes(m.id));
    const who = (id: number | null) =>
        id === null ? t('lists.anyone') : id === me ? t('tasks.you') : (catalog.members.find((m) => m.id === id)?.name ?? t('lists.anyone'));
    const creator = editing && catalog.members.find((m) => m.id === editing.createdBy);
    const made = editing?.createdAt && new Date(`${editing.createdAt}T12:00`).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' });

    const openLists = () => {
        setSub('list');
        // Which list this most likely belongs on: asked once per name, and only when there's a choice to help with.
        if (!title || draft.listId !== null || !lists.length || guess?.title === title) return;
        setGuess({ title, list: null });
        void callJson<{ list: number | null }>('GET', route('tasks.suggest-list', { title })).then(
            (r) => r && setGuess((g) => (g?.title === title ? { title, list: r.list } : g)),
        );
    };
    const pickList = (l: TaskListRef | null) => {
        if (l) setNewList(l);
        // Someone who can't see the list can't be the one to do it.
        const keep = !l?.people || draft.assignedTo === null || l.people.includes(draft.assignedTo);
        set({ listId: l?.id ?? null, ...(keep ? {} : { assignedTo: me }) });
    };

    const close = () => {
        if (editing) commit(editing);
        onClose();
    };
    // Send only what changed, so an edit never undoes what someone else changed meanwhile.
    const commit = (x: Task) => {
        const payload: Record<string, unknown> = {};
        const fields: Partial<Task> = {};
        const put = <K extends keyof Task>(key: string, field: K, value: Task[K]) => {
            if (value === x[field]) return;
            payload[key] = value;
            fields[field] = value;
        };
        if (title) put('title', 'title', title);
        put('due_date', 'dueDate', draft.due || null);
        put('assigned_to', 'assignedTo', draft.assignedTo);
        put('note', 'note', draft.note.trim() || null);
        put('list_id', 'listId', draft.listId);
        if ('listId' in fields) fields.listName = listName;
        const now = x as unknown as Record<string, unknown>;
        const more = Object.fromEntries(Object.entries(ext).filter(([k, v]) => (now[k] ?? null) !== v));
        Object.assign(payload, more);
        Object.assign(fields, more);
        if (Object.keys(payload).length) api.saveTask(x.id, payload, fields);
    };
    const add = (addAnyway = false) => {
        if (!title || adding) return;
        setAdding(true);
        router.post(
            route('tasks.tasks.add'),
            {
                title,
                due_date: draft.due || null,
                assigned_to: draft.assignedTo,
                list_id: draft.listId,
                note: draft.note.trim() || null,
                add_anyway: addAnyway,
                ...(ext as Record<string, string | boolean>),
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: onClose,
                onError: (e) => (e.add_anyway ? setWarning(e.add_anyway) : setError(Object.values(e)[0] ?? t('lists.save_failed'))),
                onFinish: () => setAdding(false),
            },
        );
    };
    // What the add-ons' rows read: the task as the sheet has it now.
    const live = { ...(editing ?? {}), ...draft, dueDate: draft.due || null, ...ext };
    const patch = (p: Record<string, unknown>) => setExt((e) => ({ ...e, ...p }));
    const when = !draft.due
        ? t('tasks.group_none')
        : dueGroup(draft.due) === 'today' && !isOverdue(draft.due)
          ? cap(dueText(t, draft.due))
          : new Date(`${draft.due}T12:00`).toLocaleDateString(appLocale(), { weekday: 'short', month: 'short', day: 'numeric' });

    return (
        <>
            <Sheet
                open={target !== null}
                onOpenChange={(o) => !o && close()}
                title={t(editing ? 'tasks.edit_task' : 'tasks.new_task')}
                autoFocusRef={editing ? undefined : nameRef}
                footer={
                    editing ? (
                        <Cta onClick={close}>{t('common.done')}</Cta>
                    ) : warning ? (
                        <DuplicateWarning message={warning}>
                            <Button size="sm" disabled={adding} onClick={() => add(true)}>
                                {t('lists.add_anyway')}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={onClose}>
                                {t('common.cancel')}
                            </Button>
                        </DuplicateWarning>
                    ) : (
                        // The button names the list it goes on.
                        <Cta onClick={() => add()} disabled={!title || adding}>
                            {list ? t('tasks.add_to', { list: list.name }) : t('tasks.add_task')}
                        </Cta>
                    )
                }
            >
                <div className={cn('flex flex-col gap-[18px]', !editing && (details ? 'max-md:pb-[75px]' : 'max-md:pb-12'))}>
                    <NameField
                        inputRef={nameRef}
                        label={t('tasks.field_task')}
                        value={draft.title}
                        onChange={(v) => set({ title: v })}
                        onEnter={() => (editing ? close() : add())}
                        maxLength={255}
                    />
                    {error && (
                        <p role="alert" className="text-destructive text-sm">
                            {error}
                        </p>
                    )}
                    <SheetCard>
                        <SheetRow icon={Calendar} label={t('tasks.when')} value={when} strong onClick={() => setSub('when')} />
                        <SheetRow icon={Users} label={t('tasks.who')} value={who(draft.assignedTo)} strong onClick={() => setSub('who')} />
                    </SheetCard>
                    <DetailsToggle open={details} onToggle={() => setDetails(!details)} />
                    {details && (
                        <SheetCard>
                            {/* A sub-task stays with its task, so it has no list of its own to change. */}
                            {!editing?.parentId && (
                                <SheetRow
                                    icon={ListChecks}
                                    label={t('lists.list_label')}
                                    value={listName ?? t('lists.none')}
                                    strong={!!listName}
                                    onClick={openLists}
                                />
                            )}
                            {/* Repeat and Important, the add-ons' own rows. */}
                            <Slot
                                name="task.editor.fields"
                                ctx={{ task: live, onPatch: patch, variant: 'row', compact: true, push: (v: Pushed) => setPushed(v) }}
                            />
                            <label className="order-2 flex min-h-14 items-center gap-3 px-4">
                                <StickyNote className="text-muted-foreground size-[18px] shrink-0" />
                                <input
                                    value={draft.note}
                                    onChange={(e) => set({ note: e.target.value })}
                                    maxLength={255}
                                    placeholder={t('tasks.note_hint')}
                                    aria-label={t('lists.note_label')}
                                    className="text-primary placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[15px]"
                                />
                            </label>
                        </SheetCard>
                    )}
                    {editing && (
                        <div className="flex items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    api.remove(editing.id);
                                    onClose();
                                }}
                                className="text-destructive flex min-h-11 items-center gap-2 text-sm font-semibold"
                            >
                                <Trash2 className="size-4" /> {t('tasks.delete_task')}
                            </button>
                            {creator && made && (
                                <span className="text-muted-foreground text-right text-[13px]">
                                    {t('tasks.created_by', { name: creator.name.split(' ')[0], date: made })}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            </Sheet>

            <Sheet
                open={sub === 'when'}
                onOpenChange={(o) => !o && setSub(null)}
                title={t('tasks.when')}
                footer={<Cta onClick={() => setSub(null)}>{t('common.done')}</Cta>}
            >
                <div className="pb-4">
                    <DatePick value={draft.due} onChange={(due) => set({ due })} />
                </div>
            </Sheet>
            <WhoSheet
                open={sub === 'who'}
                onClose={() => setSub(null)}
                value={draft.assignedTo}
                people={[...people.filter((m) => m.id === me), ...people.filter((m) => m.id !== me)].map((m) => ({ id: m.id, name: who(m.id) }))}
                onPick={(assignedTo) => set({ assignedTo })}
            />
            <ListPickSheet
                open={sub === 'list'}
                onClose={() => setSub(null)}
                kind={taskKind(catalog)}
                lists={lists}
                value={draft.listId}
                suggested={guess?.title === title ? guess.list : null}
                onPick={pickList}
            />
            <Sheet
                open={pushed !== null}
                onOpenChange={(o) => !o && setPushed(null)}
                title={pushed?.aside ?? ''}
                footer={<Cta onClick={() => setPushed(null)}>{t('common.done')}</Cta>}
            >
                <div className="pb-4">{pushed?.render({ task: live, onPatch: patch })}</div>
            </Sheet>
        </>
    );
}

// Who (tikDJ): you, the others, or anyone; Add a person goes to the family's invite page.
function WhoSheet({
    open,
    onClose,
    value,
    people,
    onPick,
}: {
    open: boolean;
    onClose: () => void;
    value: number | null;
    people: { id: number; name: string }[];
    onPick: (id: number | null) => void;
}) {
    const t = useT();
    return (
        <Sheet open={open} onOpenChange={(o) => !o && onClose()} title={t('tasks.who')}>
            <div className="flex flex-col gap-[18px] pb-6">
                <SheetCard>
                    {[...people, { id: null, name: t('lists.anyone') }].map((m) => (
                        <PickRow
                            key={String(m.id)}
                            on={m.id === value}
                            title={m.name}
                            onClick={() => {
                                onPick(m.id);
                                onClose();
                            }}
                        />
                    ))}
                    <AddRow onClick={() => router.visit('/family/members')}>{t('tasks.add_person')}</AddRow>
                </SheetCard>
                <p className="text-muted-foreground text-[13px] leading-[19px]">{t('tasks.who_help')}</p>
            </div>
        </Sheet>
    );
}
