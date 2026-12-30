<?php

namespace Modules\Shopping;

use App\Models\User;
use App\Support\Sharing\ShareAccess;
use App\Support\Trash\Trash;
use App\Support\Trash\TrashSource;
use Illuminate\Support\Collection;

// Shopping trash: deleted lists the person can see, and deleted items whose list they can see. Restoring
// an item brings back its trashed list first (CascadesTrash).
class ShoppingTrash implements TrashSource
{
    public static function list(User $user): Collection
    {
        $lists = ShoppingList::onlyTrashed()->visibleTo($user->id)->get()
            ->map(fn (ShoppingList $l) => Trash::row($l, 'list', $l->name));
        // Items on no list are the whole family's; the rest follow their list, itself possibly in the trash.
        $items = ShoppingItem::onlyTrashed()
            ->where(fn ($w) => $w->whereNull('shopping_list_id')->orWhereHas('list', fn ($q) => $q->withTrashed()->visibleTo($user->id)))
            ->with(['list' => fn ($q) => $q->withTrashed()])->get()
            ->map(fn (ShoppingItem $i) => Trash::row($i, 'item', $i->name, $i->list?->name));

        return $lists->concat($items);
    }

    public static function restore(User $user, string $type, int $id): ?string
    {
        $model = match ($type) {
            'list' => ShoppingList::onlyTrashed()->find($id),
            'item' => ShoppingItem::onlyTrashed()->with(['list' => fn ($q) => $q->withTrashed()])->find($id),
            default => null,
        };
        // find() is family-scoped, so an item on no list that turns up here is this family's: anyone in it may restore it.
        $allowed = $model instanceof ShoppingItem ? $model->editableBy($user) : ($model && app(ShareAccess::class)->canEdit($user, $model));
        if (! $allowed) {
            return null;
        }
        $model->restore();

        return $model instanceof ShoppingItem ? $model->path() : "/m/shopping/lists/{$model->id}";
    }
}
