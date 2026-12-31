import { Link } from '@inertiajs/react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';

import { Input } from '@/components/ui/input';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useT } from '@/lib/i18n';
import { backClick } from '@/lib/nav-origin';
import { cn } from '@/lib/utils';

// The module look (design-app.pen: Shopping XpODZ, Tasks wS3ki), shared by those modules' pages and sheets: the yellow Back pill with round paper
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
export function ModulePage({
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
            <SlidersHorizontal className="size-4" /> {t(open ? 'lists.fewer_details' : 'lists.more_details')} <Chevron className="size-4" />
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
                {t('lists.undo')}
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

export function SaveFailed() {
    const t = useT();
    return (
        <p role="alert" className="text-destructive text-sm">
            {t('lists.save_failed')}
        </p>
    );
}

/** A sheet's one main field: its label above it, big enough that iOS doesn't zoom. */
export function NameField({
    label,
    value,
    onChange,
    onEnter,
    onPaste,
    inputRef,
    maxLength,
    placeholder,
    actions,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    onEnter?: () => void;
    onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
    inputRef?: React.RefObject<HTMLInputElement | null>;
    maxLength?: number;
    placeholder?: string;
    actions?: ReactNode; // up to two 36px round buttons inside the field, on the right (New item's camera and mic)
}) {
    const id = useId();
    return (
        <div className="relative flex flex-col gap-1.5">
            <label htmlFor={id} className="text-primary self-start text-[13px] leading-4 font-semibold">
                {label}
            </label>
            <Input
                id={id}
                placeholder={placeholder}
                ref={inputRef}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
                onPaste={onPaste}
                maxLength={maxLength}
                autoComplete="off"
                className={cn(
                    'bg-surface-card focus-visible:border-primary h-[52px] rounded-[14px] px-[15px] text-[17px] focus-visible:border-2 focus-visible:px-3.5 focus-visible:ring-0 md:text-[17px]',
                    actions && 'pr-24 focus-visible:pr-24',
                )}
            />
            {actions && <span className="absolute right-2 bottom-2 flex gap-1.5">{actions}</span>}
        </div>
    );
}

/** The label over a card: icon, name, how many are open. */
export function GroupLabel({ icon: Icon, name, count, muted }: { icon: LucideIcon; name: string; count: number; muted?: boolean }) {
    return (
        <h2 className={`${EYEBROW} flex items-center gap-2 px-1`}>
            <Icon className="size-[15px] shrink-0" /> <span className="min-w-0 truncate">{name}</span>
            <span className={cn('ml-auto tracking-normal tabular-nums', !muted && 'text-primary')}>{count}</span>
        </h2>
    );
}

/** The page's tabs (Items / Lists / Shops). Switching is client-side, so it's instant and the header never moves. */
export function ViewTabs<V extends string>({ tabs, view, onPick }: { tabs: { key: V; label: string }[]; view: V; onPick: (v: V) => void }) {
    if (tabs.length < 2) return null; // a tab joins once there's something in it
    return (
        <div role="tablist" className="bg-primary/[0.07] flex h-9 rounded-full p-0.5">
            {tabs.map((x) => (
                <button
                    key={x.key}
                    type="button"
                    role="tab"
                    aria-selected={view === x.key}
                    onClick={() => onPick(x.key)}
                    className={cn(
                        'text-primary min-w-0 flex-1 truncate rounded-full px-2 text-[13px] font-medium tracking-[-0.1px]',
                        view === x.key && 'bg-surface-card font-semibold shadow-[0_3px_8px_#1211001f,0_1px_1px_#1211000a]',
                    )}
                >
                    {x.label}
                </button>
            ))}
        </div>
    );
}

/** The tab a module's page is on: the one the URL names, else the one used last on this device, else its first. */
export function useView<V extends string>(storageKey: string, initial: V | null, tabs: { key: V; label: string }[]): [V, (v: V) => void] {
    const [chosen, setChosen] = useState<V | null>(() => {
        try {
            return initial ?? (localStorage.getItem(storageKey) as V | null);
        } catch {
            return null; // storage blocked (private mode)
        }
    });
    const pick = (v: V) => {
        setChosen(v);
        try {
            localStorage.setItem(storageKey, v);
        } catch {
            /* not remembered, still applies for this visit */
        }
    };
    // A tab whose last list or shop is gone falls back to the first.
    return [tabs.find((x) => x.key === chosen)?.key ?? tabs[0].key, pick];
}

/** A list's icon on its paper tile. */
export function IconTile({ icon: Icon, small }: { icon: LucideIcon; small?: boolean }) {
    return (
        <span
            className={cn(
                'bg-surface text-primary flex shrink-0 items-center justify-center',
                small ? 'size-8 rounded-[10px]' : 'size-10 rounded-xl',
            )}
        >
            <Icon className={small ? 'size-4' : 'size-5'} />
        </span>
    );
}

/** One list, shop or person: tile, name, "4 of 12 bought", and what's left on the right. */
export function NavCard({
    href,
    tile,
    name,
    mark,
    sub,
    left,
    faded,
}: {
    href: string;
    tile: ReactNode;
    name: string;
    mark?: ReactNode;
    sub: string;
    left: number;
    faded?: boolean;
}) {
    const t = useT();
    return (
        <Link href={href} prefetch className={cn(`${CARD} flex items-center gap-3.5 p-4`, faded && 'opacity-55')}>
            {tile}
            <span className="min-w-0 flex-1">
                <span className="text-primary flex items-center gap-1.5 text-[17px] leading-[21px] font-bold">
                    <span className="truncate">{name}</span> {mark}
                </span>
                <span className="text-muted-foreground mt-[3px] block truncate text-[13px] leading-4">{sub}</span>
            </span>
            {left > 0 && (
                <span className="flex shrink-0 flex-col items-end">
                    <span className="text-primary text-[22px] leading-[27px] font-bold tabular-nums">{left}</span>
                    <span className="text-muted-foreground/85 text-xs leading-[15px]">{t('lists.left')}</span>
                </span>
            )}
        </Link>
    );
}

// Nothing here yet (design S0, T0): a drawing and a handwritten hint whose arrow ends at the tab bar's +. A computer has no
// + down there, so it gets a button instead.
export function EmptyHint({ image, hint, button, onAdd }: { image: string; hint: string; button: string; onAdd: () => void }) {
    return (
        <div className="flex min-h-[calc(100dvh-16.625rem)] flex-col">
            <div className="flex-1" />
            {/* Dark mode: a thin light glow, or the drawing's dark lines disappear into the page. */}
            <img
                src={image}
                alt=""
                width={1050}
                height={573}
                className="mx-auto h-[200px] w-full max-w-[350px] object-contain dark:[filter:drop-shadow(0_0_0.6px_#f7f5ee)_drop-shadow(0_0_0.6px_#f7f5ee)]"
            />
            {/* On a phone the hint keeps its distance to the right edge, like the + does, so the arrow always starts at its end. */}
            <p className="font-hand text-primary mt-3.5 mr-[85px] self-end text-right text-[28px] leading-[35px] font-bold text-balance md:mr-0 md:self-center md:text-center">
                {hint}
            </p>
            <div className="relative flex-1">
                {/* From the hint down to the +, however tall the screen: the line stretches, the arrowhead doesn't. Sideways phones have no room for it. */}
                <div
                    aria-hidden
                    className="text-primary pointer-events-none absolute -top-6 right-0.5 -bottom-[49px] w-20 md:hidden [@media(max-height:560px)]:hidden"
                >
                    <svg viewBox="0 0 80 204" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" {...PEN}>
                        <path d="M4 12c46-8 74 78 54 192" vectorEffect="non-scaling-stroke" />
                    </svg>
                    <svg viewBox="0 188 80 16" className="absolute inset-x-0 bottom-0 h-4 overflow-visible" {...PEN}>
                        <path d="M52.5 189l5.5 15 10.3-12.3" />
                    </svg>
                </div>
                <button
                    type="button"
                    onClick={onAdd}
                    className="bg-primary text-primary-foreground mx-auto mt-5 hidden h-14 items-center gap-2.5 rounded-full px-7 text-[17px] font-bold md:flex"
                >
                    <Plus className="size-5" /> {button}
                </button>
            </div>
        </div>
    );
}
const PEN = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
