import { Check, Hammer, Pill, ShoppingBasket, SquareDashed, type LucideIcon } from 'lucide-react';

import { useT } from '@/lib/i18n';
import { type Template } from '@/lib/shopping';
import { cn } from '@/lib/utils';

const ICON: Record<string, LucideIcon> = { grocery: ShoppingBasket, bricolage: Hammer, pharmacy: Pill, blank: SquareDashed };

/** The starting aisle sets as cards, each with its first aisles: New shop's Aisles row and Replace aisles. */
export function TemplateCards({ templates, value, onPick }: { templates: Template[]; value: string; onPick: (key: string) => void }) {
    const t = useT();
    return (
        <div className="flex flex-col gap-2.5">
            {templates.map((tp) => {
                const Icon = ICON[tp.key] ?? ShoppingBasket;
                const on = tp.key === value;
                return (
                    <button
                        key={tp.key}
                        type="button"
                        onClick={() => onPick(tp.key)}
                        aria-pressed={on}
                        className={cn(
                            'flex min-h-16 items-center gap-3 rounded-2xl border px-3.5 py-3 text-left',
                            on ? 'bg-sun-soft text-ink border-ink ring-ink ring-1' : 'bg-surface-card text-primary',
                        )}
                    >
                        <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', on ? 'bg-sun' : 'bg-surface')}>
                            <Icon className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-base font-semibold">{tp.label}</span>
                            <span className={cn('block text-[13px]', on ? 'text-ink-2' : 'text-muted-foreground')}>
                                {tp.key === 'blank'
                                    ? t('shopping.template_blank_sub')
                                    : tp.names.slice(0, 3).join(', ') + (tp.names.length > 3 ? ` +${tp.names.length - 3}` : '')}
                            </span>
                        </span>
                        {on && <Check className="size-5 shrink-0" />}
                    </button>
                );
            })}
        </div>
    );
}
