<?php

namespace Modules\Shopping;

use App\Events\ShoppingChanged;
use App\Models\Family;
use App\Models\User;
use App\Support\Modules\Hooks;
use App\Support\Realtime;
use App\Support\Sharing\ShareAccess;
use App\Support\Tenancy\BelongsToFamily;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Trash\CascadesTrash;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;
use Modules\Notifications\Notify;

// A thing to buy. It may sit on a list or on none (design XpODZ: "No list needed"): an item without a list belongs to
// the whole family, one on a list follows that list's sharing. Ask visibleTo() / editableBy() below, never the list
// directly, or list-less items fall through.
class ShoppingItem extends Model
{
    use BelongsToFamily;

    // 30-day trash; restoring an item from a deleted list restores the list first (see CascadesTrash).
    use CascadesTrash, SoftDeletes;

    protected array $trashParents = ['list'];

    protected $table = 'shopping_items';

    protected $fillable = ['shopping_list_id', 'name', 'quantity', 'department', 'bought', 'note', 'assigned_to', 'due_date', 'position', 'created_by', 'store', 'alt_stores'];

    protected $casts = ['bought' => 'boolean', 'alt_stores' => 'array', 'due_date' => 'date', 'bought_at' => 'datetime'];

    // Mirror the column default so a freshly created model (no refresh) already reads 'other',
    // which the AisleGuesser `created` hook relies on.
    protected $attributes = ['department' => 'other'];

    protected static function booted(): void
    {
        // "Move one once and it stays there next time" (S3c): a new item starts in the aisle its last namesake was in.
        // Before the AI guess below, which only looks at items still in "other", so what the family chose wins.
        static::creating(function (self $item) {
            if ($item->department === 'other') {
                $item->department = static::rememberedAisle($item) ?? 'other';
            }
        });
        // Every create path (quick-add, shop add, voice/paste bulk, inventory replenish, list copy)
        // funnels through here, so items left in "Other" get an AI aisle guess after the response.
        static::created(fn (self $item) => AisleGuesser::queue($item));
        // When it was ticked (every path: web, MCP, offline replay): auto-clean and a shop's "Last trip" read it.
        static::saving(function (self $item) {
            // One spelling per shop, on every path (web, MCP, Inventory, "Just say it"): "lidl" is saved as the family's
            // "Lidl", and the old name of a merged shop as the shop it went into. A new name becomes a shop.
            // Only inside a family: without one the shop lookup would see every family's shops.
            if ($item->isDirty('store') && CurrentFamily::id()) {
                $item->store = ShoppingShop::ensure($item->store)?->name;
            }
            if ($item->isDirty('alt_stores') && $item->alt_stores && CurrentFamily::id()) {
                $item->alt_stores = array_values(array_unique(array_filter(array_map(fn ($s) => ShoppingShop::ensure($s)?->name, $item->alt_stores))));
            }
            if ($item->isDirty('bought')) {
                $item->bought_at = $item->bought ? now() : null;
            }
        });
    }

