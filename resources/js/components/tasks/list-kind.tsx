import { Users } from 'lucide-react';
import { useState } from 'react';

import { type ListKind, type ListPrefs } from '@/components/list-sheets';
import { ChoiceSheet, SheetRow } from '@/components/module-ui';
import { useT, type TFn } from '@/lib/i18n';
import { listIcon, type TaskCatalog } from '@/lib/tasks';

export const visibilityLabel = (t: TFn, v: string) =>
    t(v === 'family' ? 'tasks.everyone' : v === 'private' ? 'tasks.vis_private' : 'tasks.visibility_invited_title');
export const visibilityOptions = (t: TFn, current: string) =>
    // "Only invited people" is set in the share sheet, person by person: here it's only shown while it's the case.
    ['family', 'private', ...(current === 'invited' ? ['invited'] : [])].map((value) => ({
        value,
        label: visibilityLabel(t, value),
        sub: t(`tasks.visibility_${value}_sub`),
    }));

/** What makes the shared list sheets (components/list-sheets) task lists: who sees the list, and sorting by date. */
export const taskKind = (catalog: TaskCatalog, canShare = true): ListKind => ({
    ns: 'tasks',
    icon: 'list',
    tile: listIcon,
    sorts: ['date', 'az', 'added'],
    defaults: catalog.defaults,
    fresh: { visibility: catalog.defaults.visibility },
    extra: (prefs, onChange, strong) => (
        <SeesRow prefs={prefs} strong={strong} onPick={canShare ? (visibility) => onChange({ visibility }) : undefined} />
    ),
});

// Only the list's owner changes who sees it (the server refuses the rest), so for others it's plain text.
function SeesRow({ prefs, onPick, strong }: { prefs: ListPrefs; onPick?: (v: string) => void; strong?: boolean }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const value = prefs.visibility ?? 'family';
    if (!onPick)
        return (
            <SheetRow icon={Users} label={t('tasks.who_sees_it')}>
                <span className="text-muted-foreground ml-auto truncate text-[15px]">{visibilityLabel(t, value)}</span>
            </SheetRow>
        );
    return (
        <>
            <SheetRow icon={Users} label={t('tasks.who_sees_it')} value={visibilityLabel(t, value)} strong={strong} onClick={() => setOpen(true)} />
            <ChoiceSheet
                open={open}
                onClose={() => setOpen(false)}
                title={t('tasks.who_sees_it')}
                value={value}
                options={visibilityOptions(t, value)}
                onPick={onPick}
            />
        </>
    );
}
