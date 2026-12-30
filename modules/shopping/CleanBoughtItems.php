<?php

namespace Modules\Shopping;

use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Auto-clean (design S1d / S2c): bought items leave their list N days after they were ticked, into Recently deleted
 * (the module's 30-day soft delete), so a long-lived list doesn't fill with struck-through rows. N is the list's own
 * clean_after_days (0 = never) or else the family's setting, when its auto-clean is on. Daily.
 */
class CleanBoughtItems extends Command
{
    protected $signature = 'shopping:clean-bought';

    protected $description = 'Move bought shopping items past their list\'s clean-up time to Recently deleted';

    public function handle(): int
    {
        $settings = DB::table('shopping_settings')->get()->keyBy('family_id');
        $moved = 0;
        // Families with no settings row yet follow the defaults (on, 7 days).
        $default = function (int $familyId) use ($settings): int {
            $family = $settings[$familyId] ?? null;

            return ($family->auto_clean ?? true) ? ($family->clean_after_days ?? 7) : 0;
        };
        $clean = function (Builder $items, int $days) use (&$moved) {
            if ($days < 1) {
                return;
            }
            // Through the model, one by one: SoftDeletes + CascadesTrash keep Recently deleted and restore right.
            // eachById, not each: deleting while paging by offset would skip rows past the first thousand. The family
            // scope is off (no active family here) but the trash scope stays, or trashed items would be trashed again.
            $items->where('bought', true)->where('bought_at', '<', now()->subDays($days))
                ->eachById(function (ShoppingItem $item) use (&$moved) {
                    $item->delete();
                    $moved++;
                });
        };
        // "Nothing in them is cleaned up" (S3a): archived lists are left alone.
        foreach (ShoppingList::withoutGlobalScope('family')->whereNull('archived_at')->get(['id', 'family_id', 'clean_after_days']) as $list) {
            $clean(ShoppingItem::withoutGlobalScope('family')->where('shopping_list_id', $list->id), $list->clean_after_days ?? $default($list->family_id));
        }
        // Items on no list follow the family's setting.
        foreach (ShoppingItem::withoutGlobalScope('family')->whereNull('shopping_list_id')->where('bought', true)->distinct()->pluck('family_id') as $familyId) {
            $clean(ShoppingItem::withoutGlobalScope('family')->whereNull('shopping_list_id')->where('family_id', $familyId), $default((int) $familyId));
        }
        $this->info("Moved {$moved} bought items to Recently deleted.");

        return self::SUCCESS;
    }
}
