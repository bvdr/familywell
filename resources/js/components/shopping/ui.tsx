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

export const EYEBROW = 'text-muted-foreground font-mono text-[11.5px] leading-[15px] font-semibold tracking-[1.2px] uppercase';
/** The smaller label over a group on the settings pages. */
export const EYEBROW_SM = 'text-muted-foreground font-mono text-[11px] leading-[14px] font-semibold tracking-[1px] uppercase';
// The card's edge, drawn over its rows as in the design: a border would make every card 2px taller, and an outline or an
// inset shadow disappears behind rows that have their own background.
const EDGE =
    'relative isolate after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:border after:border-border';
/** The line between two rows, drawn over the upper one: `divide-y` would add 1px per row and push a long list down. */
export const LINES =
    '[&>*:not(:last-child)]:relative [&>*:not(:last-child)]:after:absolute [&>*:not(:last-child)]:after:inset-x-0 [&>*:not(:last-child)]:after:bottom-0 [&>*:not(:last-child)]:after:h-px [&>*:not(:last-child)]:after:bg-border';
// A text button drawn at the design's height, with a thumb-sized target around it.
const HIT = 'relative before:absolute before:-inset-x-2 before:-inset-y-2.5';
export const CARD = `bg-surface-card overflow-hidden rounded-[20px] ${EDGE}`;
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
        <div className="mx-auto w-full max-w-2xl">
            <div className="bg-background sticky top-0 z-20 flex items-center gap-2 px-5 py-2.5">
                <Link
                    href={back}
                    onClick={backClick}
                    prefetch
                    className="bg-accent-strong text-accent-strong-foreground inline-flex h-[38px] items-center gap-1 rounded-full pr-4 pl-2.5 text-sm font-semibold"
                >
                    <ChevronLeft className="size-[18px]" /> {t('common.back')}
                </Link>
                <span className="ml-auto flex items-center gap-2">{actions}</span>
                <div aria-hidden className="from-background pointer-events-none absolute inset-x-0 top-full h-4 bg-gradient-to-b to-transparent" />
            </div>
            {/* `className` sets the space between blocks, which the design varies per page (20, 22 or 24px). */}
            <div className={cn('flex flex-col gap-5 px-5 pt-3 pb-[calc(2.5rem+env(safe-area-inset-bottom))]', className)}>
                <h1 className="font-title text-primary flex min-w-0 items-center gap-2.5 text-[28px] leading-[34px] font-bold tracking-[-0.9px]">
                    {lead}
                    <span className="min-w-0 break-words">{title}</span>
                </h1>
                {children}
            </div>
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
                'bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground h-14 w-full truncate rounded-full border-2 px-5 text-[17px] font-bold disabled:opacity-50',
                className,
            )}
        />
    );
}

/**
 * A sheet as this design draws it: the shared modal with a bigger title and a round paper X. On phones the grabber, the
 * header and the button also sit where the design has them (18px apart, 32px under the button; `compact`: 16px and a
 * smaller title, for the sheets that open with a sentence). Set here with selectors, so the other modules' sheets stay.
 */
export function Sheet({ className, compact, ...props }: ComponentProps<typeof ResponsiveModal> & { compact?: boolean }) {
    return (
        <ResponsiveModal
            {...props}
            className={cn(
                '[&_h2]:font-title [&_h2]:leading-9 [&_h2]:font-bold [&_h2]:tracking-[-0.8px]',
                compact ? '[&_h2]:relative [&_h2]:top-0.5 [&_h2]:text-2xl' : '[&_h2]:text-[26px]',
                '[&_[aria-label=Close]]:bg-surface [&_[aria-label=Close]]:text-primary [&_[aria-label=Close]]:m-0 [&_[aria-label=Close]]:size-9',
                '[&_[aria-label=Close]>svg]:size-[18px]',
                // The tallest sheet stops at the same height in every drawing (71px from the top of an 830px page).
                'max-md:max-h-[91.5dvh] max-md:rounded-t-[28px] max-md:border-0 max-md:[--sheet-foot:2rem]',
                'max-md:[&>div:nth-child(1)]:mb-0 max-md:[&>div:nth-child(1)]:h-[5px]',
                compact ? 'max-md:[&>div:nth-child(2)]:my-4' : 'max-md:[&>div:nth-child(2)]:my-[18px]',
                'max-md:[&>div:nth-child(2)]:pt-0 max-md:[&>div:nth-child(4)]:border-t-0',
                className,
            )}
        />
    );
}

