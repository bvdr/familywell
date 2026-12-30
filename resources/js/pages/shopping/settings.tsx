import { Head } from '@inertiajs/react';
import {
    Archive,
    ArrowDownUp,
    CircleCheck,
    Copy,
    MapPin,
    Mic,
    Sparkles,
    Store,
    Sun,
    Timer,
    Trash2,
    WandSparkles,
    type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { SettingsGroup, SettingsRow, SettingsSwitch } from '@/components/settings-ui';
import { ChoiceSheet, ShoppingPage } from '@/components/shopping/ui';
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
}: {
    settings: Settings;
    shops: string[];
    archived: number;
    aiEnabled: boolean;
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
    const sorts: Record<Sort, string> = { aisle: t('shopping.sort_aisle'), az: t('shopping.sort_az'), added: t('shopping.sort_added') };
    const days = (n: number) => t('shopping.n_days', { count: n });
    const toggle = (icon: LucideIcon, key: Switch, title: string, sub?: string) => (
        <SettingsRow
            icon={icon}
            title={<span className="block whitespace-normal">{title}</span>} // long names wrap beside the switch
            sub={sub}
            right={<SettingsSwitch on={s[key]} onToggle={() => set({ [key]: !s[key] })} label={title} />}
        />
    );

    return (
        <AppLayout
            hideMobileHeader
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.shopping_settings'), href: '/m/shopping/settings' },
            ]}
        >
            <Head title={t('shopping.shopping_settings')} />
            <ShoppingPage back="/m/shopping" title={t('shopping.shopping_settings')}>
                <SettingsGroup label={t('shopping.s_shops')}>
                    <SettingsRow icon={Store} title={t('shopping.your_shops')} value={String(shops.length)} href="/m/shopping/settings/shops" />
                </SettingsGroup>

                <SettingsGroup label={t('shopping.s_new_lists')}>
                    <SettingsRow
                        icon={MapPin}
                        title={t('shopping.default_shop')}
                        value={s.default_shop ?? t('shopping.none')}
                        onClick={() => setPick('shop')}
                    />
                    <SettingsRow icon={ArrowDownUp} title={t('shopping.sort_items')} value={sorts[s.sort]} onClick={() => setPick('sort')} />
                </SettingsGroup>

                <SettingsGroup label={t('shopping.s_helpers')}>
                    {/* Only where the AI is set up: without it there is nothing to switch. */}
                    {aiEnabled && toggle(Sparkles, 'ai_sort', t('shopping.ai_sort'))}
                    {toggle(Copy, 'warn_duplicates', t('shopping.warn_duplicates'))}
                    {toggle(Sun, 'keep_awake', t('shopping.keep_awake'))}
                    <SettingsRow
                        icon={Mic}
                        title={t('shopping.voice_language')}
                        sub={t('shopping.voice_language_sub')}
                        value={VOICE_LANGS.find((l) => l.code === voice)?.label ?? voice}
                        onClick={() => setPick('voice')}
                    />
                </SettingsGroup>

                <div className="flex flex-col gap-2.5">
                    <SettingsGroup label={t('shopping.bought_items')}>
                        {toggle(CircleCheck, 'hide_bought', t('shopping.hide_bought'), t('shopping.hide_bought_sub'))}
                        {toggle(WandSparkles, 'auto_clean', t('shopping.auto_clean'), t('shopping.auto_clean_sub'))}
                        {s.auto_clean && (
                            <SettingsRow
                                icon={Timer}
                                title={t('shopping.clean_after')}
                                value={days(s.clean_after_days)}
                                onClick={() => setPick('days')}
                            />
                        )}
                        <SettingsRow
                            icon={Trash2}
                            title={t('shopping.recently_deleted')}
                            value={t('shopping.kept_30_days')}
                            href="/settings/recently-deleted"
                        />
                    </SettingsGroup>
                    <p className="text-muted-foreground px-1 text-sm leading-normal">
                        {s.auto_clean ? t('shopping.cleanup_note', { count: s.clean_after_days }) : t('shopping.cleanup_note_off')}
                    </p>
                </div>

                <SettingsGroup label={t('shopping.s_archive')}>
                    <SettingsRow icon={Archive} title={t('shopping.archived_lists')} value={String(archived)} href="/m/shopping/archived" />
                </SettingsGroup>
            </ShoppingPage>

            <ChoiceSheet
                open={pick === 'shop'}
                onClose={close}
                title={t('shopping.default_shop')}
                value={s.default_shop}
                options={[{ value: null as string | null, label: t('shopping.none') }, ...shops.map((n) => ({ value: n, label: n }))]}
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
                title={t('shopping.clean_after')}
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
