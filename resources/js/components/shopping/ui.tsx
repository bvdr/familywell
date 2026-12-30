import { Link } from '@inertiajs/react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { type ComponentProps, type ReactNode } from 'react';

import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useT } from '@/lib/i18n';
import { backClick } from '@/lib/nav-origin';
import { cn } from '@/lib/utils';

// The Shopping look (design-app.pen, node XpODZ), shared by its pages and sheets: the yellow Back pill with round paper
// buttons beside it, display titles, white cards, and sheets that open ON TOP of each other (New item > List > New list),
// each with its own title and X, as drawn. Colours are theme tokens, so the family's skin and dark mode still apply.

export const EYEBROW = 'text-muted-foreground font-mono text-[11.5px] font-semibold tracking-[0.1em] uppercase';
export const CARD = 'bg-surface-card overflow-hidden rounded-[20px] border';
const ROUND = 'bg-surface text-primary flex size-[38px] shrink-0 items-center justify-center rounded-full';

/** A page: Back (and its round buttons) pinned at the top, the title, then the content in one column. */
export function ShoppingPage({
    back,
    actions,
    lead,
    title,
    children,
    className,
}: {
    back: string; // where Back goes when the page wasn't reached from inside the app
    actions?: ReactNode;
    lead?: ReactNode; // the tile before the title: the cart, a shop's logo
    title: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    const t = useT();
    return (
        <div className={cn('mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 pt-3 pb-10', className)}>
            <div className="bg-background sticky top-0 z-20 -mx-5 -mt-3 flex items-center gap-2 px-5 pt-3 pb-1">
                <Link
                    href={back}
                    onClick={backClick}
                    prefetch
                    className="bg-accent-strong text-accent-strong-foreground inline-flex h-[38px] items-center gap-1 rounded-full pr-4 pl-2.5 text-[15px] font-semibold"
                >
                    <ChevronLeft className="size-5" /> {t('common.back')}
                </Link>
                <span className="ml-auto flex items-center gap-2">{actions}</span>
                <div aria-hidden className="from-background pointer-events-none absolute inset-x-0 top-full h-4 bg-gradient-to-b to-transparent" />
            </div>
            <h1 className="font-display text-primary flex min-w-0 items-center gap-2.5 text-[28px] leading-[1.1] font-bold tracking-[-1px]">
                {lead}
                <span className="min-w-0 break-words">{title}</span>
            </h1>
            {children}
        </div>
    );
}

export function RoundButton({ icon: Icon, label, ...rest }: { icon: LucideIcon; label: string } & ({ href: string } | { onClick: () => void })) {
    return 'href' in rest ? (
        <Link href={rest.href} prefetch aria-label={label} className={ROUND}>
            <Icon className="size-[18px]" />
        </Link>
    ) : (
        <button type="button" onClick={rest.onClick} aria-label={label} className={ROUND}>
            <Icon className="size-[18px]" />
        </button>
    );
}

/** The yellow button at the bottom of a sheet. */
export function Cta({ className, ...props }: ComponentProps<'button'>) {
    return (
        <button
            type="button"
            {...props}
            className={cn(
                'bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground h-[52px] w-full truncate rounded-full border-2 px-5 text-[17px] font-bold disabled:opacity-50',
                className,
            )}
        />
    );
}

/** A sheet as this design draws it: the shared modal with a bigger title and a round paper X. */
export function Sheet({ className, ...props }: ComponentProps<typeof ResponsiveModal>) {
    return (
        <ResponsiveModal
            {...props}
            className={cn(
                '[&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:tracking-[-0.8px]',
                '[&_[aria-label=Close]]:bg-surface [&_[aria-label=Close]]:text-primary [&_[aria-label=Close]]:mr-0 [&_[aria-label=Close]]:size-9',
                className,
            )}
        />
    );
}

export function SheetCard({ children }: { children: ReactNode }) {
    return <div className="bg-surface-card divide-border flex flex-col divide-y overflow-hidden rounded-2xl border">{children}</div>;
}

/** Icon, label, then its value: a tap opens a sheet for it; with `children` the value is a control instead. */
export function SheetRow({
    icon: Icon,
    label,
    value,
    strong,
    onClick,
    children,
}: {
    icon: LucideIcon;
    label: string;
    value?: string;
    strong?: boolean; // the value in ink, as on the rows that always show (Where to buy)
    onClick?: () => void;
    children?: ReactNode;
}) {
    const body = (
        <>
            <Icon className="text-muted-foreground size-[18px] shrink-0" />
            <span className="text-primary shrink-0 text-base">{label}</span>
            {children ?? (
                <span className="ml-auto flex min-w-0 items-center gap-2.5">
                    <span className={cn('truncate text-base', strong ? 'text-primary font-semibold' : 'text-muted-foreground')}>{value}</span>
                    <ChevronRight className="text-muted-foreground size-[18px] shrink-0" />
                </span>
            )}
        </>
    );
    const cls = 'relative flex min-h-14 w-full items-center gap-3 px-4 py-1.5 text-left';
    return onClick ? (
        <button type="button" onClick={onClick} className={cls}>
            {body}
        </button>
    ) : (
        <div className={cls}>{body}</div>
    );
}

/** "More details ⌄" / "Fewer details ^". */
export function DetailsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
    const t = useT();
    const Chevron = open ? ChevronUp : ChevronDown;
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            className="text-muted-foreground flex min-h-11 items-center gap-2 self-start px-1 text-[15px] font-semibold"
        >
            <SlidersHorizontal className="size-4" /> {t(open ? 'shopping.fewer_details' : 'shopping.more_details')} <Chevron className="size-4" />
        </button>
    );
}

