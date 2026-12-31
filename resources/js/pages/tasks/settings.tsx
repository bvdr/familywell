import { Head } from '@inertiajs/react';
import { Archive, ArrowDownUp, Bell, Copy, EyeOff, Sparkles, Timer, Trash2, Users, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { sortLabel } from '@/components/list-sheets';
import { ChoiceSheet, ModulePage, SetGroup, SetRow } from '@/components/module-ui';
import { SettingsSwitch } from '@/components/settings-ui';
import { visibilityLabel, visibilityOptions } from '@/components/tasks/list-kind';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { type TaskSort } from '@/lib/tasks';

type Switch = 'ai_list' | 'warn_duplicates' | 'remind' | 'hide_done' | 'auto_clean';
type Settings = Record<Switch, boolean> & { visibility: string; sort: TaskSort; clean_after_days: number };

// Tasks settings (design qzQcv), the gear on Tasks: what new lists start with, the helpers, what happens to done tasks,
// the archive. Family-wide (TaskSetting).
export default function TasksSettings({ settings, archived, aiEnabled }: { settings: Settings; archived: number; aiEnabled: boolean }) {
    const t = useT();
    const [s, setS] = useState(settings);
    const [pick, setPick] = useState<'sees' | 'sort' | 'days' | null>(null);
    const close = () => setPick(null);
    // The row changes at once, the save runs in the background (lib/save).
    const set = (patch: Partial<Settings>) => {
        setS((v) => ({ ...v, ...patch }));
        void save('patch', route('tasks.settings.update'), patch);
    };
    const days = (n: number) => t('lists.n_days', { count: n });
    const toggle = (icon: LucideIcon, key: Switch, title: string, sub?: string) => (
        <SetRow icon={icon} label={title} sub={sub}>
            <SettingsSwitch small on={s[key]} onToggle={() => set({ [key]: !s[key] })} label={title} />
        </SetRow>
    );

    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.tasks'), href: '/m/tasks' },
                { title: t('tasks.tasks_settings'), href: '/m/tasks/settings' },
            ]}
        >
            <Head title={t('tasks.tasks_settings')} />
            <ModulePage className="gap-[22px]" back="/m/tasks" title={t('tasks.tasks_settings')}>
                <SetGroup label={t('lists.s_new_lists')}>
                    <SetRow icon={Users} label={t('tasks.who_sees_it')} value={visibilityLabel(t, s.visibility)} onClick={() => setPick('sees')} />
                    <SetRow icon={ArrowDownUp} label={t('tasks.sort_items')} value={sortLabel(t, s.sort)} onClick={() => setPick('sort')} />
                </SetGroup>

                <SetGroup label={t('lists.s_helpers')}>
                    {/* Without the AI the list picker suggests by words two tasks share, so the switch is there either way. */}
                    {toggle(Sparkles, 'ai_list', t(aiEnabled ? 'tasks.ai_list' : 'tasks.suggest_list'))}
                    {toggle(Copy, 'warn_duplicates', t('lists.warn_duplicates'))}
                    {toggle(Bell, 'remind', t('tasks.remind'))}
                </SetGroup>

                <SetGroup
                    label={t('tasks.s_done')}
                    foot={s.auto_clean ? t('tasks.cleanup_note', { count: s.clean_after_days }) : t('tasks.cleanup_note_off')}
                >
                    {toggle(EyeOff, 'hide_done', t('tasks.hide_done'), t('tasks.hide_done_sub'))}
                    {toggle(Sparkles, 'auto_clean', t('tasks.auto_clean'), t('tasks.auto_clean_sub'))}
                    {s.auto_clean && (
                        <SetRow icon={Timer} label={t('lists.clean_after')} value={days(s.clean_after_days)} onClick={() => setPick('days')} />
                    )}
                    <SetRow icon={Trash2} label={t('lists.recently_deleted')} value={t('lists.kept_30_days')} href="/settings/recently-deleted" />
                </SetGroup>

                <SetGroup label={t('lists.s_archive')}>
                    <SetRow icon={Archive} label={t('lists.archived_lists')} value={String(archived)} href="/m/tasks/archived" />
                </SetGroup>
            </ModulePage>

            <ChoiceSheet
                open={pick === 'sees'}
                onClose={close}
                title={t('tasks.who_sees_it')}
                value={s.visibility}
                options={visibilityOptions(t, s.visibility)}
                onPick={(visibility) => set({ visibility })}
            />
            <ChoiceSheet
                open={pick === 'sort'}
                onClose={close}
                title={t('tasks.sort_items')}
                value={s.sort}
                options={(['date', 'az', 'added'] as TaskSort[]).map((value) => ({ value, label: sortLabel(t, value) }))}
                onPick={(sort) => set({ sort })}
            />
            <ChoiceSheet
                open={pick === 'days'}
                onClose={close}
                title={t('lists.clean_after')}
                value={s.clean_after_days}
                options={[1, 3, 7, 14, 30].map((n) => ({ value: n, label: days(n) }))}
                onPick={(clean_after_days) => set({ clean_after_days })}
            />
        </AppLayout>
    );
}