    /**
     * Fold a typed name down to what a human would call "the same item": case-insensitive, whitespace
     * collapsed, surrounding punctuation dropped ("Milk", " milk ", "milk." all match). Used by the
     * duplicate warning on add and the paste de-dupe. Not a SQL expression on purpose (sqlite/mysql
     * disagree on unicode LOWER), so callers compare in PHP over a list's active items.
     */
    public static function normalizeName(string $name): string
    {
        $name = mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name) ?? $name));

        return preg_replace('/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/u', '', $name) ?? $name;
    }

    /**
     * The aisle this item's newest namesake sits in, when the shop it will be bought at has that aisle; a namesake at
     * the same shop first. The items themselves are the memory (trash included, so it outlives auto-clean by 30 days).
     * ponytail: exact name, case-insensitive; a remembered-aisles table if families want it to last longer.
     */
    private static function rememberedAisle(self $item): ?string
    {
        $familyId = (int) ($item->family_id ?: CurrentFamily::id());
        $before = static::withoutGlobalScopes()->where('family_id', $familyId)
            ->whereRaw('lower(name) = ?', [mb_strtolower(trim((string) $item->name))])
            ->where('department', '!=', 'other')
            ->latest('updated_at')->limit(20)->get(['id', 'department', 'store']);
        if ($before->isEmpty()) {
            return null;
        }
        $slugs = array_column(ShoppingAisle::resolve($item->store ?? $item->list?->store, $familyId), 'slug');

        return $before->sortByDesc(fn (self $i) => $i->store === $item->store)
            ->first(fn (self $i) => in_array($i->department, $slugs, true))?->department;
    }

    /** Items $userId can see: those on no list (the whole family's), plus those on a list they can see. */
    public function scopeVisibleTo(Builder $query, int $userId): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereNull('shopping_list_id')
            ->orWhereHas('list', fn (Builder $l) => $l->visibleTo($userId)));
    }

    /** Without the archived lists' items: those stay out of Lists, Items and Shops (S3a). */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereNull('shopping_list_id')
            ->orWhereHas('list', fn (Builder $l) => $l->whereNull('archived_at')));
    }

    /**
     * Whether $user may change this item: an editor of its list, or anyone in the family for one without a list.
     * The family check is explicit because route binding runs before the family scope is on. A list that is gone
     * (trashed) is a no: shopping_list_id decides, not whether the relation loads.
     */
    public function editableBy(User $user): bool
    {
        if ((int) $this->family_id !== (int) CurrentFamily::id()) {
            return false;
        }

        return $this->shopping_list_id === null || ($this->list && app(ShareAccess::class)->canEdit($user, $this->list));
    }

    /** Where this item is looked at: its list, or the Items tab. */
    public function path(): string
    {
        return $this->shopping_list_id ? "/m/shopping/lists/{$this->shopping_list_id}" : '/m/shopping';
    }

    /** The items an add competes with for the duplicate check: $list's, or those on no list. */
    private static function siblings(?ShoppingList $list): Builder
    {
        return static::query()->where('shopping_list_id', $list?->id)->where('bought', false);
    }

    /**
     * Push "$body" to everyone who can see this item: its list's people, or the family.
     */
    public function notifyPeople(User $actor, string $body): void
    {
        $this->list
            ? Notify::toAccessOf($this->list, 'shopping', $actor->id, $this->list->name, $body, $this->path())
            : Notify::push(Family::find($this->family_id)?->members ?? [], 'shopping', $actor->id, 'Shopping', $body, $this->path());
    }

    /**
     * The not-yet-bought item on $list (null: among the items on no list) that reads as the same thing as $name, if any. Bought items
     * don't count: buying milk again next week is not a duplicate. ponytail: loads the list's active
     * names and compares in PHP — lists are tens of rows, not thousands.
     */
    public static function activeDuplicate(?ShoppingList $list, string $name): ?self
    {
        $key = static::normalizeName($name);
        if ($key === '') {
            return null;
        }

        return static::siblings($list)->get(['id', 'name', 'quantity'])
            ->first(fn (self $i) => static::normalizeName($i->name) === $key);
    }

    /**
     * Drop repeated names within one voice/paste batch (first occurrence wins) so "milk, eggs, milk"
     * reviews as two items. Rows are the parser's ['name' => ..] arrays.
     *
     * @param  list<array{name: string}>  $items
     * @return list<array{name: string}>
     */
    public static function dedupeNames(array $items): array
    {
        $seen = [];
        $out = [];
        foreach ($items as $item) {
            $key = static::normalizeName($item['name'] ?? '');
            if ($key !== '' && isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $out[] = $item;
        }

        return $out;
    }

    /**
     * Mark parsed rows whose name is already on $list as an active item (`on_list` => true) so the
     * voice/paste review screen can tag them. Rows are still added if the user keeps them.
     *
     * @param  list<array{name: string}>  $items
     * @return list<array{name: string, on_list?: bool}>
     */
    public static function flagOnList(?ShoppingList $list, array $items): array
    {
        $active = static::siblings($list)->pluck('name')->map(fn ($n) => static::normalizeName($n))->flip();

        return array_map(fn ($item) => $active->has(static::normalizeName($item['name'] ?? '')) ? $item + ['on_list' => true] : $item, $items);
    }

    /**
     * Add several items at once (voice / photo / paste, a recipe's ingredients) to $list, or to no list, with ONE
     * summary push instead of one per item, and one realtime refresh. Each item still goes through the `created` hook
     * (aisle guess).
     *
     * @param  list<array{name: string, quantity?: ?string, department?: ?string, note?: ?string}>  $items
     */
    public static function addMany(User $by, ?ShoppingList $list, array $items, ?string $store = null): void
    {
        $last = null;
        // Last one first: Items shows the newest at the top, so what was said first ends up first there too.
        foreach (array_reverse(array_values($items), true) as $i => $item) {
            $last = static::create([
                'shopping_list_id' => $list?->id,
                'name' => $item['name'],
                'quantity' => $item['quantity'] ?? null,
                'department' => $item['department'] ?? 'other',
                'note' => $item['note'] ?? null,
                'store' => $store,
                'position' => $i,
                'created_by' => $by->id,
            ]);
        }

        $last?->notifyPeople($by, "{$by->name} added ".count($items).' items');
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));
    }

    /**
     * Side effects of an item's bought flag having been saved (web toggle or MCP update). Shared so both
     * paths behave the same:
     *  - "Shopping done": ping everyone when the last unbought item just got checked off;
     *  - the `shopping.item.bought` hook on the not-bought -> bought edge only (Inventory restocks from it,
     *    so re-checking an already-bought item can't replenish twice).
     */
    public function settleBought(bool $wasBought, User $actor): void
    {
        if (! $this->bought) {
            return;
        }
        $list = $this->list;
        if ($list && $list->items()->where('bought', false)->doesntExist() && $list->items()->count() > 0) {
            Notify::toAccessOf($list, 'shopping', $actor->id, 'Shopping done', "{$actor->name} finished {$list->name}", "/m/shopping/lists/{$list->id}");
        }
        if (! $wasBought) {
            app(Hooks::class)->fire('shopping.item.bought', $this);
        }
    }

    public function list(): BelongsTo
    {
        return $this->belongsTo(ShoppingList::class, 'shopping_list_id');
    }

    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }
}