/** One choice in a picker sheet: one tap picks it. */
export function PickRow({ on, onClick, lead, title, sub }: { on: boolean; onClick: () => void; lead?: ReactNode; title: string; sub?: ReactNode }) {
    return (
        <button type="button" onClick={onClick} aria-pressed={on} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-left">
            {lead}
            <span className="min-w-0 flex-1">
                <span className="text-primary block truncate text-base font-semibold">{title}</span>
                {sub && <span className="text-muted-foreground block text-sm">{sub}</span>}
            </span>
            {on && <Check className="text-primary size-5 shrink-0" />}
        </button>
    );
}

/** The yellow last row of a picker: "Add new list", "Add “ba” as a new shop". */
export function AddRow({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="bg-sun-soft text-ink flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left text-base font-semibold disabled:opacity-60"
        >
            <span className="bg-sun border-ink flex size-[30px] shrink-0 items-center justify-center rounded-full border">
                <Plus className="size-4" />
            </span>
            <span className="min-w-0 truncate">{children}</span>
        </button>
    );
}

/** A sheet with one list of choices; a tap picks and closes. */
export function ChoiceSheet<T extends string | number | null>({
    open,
    onClose,
    title,
    lead,
    value,
    options,
    onPick,
    children,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    lead?: string;
    value: T;
    options: { value: T; label: string; sub?: string; lead?: ReactNode }[];
    onPick: (v: T) => void;
    children?: ReactNode; // under the choices
}) {
    return (
        <Sheet open={open} onOpenChange={(o) => !o && onClose()} title={title}>
            <div className="flex flex-col gap-4 pb-4">
                {lead && <p className="text-primary text-[15px]">{lead}</p>}
                <SheetCard>
                    {options.map((o) => (
                        <PickRow
                            key={String(o.value)}
                            on={o.value === value}
                            title={o.label}
                            sub={o.sub}
                            lead={o.lead}
                            onClick={() => {
                                onPick(o.value);
                                onClose();
                            }}
                        />
                    ))}
                </SheetCard>
                {children}
            </div>
        </Sheet>
    );
}

/** The dark pill at the bottom: a tick with what happened, and Undo. */
export function UndoToast({ children, onUndo }: { children: ReactNode; onUndo: () => void }) {
    const t = useT();
    return (
        <div role="status" className="bg-primary text-primary-foreground flex min-h-[52px] items-center gap-2.5 rounded-full pr-2 pl-4 shadow-lg">
            <span className="bg-accent-strong text-accent-strong-foreground flex size-6 shrink-0 items-center justify-center rounded-full">
                <Check className="size-3.5" strokeWidth={3} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{children}</span>
            <button type="button" onClick={onUndo} className="text-accent-strong min-h-11 px-2.5 text-[15px] font-bold">
                {t('shopping.undo')}
            </button>
        </div>
    );
}

/** A quiet link under the content: "2 archived lists ›", "Merge into another shop ›". */
export function QuietLink({
    icon: Icon,
    children,
    ...rest
}: { icon: LucideIcon; children: ReactNode } & ({ href: string } | { onClick: () => void })) {
    const cls = 'text-primary flex min-h-11 items-center gap-2 self-center text-[15px] font-semibold';
    const body = (
        <>
            <Icon className="size-4 shrink-0" /> {children} <ChevronRight className="size-4 shrink-0" />
        </>
    );
    return 'href' in rest ? (
        <Link href={rest.href} prefetch className={cls}>
            {body}
        </Link>
    ) : (
        <button type="button" onClick={rest.onClick} className={cls}>
            {body}
        </button>
    );
}
