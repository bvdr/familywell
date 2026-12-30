import { Store } from 'lucide-react';

import { listIcon } from '@/lib/shopping';

// A shop's tile: its brand logo (built-in or found by the weekly sweep, Modules\Shopping\ShopBrands) on white, else
// the icon picked for it, else its first letter, so a local shop still reads at a glance. Logos are stored by us and cached for a year: no
// third party is asked while a list shows.
export function ShopLogo({
    name,
    logo,
    icon,
    className = 'size-10 rounded-xl text-[15px]',
}: {
    name: string;
    logo?: string | null;
    icon?: string; // 'store' is what a shop has until someone picks one
    className?: string;
}) {
    if (logo) {
        return (
            <span className={`flex shrink-0 items-center justify-center overflow-hidden border bg-white ${className}`}>
                <img src={logo} alt="" loading="lazy" decoding="async" className="size-full object-contain" />
            </span>
        );
    }
    const Icon = icon && icon !== 'store' ? listIcon(icon) : null;
    const letter = name.trim().charAt(0).toLocaleUpperCase();
    return (
        <span className={`bg-surface text-primary flex shrink-0 items-center justify-center font-bold tracking-normal ${className}`} aria-hidden>
            {Icon ? <Icon className="size-1/2" /> : letter || <Store className="size-5" />}
        </span>
    );
}
