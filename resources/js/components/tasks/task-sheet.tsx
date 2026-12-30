import { router, usePage } from '@inertiajs/react';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import { DatePick, When } from '@/components/add-details';
import { MemberAvatar } from '@/components/member-avatar';
import { type SubTask, type TaskMember } from '@/components/tasks/task-tree';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { appLocale, useT } from '@/lib/i18n';
import { type SharedData } from '@/types';

// An event's to-do (the calendar's event page): title and note in one box, When as quick picks, Who's on it as faces with
// names; Delete and who made it at the bottom; Save sends it all in one go. The date chip pushes the calendar into the
// same sheet. The Tasks module has its own sheet (task-form.tsx), with lists and the add-ons' rows.
export function TaskSheet({
    task,
    members,
    family,
    taskUrl,
    onClose,
    onDelete,
}: {
    task: SubTask;
    members: TaskMember[];
    family: TaskMember[];
    taskUrl: (id: number) => string;
    onClose: () => void;
    onDelete: () => void;
}) {
    const t = useT();
    const [draft, setDraft] = useState<SubTask>({ ...task });
    const [dating, setDating] = useState(false); // the pushed calendar
    const me = usePage<SharedData>().props.auth.user.id;
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const set = (p: Partial<SubTask>) => setDraft((d) => ({ ...d, ...p }));
    const creator = family.find((m) => m.id === task.createdBy);
    const made = task.createdAt ? new Date(`${task.createdAt}T00:00:00`).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' }) : null;
    const save = () => {
        if (!draft.title.trim()) return;
        setSaving(true);
        setError(null);
        router.patch(
            taskUrl(task.id),
            {
                title: draft.title.trim(),
                note: (draft.note ?? '').trim() || null,
                due_date: draft.dueDate || null,
                assigned_to: draft.assignedTo,
            },
            {
                preserveScroll: true,
                onSuccess: onClose,
                onError: (errors) => setError(Object.values(errors)[0] ?? t('tasks.save_failed')),
                onFinish: () => setSaving(false),
            },
        );
    };

    return (
        <ResponsiveModal
            open
            onOpenChange={(v) => !v && onClose()}
            title={t('tasks.edit_task')}
            onBack={dating ? () => setDating(false) : undefined}
            backLabel={t('tasks.edit_task')}
            viewKey={dating ? 'date' : 'form'}
            aside={
                dating && (
                    <span className="text-muted-foreground font-mono text-xs font-semibold tracking-[0.12em] uppercase">{t('add_details.date')}</span>
                )
            }
            footer={
                dating ? (
                    <button
                        type="button"
                        onClick={() => setDating(false)}
                        className="bg-accent-strong text-accent-strong-foreground border-primary w-full rounded-full border-2 py-3.5 text-lg font-bold"
                    >
                        {t('add_details.set_date')}
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={save}
                        disabled={saving || !draft.title.trim()}
                        className="bg-accent-strong text-accent-strong-foreground border-primary w-full rounded-full border-2 py-3.5 text-lg font-bold disabled:opacity-60"
                    >
                        {t('common.save')}
                    </button>
                )
            }
        >
            {dating ? (
                <DatePick value={draft.dueDate ?? ''} onChange={(v) => set({ dueDate: v || null })} />
            ) : (
                <div className="flex flex-col gap-5">
                    <div className="bg-surface flex flex-col gap-1 rounded-2xl px-4 py-3">
                        <input
                            value={draft.title}
                            onChange={(e) => set({ title: e.target.value })}
                            aria-label={t('tasks.field_title')}
                            // 16px+ so iOS doesn't zoom in on focus.
                            className="text-primary w-full bg-transparent text-xl font-semibold outline-none"
                        />
                        <textarea
                            value={draft.note ?? ''}
                            onChange={(e) => set({ note: e.target.value })}
                            rows={1}
                            placeholder={t('add_details.note_placeholder')}
                            aria-label={t('tasks.field_note')}
                            className="text-muted-foreground placeholder:text-muted-foreground field-sizing-content w-full resize-none bg-transparent text-base outline-none"
                        />
                    </div>

                    <When value={draft.dueDate ?? ''} onChange={(v) => set({ dueDate: v || null })} onOpen={() => setDating(true)} />

                    {/* Who's on it: faces with names, "You" for you; swipes sideways when they don't fit. */}
                    <section className="flex flex-col gap-2">
                        <h3 className="text-primary text-sm font-semibold">{t('add_details.who_on_it')}</h3>
                        <div data-scroll-x className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:px-0 [&>*]:shrink-0">
                            {[null, ...members.map((m) => m.id)].map((id) => {
                                const m = members.find((x) => x.id === id);
                                const on = draft.assignedTo === id;
                                return (
                                    <button
                                        key={id ?? 'anyone'}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() => set({ assignedTo: id })}
                                        className={`flex min-h-10 items-center gap-1.5 rounded-full border py-1 text-sm font-semibold ${m ? 'pr-3.5 pl-1' : 'px-4'} ${on ? 'bg-primary border-primary text-primary-foreground' : 'bg-surface-card text-primary'}`}
                                    >
                                        {m && <MemberAvatar userId={m.id} name={m.name} className="size-7 text-xs" />}
                                        {m ? (m.id === me ? t('tasks.you') : m.name.split(' ')[0]) : t('add_details.anyone')}
                                    </button>
                                );
                            })}
                        </div>
                    </section>

                    {error && (
                        <p role="alert" className="text-destructive text-sm">
                            {error}
                        </p>
                    )}

                    <div className="flex items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={() => {
                                onDelete();
                                onClose();
                            }}
                            className="text-destructive flex min-h-11 items-center gap-2 text-base font-semibold"
                        >
                            <Trash2 className="size-5" />
                            {t('tasks.delete_task')}
                        </button>
                        {creator && made && (
                            <span className="text-muted-foreground text-right text-sm">
                                {t('tasks.created_by', { name: creator.name.split(' ')[0], date: made })}
                            </span>
                        )}
                    </div>
                </div>
            )}
        </ResponsiveModal>
    );
}
