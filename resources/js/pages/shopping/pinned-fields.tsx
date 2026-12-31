import { Head } from '@inertiajs/react';
import { useState } from 'react';

import { ModulePage, SetGroup, SetRow } from '@/components/module-ui';
import { SettingsSwitch } from '@/components/settings-ui';
import AppLayout from '@/layouts/app-layout';
import { useT } from '@/lib/i18n';
import { save } from '@/lib/save';
import { ITEM_FIELDS, type ItemField } from '@/lib/shopping';

// Pinned fields (design S3d), from Shopping settings: a pinned field shows on New item right away, the rest wait under
// More details. For the whole family. A switched row moves to the other group, where the sheet will have it too.
export default function PinnedFields({ pinned: initial }: { pinned: ItemField[] }) {
    const t = useT();
    const [pinned, setPinned] = useState(initial);
    const toggle = (field: ItemField) => {
        const next = pinned.includes(field) ? pinned.filter((f) => f !== field) : [...pinned, field];
        setPinned(next);
        void save('patch', route('shopping.settings.update'), { pinned_fields: next });
    };
    const rows = (on: boolean) =>
        ITEM_FIELDS.filter((f) => pinned.includes(f.key) === on).map((f) => (
            <SetRow key={f.key} icon={f.icon} label={t(f.label)}>
                <SettingsSwitch small on={on} onToggle={() => toggle(f.key)} label={t(f.label)} />
            </SetRow>
        ));
    const [front, under] = [rows(true), rows(false)];
    return (
        <AppLayout
            hideMobileHeader
            hideTabBar
            breadcrumbs={[
                { title: t('nav.shopping'), href: '/m/shopping' },
                { title: t('shopping.pinned_fields'), href: '/m/shopping/settings/fields' },
            ]}
        >
            <Head title={t('shopping.pinned_fields')} />
            <ModulePage className="gap-[22px]" back="/m/shopping/settings" title={t('shopping.pinned_fields')}>
                {front.length > 0 && <SetGroup label={t('shopping.fields_on_sheet')}>{front}</SetGroup>}
                {under.length > 0 && <SetGroup label={t('shopping.fields_under_details')}>{under}</SetGroup>}
                <p className="text-muted-foreground text-[12.5px] leading-[18px] font-medium">{t('shopping.pinned_fields_note')}</p>
            </ModulePage>
        </AppLayout>
    );
}
