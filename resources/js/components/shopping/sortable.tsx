import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus } from 'lucide-react';
import { type ReactNode } from 'react';

import { CARD } from '@/components/shopping/ui';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Row = { id: number; name: string };

/** A card of rows to drag into order (Your shops, a shop's aisles), with a "+ Add" row at the end. */
export function SortableCard<T extends Row>({
    rows,
    onOrder,
    render,
    add,
}: {
    rows: T[];
    onOrder: (next: T[]) => void;
    render: (row: T) => ReactNode; // everything right of the handle
    add: { label: string; sub?: string; onClick: () => void };
}) {
    const move = (from: number, to: number) => to >= 0 && to < rows.length && onOrder(arrayMove(rows, from, to));
    // Same pick-up as Home dashboard's order: hold ~0.2 s on touch so a swipe still scrolls; a short move with a mouse.
    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    );
    const at = (id: unknown) => rows.findIndex((r) => r.id === id);
    const onDragEnd = ({ active, over }: DragEndEvent) => over && active.id !== over.id && move(at(active.id), at(over.id));
    return (
        <div className={CARD}>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
                    {rows.map((r, i) => (
                        <SortableRow key={r.id} row={r} onMove={(by) => move(i, i + by)}>
                            {render(r)}
                        </SortableRow>
                    ))}
                </SortableContext>
            </DndContext>
            <button type="button" onClick={add.onClick} className="flex min-h-14 w-full items-center gap-3 py-2.5 pr-4 pl-12 text-left">
                <span className="border-border text-primary flex size-9 shrink-0 items-center justify-center rounded-[11px] border">
                    <Plus className="size-[18px]" />
                </span>
                <span className="min-w-0">
                    <span className="text-primary block text-base font-semibold">{add.label}</span>
                    {add.sub && <span className="text-muted-foreground block text-[13px]">{add.sub}</span>}
                </span>
            </button>
        </div>
    );
}

function SortableRow({ row, onMove, children }: { row: Row; onMove: (by: -1 | 1) => void; children: ReactNode }) {
    const t = useT();
    const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id });
    return (
        <div
            ref={setNodeRef}
            {...listeners}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={cn(
                'bg-surface-card relative flex items-center border-b pl-1 select-none [-webkit-touch-callout:none]',
                isDragging && 'z-10 shadow-lg',
            )}
        >
            <button
                type="button"
                ref={setActivatorNodeRef}
                // Arrow keys on the handle move the row (dnd-kit's keyboard sensor announces in English only).
                onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    onMove(e.key === 'ArrowUp' ? -1 : 1);
                }}
                aria-label={t('shopping.move_shop', { name: row.name })}
                className="text-muted-foreground flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg active:cursor-grabbing"
            >
                <GripVertical className="size-5" />
            </button>
            {children}
        </div>
    );
}