/** `dense`: the picker for many shops, with 52px rows. */
export function SheetCard({ children, dense, className }: { children: ReactNode; dense?: boolean; className?: string }) {
    return (
        <div
            className={cn('bg-surface-card flex flex-col overflow-hidden rounded-[14px]', EDGE, LINES, dense && '[&>button]:min-h-[52px]', className)}
        >
            {children}
        </div>
    );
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
            <span className="text-primary shrink-0 text-[15px]">{label}</span>
            {children ?? (
                <span className="ml-auto flex min-w-0 items-center gap-3">
                    <span className={cn('truncate text-[15px]', strong ? 'text-primary font-semibold' : 'text-muted-foreground')}>{value}</span>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" />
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
            className={`text-muted-foreground flex h-[25px] items-center gap-2 self-start px-1 text-sm font-semibold ${HIT}`}
        >
            <SlidersHorizontal className="size-4" /> {t(open ? 'shopping.fewer_details' : 'shopping.more_details')} <Chevron className="size-4" />
        </button>
    );
}

/** One choice in a picker sheet: one tap picks it. */
export function PickRow({ on, onClick, lead, title, sub }: { on: boolean; onClick: () => void; lead?: ReactNode; title: string; sub?: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={on}
            className={cn('flex min-h-14 w-full items-center gap-3 py-2 pr-4 text-left', lead ? 'pl-3' : 'pl-4')}
        >
            {lead}
            <span className="min-w-0 flex-1">
                <span className="text-primary block truncate text-[15px] font-semibold">{title}</span>
                {sub && <span className="text-muted-foreground block text-[13px]">{sub}</span>}
            </span>
            {on && <Check className="text-primary size-[18px] shrink-0" />}
        </button>
    );
}

/** The yellow last row of a picker: "Add new list", "Add “ba” as a new shop". */
export function AddRow({ onClick, disabled, wide, children }: { onClick: () => void; disabled?: boolean; wide?: boolean; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="bg-sun-soft text-ink flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left text-[15px] font-bold disabled:opacity-60"
        >
            {/* `wide`: as wide as the shop tiles above it, so the names line up. */}
            <span className={cn('bg-sun border-ink flex shrink-0 items-center justify-center rounded-full border', wide ? 'size-8' : 'size-7')}>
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
            <div className="flex flex-col gap-4 pb-6">
                {lead && <p className="text-primary/90 text-sm">{lead}</p>}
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
        <div role="status" className="bg-primary text-primary-foreground flex min-h-[52px] items-center gap-2.5 rounded-full pr-2.5 pl-4 shadow-lg">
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
    const cls = `text-primary/90 flex min-h-[25px] items-center gap-1.5 self-center text-sm font-semibold ${HIT}`;
    const body = (
        <>
            <Icon className="size-[15px] shrink-0" /> {children} <ChevronRight className="size-[15px] shrink-0" />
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

/** A group of settings rows under its small label (Shopping settings). */
export function SetGroup({ label, children, foot }: { label: string; children: ReactNode; foot?: string }) {
    return (
        <section className="flex flex-col gap-2">
            <h2 className={EYEBROW_SM}>{label}</h2>
            <div className={`${CARD} ${LINES}`}>{children}</div>
            {foot && <p className="text-muted-foreground text-[12.5px] leading-[18px] font-medium">{foot}</p>}
        </section>
    );
}

/** One settings row (Shopping settings, a shop's Name and Logo): icon, title, then its value or a switch (`children`). */
export function SetRow({
    icon: Icon,
    label,
    sub,
    value,
    href,
    onClick,
    children,
}: {
    icon: LucideIcon;
    label: string;
    sub?: string;
    value?: string;
    href?: string;
    onClick?: () => void;
    children?: ReactNode;
}) {
    const body = (
        <>
            <Icon className="text-primary/90 size-[18px] shrink-0" />
            <span className="min-w-0 flex-1">
                <span className="text-primary block text-[15.5px] leading-[19px] font-medium">{label}</span>
                {sub && <span className="text-muted-foreground mt-0.5 block text-[13px] leading-4">{sub}</span>}
            </span>
            {children ?? (
                <>
                    <span className="text-muted-foreground max-w-[50%] shrink-0 truncate text-sm leading-[17px] font-medium">{value}</span>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                </>
            )}
        </>
    );
    const cls = 'flex w-full items-center gap-3 px-4 py-[13px] text-left';
    if (href)
        return (
            <Link href={href} prefetch className={cls}>
                {body}
            </Link>
        );
    return onClick ? (
        <button type="button" onClick={onClick} className={cls}>
            {body}
        </button>
    ) : (
        <div className={cls}>{body}</div>
    );
}
