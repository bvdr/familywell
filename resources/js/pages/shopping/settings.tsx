import { Head } from '@inertiajs/react';
import { Archive, ArrowDownUp, Copy, EyeOff, MapPin, Mic, Pin, Sparkles, Store, Sun, Timer, Trash2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { ChoiceSheet, ModulePage, SetGroup, SetRow } from '@/components/module-ui';
import { SettingsSwitch } from '@/components/settings-ui';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { getVoiceLang, setVoiceLang, VOICE_LANGS, type Sort } from '@/lib/shopping';

type Settings = {
    hide_bought: boolean;
    default_shop: string | null;
    sort: Sort;
    ai_sort: boolean;
    warn_duplicates: boolean;
    keep_awake: boolean;
    auto_clean: boolean;
    clean_after_days: number;
};
type Switch = 'hide_bought' | 'ai_sort' | 'warn_duplicates' | 'keep_awake' | 'auto_clean';

// Shopping settings (design S3), the gear on Shopping: the shops, what new lists start with, the helpers, what happens to
// bought items, the archive. Family-wide (ShoppingSetting), except the voice language, which stays with the device's mic.
export default function ShoppingSettings({
    settings,
    shops,
    archived,
    aiEnabled,
    pinned,
}: {
    settings: Settings;
    shops: string[];
    archived: number;
    aiEnabled: boolean;
    pinned: number; // how many fields New item shows up front
}) {
    const t = useT();
    const [s, setS] = useState(settings);
    const [voice, setVoice] = useState(getVoiceLang);
    const [pick, setPick] = useState<'shop' | 'sort' | 'days' | 'voice' | null>(null);
    const close = () => setPick(null);
    // The row changes at once, the save runs in the background (lib/save).
    const set = (patch: Partial<Settings>) => {
        setS((v) => ({ ...v, ...patch }));
        void save('patch', route('shopping.settings.update'), patch);
    };
    const sorts: Record<Sort, string> = { aisle: t('shopping.sort_aisle'), az: t('lists.sort_az'), added: t('lists.sort_added') };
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
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.shopping_settings'), href: '/m/shopping/settings' },
            ]}
        >
            <Head title={t('shopping.shopping_settings')} />
            <ModulePage className="gap-[22px]" back="/m/shopping" title={t('shopping.shopping_settings')}>
                <SetGroup label={t('shopping.s_shops')}>
                    <SetRow icon={Store} label={t('shopping.your_shops')} value={String(shops.length)} href="/m/shopping/settings/shops" />
                </SetGroup>

                <SetGroup label={t('shopping.s_new_item')}>
                    <SetRow icon={Pin} label={t('shopping.pinned_fields')} value={String(pinned)} href="/m/shopping/settings/fields" />
                </SetGroup>

                <SetGroup label={t('lists.s_new_lists')}>
                    <SetRow
                        icon={MapPin}
                        label={t('shopping.default_shop')}
                        value={s.default_shop ?? t('lists.none')}
                        onClick={() => setPick('shop')}
                    />
                    <SetRow icon={ArrowDownUp} label={t('shopping.sort_items')} value={sorts[s.sort]} onClick={() => setPick('sort')} />
                </SetGroup>

                <SetGroup label={t('lists.s_helpers')}>
                    {/* Only where the AI is set up: without it there is nothing to switch. */}
                    {aiEnabled && toggle(Sparkles, 'ai_sort', t('shopping.ai_sort'))}
                    {toggle(Copy, 'warn_duplicates', t('lists.warn_duplicates'))}
                    {toggle(Sun, 'keep_awake', t('shopping.keep_awake'))}
                    <SetRow
                        icon={Mic}
                        label={t('shopping.voice_language')}
                        sub={t('shopping.voice_language_sub')}
                        value={VOICE_LANGS.find((l) => l.code === voice)?.label ?? voice}
                        onClick={() => setPick('voice')}
                    />
                </SetGroup>

                <SetGroup
                    label={t('shopping.bought_items')}
                    foot={s.auto_clean ? t('shopping.cleanup_note', { count: s.clean_after_days }) : t('shopping.cleanup_note_off')}
                >
                    {toggle(EyeOff, 'hide_bought', t('shopping.hide_bought'), t('shopping.hide_bought_sub'))}
                    {toggle(Sparkles, 'auto_clean', t('shopping.auto_clean'), t('shopping.auto_clean_sub'))}
                    {s.auto_clean && (
                        <SetRow icon={Timer} label={t('lists.clean_after')} value={days(s.clean_after_days)} onClick={() => setPick('days')} />
                    )}
                    <SetRow icon={Trash2} label={t('lists.recently_deleted')} value={t('lists.kept_30_days')} href="/settings/recently-deleted" />
                </SetGroup>

                <SetGroup label={t('lists.s_archive')}>
                    <SetRow icon={Archive} label={t('lists.archived_lists')} value={String(archived)} href="/m/shopping/archived" />
                </SetGroup>
            </ModulePage>

            <ChoiceSheet
                open={pick === 'shop'}
                onClose={close}
                title={t('shopping.default_shop')}
                value={s.default_shop}
                options={[{ value: null as string | null, label: t('lists.none') }, ...shops.map((n) => ({ value: n, label: n }))]}
                onPick={(default_shop) => set({ default_shop })}
            />
            <ChoiceSheet
                open={pick === 'sort'}
                onClose={close}
                title={t('shopping.sort_items')}
                value={s.sort}
                options={(Object.keys(sorts) as Sort[]).map((value) => ({ value, label: sorts[value] }))}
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
            <ChoiceSheet
                open={pick === 'voice'}
                onClose={close}
                title={t('shopping.voice_language')}
                value={voice}
                options={VOICE_LANGS.map((l) => ({ value: l.code, label: l.label }))}
                onPick={(code) => {
                    setVoice(code);
                    setVoiceLang(code);
                }}
            />
        </AppLayout>
    );
}
