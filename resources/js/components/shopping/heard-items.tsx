import { Minus, Plus, X } from 'lucide-react';

import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** − n +, the add sheet's amount. `n` null: the amount is words only ("a few"). */
export function Stepper({ n, unit, onStep, className }: { n: number | null; unit?: string; onStep: (by: number) => void; className?: string }) {
    const t = useT();
    return (
        <span className={cn('bg-border flex shrink-0 items-center rounded-full p-[3px]', className)}>
            <button
                type="button"
                onClick={() => onStep(-1)}
                aria-label={t('shopping.decrease')}
                className="bg-surface-card text-primary flex size-9 items-center justify-center rounded-full"
            >
                <Minus className="size-[18px]" />
            </button>
            <span aria-live="polite" className="text-primary min-w-10 px-1.5 text-center text-[17px] font-bold tabular-nums">
                {n ?? '–'}
                {unit && <span className="text-[13px] font-semibold"> {unit}</span>}
            </span>
            <button
                type="button"
                onClick={() => onStep(1)}
                aria-label={t('shopping.increase')}
                className="bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground flex size-9 items-center justify-center rounded-full border"
            >
                <Plus className="size-[18px]" />
            </button>
        </span>
    );
}

export const stepped = (n: number | null, by: number) => Math.max(1, Math.floor(n ?? 1) + by);

/** One of several things heard at once. `measure`: kg, g, l, ml, the units a number means nothing without. */
export type HeardRow = { name: string; n: number | null; words: string; measure: string; department: string; note: string; dup?: string }; // dup: says it's there already

// One breath, several items (design MbRJU): each with its name to fix and how many. Amounts keep the number and drop the
// unit, except a measure: "500 g" saved as 500 would be wrong.
export function HeardItems({ rows, onChange }: { rows: HeardRow[]; onChange: (rows: HeardRow[]) => void }) {
    const t = useT();
    const set = (at: number, patch: Partial<HeardRow>) => onChange(rows.map((r, i) => (i === at ? { ...r, ...patch } : r)));
    return (
        <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
                <li key={i}>
                    <div className="flex items-center gap-2">
                        <input
                            value={r.name}
                            onChange={(e) => set(i, { name: e.target.value })}
                            maxLength={255}
                            autoComplete="off"
                            aria-label={t('shopping.item_label')}
                            className="bg-surface-card text-primary focus:border-primary h-12 min-w-0 flex-1 rounded-xl border px-3.5 text-[17px] outline-none focus:border-2 focus:px-[13px]"
                        />
                        <Stepper n={r.n} unit={r.measure} onStep={(by) => set(i, { n: stepped(r.n, by) })} />
                        <button
                            type="button"
                            onClick={() => onChange(rows.filter((_, at) => at !== i))}
                            aria-label={`${t('shopping.remove')} ${r.name}`}
                            className="text-primary relative flex size-8 shrink-0 items-center justify-center rounded-full before:absolute before:-inset-y-1.5 before:-right-1.5 before:left-0"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                    {r.dup && <p className="text-muted-foreground px-3.5 pt-1 text-[13px]">{r.dup}</p>}
                </li>
            ))}
        </ul>
    );
}
