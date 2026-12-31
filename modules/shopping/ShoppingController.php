<?php

namespace Modules\Shopping;

use App\Events\ShoppingChanged;
use App\Http\Controllers\Controller;
use App\Models\EntityVisit;
use App\Models\Family;
use App\Models\User;
use App\Support\Media\StoredImage;
use App\Support\Realtime;
use App\Support\Sharing\ShareAccess;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Translations;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Modules\Notifications\Notify;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ShoppingController extends Controller
{
    public function __construct(private ShareAccess $access) {}

    // Shopping settings (design S3): your shops, what new lists start with, the helpers, bought items, archive. The
    // voice language is per device (localStorage), so it isn't in the payload.
    public function settings(Request $request): Response
    {
        $settings = ShoppingSetting::current();

        return Inertia::render('shopping/settings', [
            'settings' => ['hide_bought' => $settings->hidesBought()] + $settings->only(['default_shop', 'sort', 'ai_sort', 'warn_duplicates', 'keep_awake', 'auto_clean', 'clean_after_days']),
            'shops' => ShoppingShop::orderBy('position')->orderBy('name')->pluck('name'),
            'archived' => ShoppingList::visibleTo($request->user()->id)->whereNotNull('archived_at')->count(),
            'aiEnabled' => AisleGuesser::configured(),
            'pinned' => count($settings->pinnedFields()),
        ]);
    }

    // Pinned fields (design S3d): which fields New item shows up front. Saved through updateSettings.
    public function pinnedFields(): Response
    {
        return Inertia::render('shopping/pinned-fields', ['pinned' => ShoppingSetting::current()->pinnedFields()]);
    }

    public function updateSettings(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'default_shop' => ['sometimes', 'nullable', 'string', 'max:120'],
            'sort' => ['sometimes', 'in:aisle,az,added'],
            'hide_bought' => ['sometimes', 'boolean'],
            'ai_sort' => ['sometimes', 'boolean'],
            'warn_duplicates' => ['sometimes', 'boolean'],
            'keep_awake' => ['sometimes', 'boolean'],
            'auto_clean' => ['sometimes', 'boolean'],
            'clean_after_days' => ['sometimes', 'integer', 'in:1,3,7,14,30'],
            'pinned_fields' => ['sometimes', 'array'],
            'pinned_fields.*' => ['string', 'distinct', Rule::in(ShoppingSetting::ITEM_FIELDS)],
        ]);
        if (array_key_exists('hide_bought', $data)) {
            $data['bought'] = $data['hide_bought'] ? 'sink' : 'stay'; // see ShoppingSetting::hidesBought
            unset($data['hide_bought']);
        }
        ShoppingSetting::current()->update($data);
        // Hide bought and Sort change what every open list shows.
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    // Your shops (design S3b): every shop with what's left to buy there; drag sets their order. `merged` is set right
    // after a merge (S3c), for the "Merged into Kaufland · Undo" toast.
    public function yourShops(Request $request): Response
    {
        $toBuy = $this->shopCounts($this->visibleItems($request->user()->id));

        return Inertia::render('shopping/your-shops', [
            'shops' => $this->shops()->map(fn (ShoppingShop $s) => $this->presentShop($s) + ['toBuy' => $toBuy[$s->name]['toBuy'] ?? 0])->values(),
            'templates' => $this->templates(), // for Add a shop's Aisles row
            'merged' => session('shopping.merged'),
        ]);
    }

    public function reorderShops(Request $request): JsonResponse
    {
        $ids = $request->validate(['ids' => ['required', 'array'], 'ids.*' => ['integer']])['ids'];
        // BelongsToFamily scopes the query: ids from another family simply don't match.
        foreach (ShoppingShop::whereIn('id', $ids)->get() as $shop) {
            $shop->update(['position' => array_search($shop->id, $ids, true)]);
        }

        return response()->json(['ok' => true]);
    }

    // ---------------------------------------------------------------------------------------------
    // Shops: a store name promoted to an entity (icon, rename, aisle owner). A shop page aggregates
    // everything you need at that shop across every list you can reach, grouped by the shop's aisles.
    // ---------------------------------------------------------------------------------------------

    /** @return Collection<int, ShoppingList> the lists $userId can see, archived ones out */
    private function accessibleLists(int $userId): Collection
    {
        return ShoppingList::visibleTo($userId)->whereNull('archived_at')->with(['shareSetting', 'shares'])
            ->orderBy('position')->latest()->get();
    }

    /** Every item $userId can see that isn't on an archived list, newest first, with its list. */
    private function visibleItems(int $userId): Collection
    {
        return ShoppingItem::visibleTo($userId)->active()->with('list:id,name,store')->latest('id')->get();
    }

    /** @return Collection<int, ShoppingShop> in the family's order (drag in Your shops, S3b), then A-Z */
    private function shops(): Collection
    {
        return once(fn () => ShoppingShop::orderBy('position')->orderBy('name')->get());
    }

    private function presentShop(ShoppingShop $s): array
    {
        return ['id' => $s->id, 'name' => $s->name, 'icon' => $s->icon, 'logo' => $s->logoUrl(), 'aliases' => $s->aliases ?? []];
    }

    // The shop names an item belongs to: its primary shop (own store, else the list's) plus every
    // "also available at" shop. Deduped, blanks dropped.
    private function itemShops(ShoppingItem $item): array
    {
        return array_values(array_unique(array_filter([$item->store ?: $item->list?->store, ...($item->alt_stores ?? [])])));
    }

    /** @return array<string, array{total: int, toBuy: int}> per shop name, for "1 of 6 bought" / "5 to buy" */
    private function shopCounts(Collection $items): array
    {
        $out = [];
        foreach ($items as $i) {
            foreach ($this->itemShops($i) as $name) {
                $out[$name] ??= ['total' => 0, 'toBuy' => 0];
                $out[$name]['total']++;
                $out[$name]['toBuy'] += $i->bought ? 0 : 1;
            }
        }

        return $out;
    }

    /**
     * What the item sheet needs wherever it opens (Shopping, a list, a shop): the lists an item can go on, the shops,
     * every shop's aisles, and what a new list or shop starts with.
     */
    private function catalog(User $user): array
    {
        $settings = ShoppingSetting::current();

        return [
            'lists' => ShoppingList::editableBy($user->id)->whereNull('archived_at')->with(['shareSetting', 'shares'])
                ->orderBy('position')->latest()->get()->map(fn (ShoppingList $l) => [
                    'id' => $l->id, 'name' => $l->name, 'icon' => $l->icon, 'store' => $l->store,
                    // Who an item there can be for: null = the whole family, else the people the list is shared with.
                    'people' => $l->visibility() === 'family' ? null : $l->shares->pluck('user_id')->values(),
                ])->values(),
            'shops' => $this->shops()->map(fn (ShoppingShop $s) => $this->presentShop($s))->values(),
            'aisles' => (object) $this->aislesByShop(),
            'defaultAisles' => $this->resolveAisles(null),
            'templates' => $this->templates(),
            'defaults' => ['shop' => $settings->default_shop, 'sort' => $settings->sort, 'cleanAfterDays' => $settings->auto_clean ? $settings->clean_after_days : 0],
            'hideBought' => $settings->hidesBought(),
            'keepAwake' => $settings->keep_awake,
            'pinned' => $settings->pinnedFields(),
            'members' => Family::findOrFail(CurrentFamily::id())->members->map(fn ($m) => ['id' => $m->id, 'name' => $m->name])->values(),
        ];
    }

    /** Every shop's own aisles in walking order, in one query. A shop missing here uses the default Grocery set. */
    private function aislesByShop(): array
    {
        return ShoppingAisle::orderBy('position')->orderBy('id')->get()->groupBy('store')
            ->map(fn (Collection $rows) => $rows->map(fn (ShoppingAisle $a) => [
                'slug' => $a->slug, 'name' => StoreTemplates::displayName($a->slug, $a->name), 'icon' => $a->icon,
            ])->values())->all();
    }

    /** The starting aisle sets, with their aisles' names for the preview line. */
    private function templates(): array
    {
        return array_map(fn ($o) => $o + ['names' => array_map(
            fn ($a) => StoreTemplates::displayName($a[0], $a[1]), StoreTemplates::TEMPLATES[$o['key']],
        )], StoreTemplates::options());
    }

    // Inside a shop (design S2c): everything to buy here, from every list and from none, in this shop's aisle order.
    public function shopShow(Request $request, ShoppingShop $shop): Response
    {
        $this->ownShop($shop);

        return Inertia::render('shopping/shop', [
            'shop' => $this->presentShop($shop),
            'items' => $this->visibleItems($request->user()->id)
                ->filter(fn (ShoppingItem $i) => in_array($shop->name, $this->itemShops($i), true))
                ->map(fn (ShoppingItem $i) => $this->presentItem($i))->values(),
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    /** One item, as every Shopping page takes it. */
    private function presentItem(ShoppingItem $i): array
    {
        return [
            'id' => $i->id,
            'name' => $i->name,
            'quantity' => $i->quantity,
            'department' => $i->department,
            'bought' => $i->bought,
            'note' => $i->note,
            'assignedTo' => $i->assigned_to,
            'dueDate' => optional($i->due_date)->toDateString(),
            'store' => $i->store,                 // primary shop (null => the list's, else any shop)
            'altStores' => $i->alt_stores ?? [],  // also-available-at shops
            'listId' => $i->shopping_list_id,
            'listName' => $i->list?->name,
            'listStore' => $i->list?->store,
        ];
    }

    // Create a shop: from the item sheet's New shop (S-shops, answers JSON so the sheet can go on with it) or from Your
    // shops. Its aisles start from the set its name suggests, never asked (ShoppingShop::created); the sheet's Aisles
    // row can send another. A name the family already has (or merged away) returns that shop untouched.
    public function storeShop(Request $request): RedirectResponse|JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'icon' => ['nullable', 'string', 'max:40'],
            'template' => ['nullable', 'in:'.implode(',', array_keys(StoreTemplates::TEMPLATES))],
            'is_default' => ['nullable', 'boolean'],
        ]);
        $shop = ShoppingShop::ensure($data['name']);
        abort_unless($shop, 422); // only spaces
        if ($shop->wasRecentlyCreated) {
            // New shops go to the end of Your shops.
            $shop->update(['icon' => $data['icon'] ?? 'store', 'position' => (int) ShoppingShop::max('position') + 1]);
            if (isset($data['template']) && $data['template'] !== $shop->template) {
                $shop->useTemplate($data['template']);
            }
        }
        if ($request->boolean('is_default')) {
            ShoppingSetting::current()->update(['default_shop' => $shop->name]);
        }
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return $request->wantsJson() ? response()->json(['shop' => $this->presentShop($shop)]) : back();
    }

    /** The aisle set a shop name suggests, for the New shop sheet's Aisles row ("Grocery"). */
    public function guessTemplate(Request $request): JsonResponse
    {
        $name = (string) ($request->validate(['name' => ['required', 'string', 'max:120']])['name']);

        return response()->json(['template' => StoreTemplates::guess($name, ShopBrands::match($name))]);
    }

    public function updateShop(Request $request, ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'icon' => ['sometimes', 'string', 'max:40'],
        ]);
        $name = trim($data['name'] ?? '');
        if ($name !== '' && $name !== $shop->name) {
            // Another shop has that name already: renaming to it is a merge.
            $existing = ShoppingShop::named($name);
            if ($existing && $existing->id !== $shop->id) {
                return $this->merge($shop, $existing);
            }
            DB::transaction(function () use ($shop, $name) {
                $shop->repoint($name);
                ShoppingAisle::where('store', $shop->name)->update(['store' => $name]);
                $shop->update(['name' => $name]);
            });
        }
        if (isset($data['icon'])) {
            $shop->update(['icon' => $data['icon']]);
        }
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    // Merge a duplicate into the shop to keep (S3c). Lands on Your shops, where the toast offers Undo.
    public function mergeShop(Request $request, ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        $into = ShoppingShop::find($request->validate(['into' => ['required', 'integer']])['into']);
        abort_unless($into && $into->id !== $shop->id, 404);

        return $this->merge($shop, $into);
    }

    private function merge(ShoppingShop $shop, ShoppingShop $into): RedirectResponse
    {
        // What the merge changed, kept 10 minutes so Undo can put it back: the toast is up for seconds, the rest is
        // slack for a slow connection. Keyed by family, so a token is no use to another one.
        $token = Str::random(32);
        Cache::put($this->mergeKey($token), $shop->mergeInto($into), now()->addMinutes(10));
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return to_route('shopping.settings.shops')->with('shopping.merged', ['name' => $into->name, 'token' => $token]);
    }

    public function unmergeShop(Request $request): RedirectResponse
    {
        $snapshot = Cache::pull($this->mergeKey($request->validate(['token' => ['required', 'string', 'max:64']])['token']));
        abort_unless(is_array($snapshot) && ShoppingShop::unmerge($snapshot), 410);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return to_route('shopping.settings.shops');
    }

    private function mergeKey(string $token): string
    {
        return 'shopping-merge:'.CurrentFamily::id().':'.$token;
    }

    // "Delete shop: its items go back to Any shop" (S3c).
    public function destroyShop(ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        $shop->remove();
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return to_route('shopping.settings.shops');
    }

    // A shop's own logo (S3c "Logo · Change / Add"), over the one its name matched.
    public function storeShopLogo(Request $request, ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        // mimes, not `image`: that also allows SVG, which can carry script.
        $request->validate(['logo' => ['required', 'file', 'mimes:png,jpg,jpeg,webp', 'max:4096']]);
        $old = $shop->logo_path;
        $shop->update(['logo_path' => StoredImage::store($request->file('logo'), null, 'shop-logos/'.CurrentFamily::id())]);
        StoredImage::delete($old);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    public function destroyShopLogo(ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        StoredImage::delete($shop->logo_path);
        $shop->update(['logo_path' => null]);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    public function shopLogo(ShoppingShop $shop): StreamedResponse
    {
        $this->ownShop($shop);
        abort_unless($shop->logo_path, 404);

        return StoredImage::response($shop->logo_path, null);
    }

    // Add an item from a shop page: this shop as its store, on the chosen list or on none. The app posts to
    // shopping.items.add now; this URL stays for adds an older open tab queued offline (lib/shopping-outbox).
    public function storeShopItem(Request $request, ShoppingShop $shop): RedirectResponse
    {
        $this->ownShop($shop);
        $request->merge(['store' => $shop->name]);

        return $this->storeItem($request);
    }

    /**
     * The list an add goes to: the one in the URL, else `list_id`, else none ("the item goes straight into Shopping").
     * A list this person can't add to is a 403, never a silent fallback.
     */
    private function targetList(Request $request, ?ShoppingList $list): ?ShoppingList
    {
        $id = $request->validate(['list_id' => ['nullable', 'integer']])['list_id'] ?? null;
        if (! $list && $id === null) {
            return null;
        }
        $list ??= ShoppingList::find($id);
        abort_unless($list && $this->access->canEdit($request->user(), $list), 403);

        return $list;
    }

    // Soft duplicate warning: an active (unbought) item with the same normalized name is already on the
    // list, so answer with a validation message on `add_anyway` instead of creating. It is NOT a block —
    // the client shows "X is already on this list" with Add anyway (re-posts with add_anyway=1), bump the
    // existing quantity, or cancel. Someone really can want milk on the list twice, so nothing is refused.
    // The PWA queues adds made with no connection and replays them later (resources/js/lib/shopping-outbox.ts).
    // A request can reach us and lose only its response, so the same add may arrive twice: each add carries a
    // client_key, and a key seen in the last day is a replay that must not create a second row. Checked after
    // the duplicate warning so a warned (422) attempt doesn't use up its key. Cache::add is atomic, so two
    // copies racing each other still create one item.
    private function isReplay(Request $request): bool
    {
        $key = $request->input('client_key');

        return is_string($key) && $key !== '' && ! Cache::add("shopping-add:{$request->user()->id}:{$key}", true, now()->addDay());
    }

    private function warnIfDuplicate(Request $request, ?ShoppingList $list, string $name): void
    {
        // "Warn about duplicates" off in Shopping settings: just add it.
        if ($request->boolean('add_anyway') || ! ShoppingSetting::current()->warn_duplicates) {
            return;
        }
        if ($dup = ShoppingItem::activeDuplicate($list, $name)) {
            throw ValidationException::withMessages([
                'add_anyway' => strtr(Translations::get($list ? 'shopping.already_on_list' : 'shopping.already_in_items'), [':name' => $dup->name]),
            ]);
        }
    }

    // A shop (design S3c): its name, logo and aisles in walking order with what's left to buy in each; replace the
    // aisles from a template, merge into another shop, delete. From Your shops, or the pencil inside a shop.
    public function shopAisles(Request $request, ShoppingShop $shop): Response
    {
        $this->ownShop($shop);
        $this->materializeAisles($shop->name);
        ShoppingAisle::where('store', $shop->name)->whereNull('shop_id')->update(['shop_id' => $shop->id]);
        $aisles = $this->aisleListJson($shop->name);
        $slugs = array_column($aisles, 'slug');
        // An item whose aisle this shop doesn't have shows under Other here, so it counts there too.
        $counts = $this->visibleItems($request->user()->id)
            ->filter(fn (ShoppingItem $i) => ! $i->bought && in_array($shop->name, $this->itemShops($i), true))
            ->countBy(fn (ShoppingItem $i) => in_array($i->department, $slugs, true) ? $i->department : 'other');

        return Inertia::render('shopping/shop-aisles', [
            'shop' => $this->presentShop($shop) + ['template' => $shop->template ?? 'grocery', 'ownLogo' => $shop->logo_path !== null],
            'aisles' => array_map(fn ($a) => $a + ['toBuy' => (int) ($counts[$a['slug']] ?? 0)], $aisles),
            'templates' => $this->templates(),
            'suggested' => StoreTemplates::guess($shop->name, $shop->brand),
            // For Merge into…: every other shop.
            'others' => $this->shops()->where('id', '!=', $shop->id)->map(fn (ShoppingShop $s) => $this->presentShop($s))->values(),
        ]);
    }

    public function ensureShopAisles(ShoppingShop $shop): JsonResponse
    {
        $this->ownShop($shop);
        $this->materializeAisles($shop->name);
        ShoppingAisle::where('store', $shop->name)->whereNull('shop_id')->update(['shop_id' => $shop->id]);

        return response()->json(['store' => $shop->name, 'aisles' => $this->aisleListJson($shop->name), 'templates' => StoreTemplates::options()]);
    }

    public function storeShopAisle(Request $request, ShoppingShop $shop): JsonResponse
    {
        $this->ownShop($shop);
        $data = $request->validate(['name' => ['required', 'string', 'max:60'], 'icon' => ['required', 'string', 'max:40']]);
        $this->materializeAisles($shop->name);
        ShoppingAisle::create([
            'shop_id' => $shop->id,
            'store' => $shop->name,
            'slug' => $this->uniqueSlug($shop->name, $data['name']),
            'name' => $data['name'],
            'icon' => $data['icon'],
            'position' => (int) $this->aisleRows($shop->name)->max('position') + 1,
        ]);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($shop->name)]);
    }

    public function reorderShopAisles(Request $request, ShoppingShop $shop): JsonResponse
    {
        $this->ownShop($shop);
        $data = $request->validate(['slugs' => ['required', 'array'], 'slugs.*' => ['string']]);
        foreach (array_values($data['slugs']) as $i => $slug) {
            ShoppingAisle::where('store', $shop->name)->where('slug', $slug)->update(['position' => $i]);
        }
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($shop->name)]);
    }

    public function applyShopTemplate(Request $request, ShoppingShop $shop): JsonResponse
    {
        $this->ownShop($shop);
        $data = $request->validate(['template' => ['required', 'in:'.implode(',', array_keys(StoreTemplates::TEMPLATES))]]);
        // Items keep their aisle: one the new set has too stays put, the rest show under Other (S3c).
        $shop->useTemplate($data['template']);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($shop->name)]);
    }

    // Shopping is one page: Items | Lists | Shops, switched client-side, each tab there only once it has something in it
    // (design S0 -> S1). The three routes differ only in which tab opens first; the bare one opens the last used.
    public function index(Request $request): Response
    {
        return $this->indexPage($request, null);
    }

    public function listsIndex(Request $request): Response
    {
        return $this->indexPage($request, 'lists');
    }

    public function shopsIndex(Request $request): Response
    {
        return $this->indexPage($request, 'shops');
    }

    private function indexPage(Request $request, ?string $view): Response
    {
        $userId = $request->user()->id;
        $items = $this->visibleItems($userId);
        $perList = $items->countBy('shopping_list_id');
        $bought = $items->where('bought', true)->countBy('shopping_list_id');
        $perShop = $this->shopCounts($items);

        return Inertia::render('shopping/lists', [
            'initialView' => $view,
            'items' => $items->map(fn (ShoppingItem $i) => $this->presentItem($i))->values(),
            'lists' => $this->accessibleLists($userId)->map(fn (ShoppingList $l) => [
                'id' => $l->id,
                'name' => $l->name,
                'icon' => $l->icon,
                'itemCount' => $perList[$l->id] ?? 0,
                'boughtCount' => $bought[$l->id] ?? 0,
                'visibility' => $l->visibility(),
            ])->values(),
            'archivedCount' => ShoppingList::visibleTo($userId)->whereNotNull('archived_at')->count(),
            'shops' => $this->shops()->map(fn (ShoppingShop $s) => $this->presentShop($s) + ($perShop[$s->name] ?? ['total' => 0, 'toBuy' => 0]))->values(),
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    // Archived lists (design S3a), from the link under Lists or Shopping settings, latest first.
    public function archivedLists(Request $request): Response
    {
        return Inertia::render('shopping/archived', [
            'lists' => ShoppingList::visibleTo($request->user()->id)->whereNotNull('archived_at')->withCount('items')
                ->latest('archived_at')->get()->map(fn (ShoppingList $l) => [
                    'id' => $l->id, 'name' => $l->name, 'icon' => $l->icon,
                    'itemCount' => $l->items_count, 'archivedAt' => $l->archived_at->toDateString(),
                ])->values(),
        ]);
    }

    // Build the ShareState the core ShareSheet expects (visibility, per-member roles, public link).
    private function shareState(ShoppingList $list, Family $family): array
    {
        $visibility = $list->visibility();
        $sharesByUser = $list->shares->keyBy('user_id');
        $link = $list->shareLinks()->first();

        return [
            'type' => 'shopping_list',
            'id' => $list->id,
            'visibility' => $visibility,
            'canManage' => $this->access->canManage(request()->user(), $list),
            'members' => $family->members->map(function ($m) use ($sharesByUser, $visibility) {
                $explicit = $sharesByUser->get($m->id)?->role;

                return [
                    'id' => $m->id,
                    'name' => $m->name,
                    'role' => $explicit ?? ($visibility === 'family' ? 'editor' : null),
                    'isOwner' => $explicit === 'owner',
                ];
            })->values(),
            'link' => $link ? ['id' => $link->id, 'token' => $link->token, 'url' => route('share.public', $link->token)] : null,
        ];
    }

    // Copy a list and its items (reset to unbought) into a fresh list the current user owns.
    public function duplicateList(Request $request, ShoppingList $list): RedirectResponse
    {
        abort_unless($this->access->canView($request->user(), $list), 403);

        $copy = ShoppingList::create([
            'name' => $list->name.' (copy)',
            'store' => $list->store,
            'color' => $list->color,
            'icon' => $list->icon,
            'sort' => $list->sort,
            'clean_after_days' => $list->clean_after_days,
            'created_by' => $request->user()->id,
        ]);
        $copy->shares()->create(['user_id' => $request->user()->id, 'role' => 'owner']);

        foreach ($list->items()->orderBy('position')->get() as $item) {
            $copy->items()->create([
                'name' => $item->name,
                'quantity' => $item->quantity,
                'department' => $item->department,
                'note' => $item->note,
                'assigned_to' => $item->assigned_to,
                'position' => $item->position,
                'created_by' => $request->user()->id,
            ]);
        }

        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return to_route('shopping.show', $copy);
    }

    // A new list. From the item sheet's New list (design VX7qm) it answers JSON, so the sheet goes on with it picked.
    public function storeList(Request $request): RedirectResponse|JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'store' => ['nullable', 'string', 'max:120'],
            'color' => ['nullable', 'string', 'max:20'],
            'icon' => ['nullable', 'string', 'max:20'],
            'visibility' => ['nullable', 'in:family,invited,private'],
            'sort' => ['nullable', 'in:aisle,az,added'],
            'clean_after_days' => ['nullable', 'integer', 'in:0,1,3,7,14,30'],
        ]);

        // Creator owns the share; store promoted to a shop; `family` visibility unless narrowed. See createFor().
        $list = ShoppingList::createFor($request->user(), $data, $data['visibility'] ?? null);
        $list->update(array_intersect_key($data, array_flip(['sort', 'clean_after_days'])));

        Notify::toAccessOf($list, 'shopping', $request->user()->id, 'New shopping list', "{$request->user()->name} started: {$list->name}", route('shopping.show', $list, false));
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return $request->wantsJson()
            ? response()->json(['list' => ['id' => $list->id, 'name' => $list->name, 'icon' => $list->icon, 'store' => $list->store, 'people' => null]])
            : to_route('shopping.show', $list);
    }

    public function show(Request $request, ShoppingList $list): Response
    {
        // Self-heal lists created before an owner share existed. Idempotent.
        if (! $list->shares()->where('role', 'owner')->exists()) {
            $list->shares()->firstOrCreate(['user_id' => $list->created_by], ['role' => 'owner']);
        }

        abort_unless($this->access->canView($request->user(), $list), 403);

        // Mark this list as "just opened" for the dashboard's Pick-up-where-you-left-off.
        EntityVisit::record('shopping_list', $list->id);

        $family = Family::findOrFail(CurrentFamily::id());
        // Only members who can reach the list are assignable ("For"): everyone for `family` visibility, otherwise just
        // those with a share. No point assigning an item to someone who can't see the list.
        $shared = $list->shares->pluck('user_id');
        $members = $family->members
            ->filter(fn ($m) => $list->visibility() === 'family' || $shared->contains($m->id))
            ->map(fn ($m) => ['id' => $m->id, 'name' => $m->name])->values();

        return Inertia::render('shopping/list', [
            'list' => [
                'id' => $list->id,
                'name' => $list->name,
                'store' => $list->store, // the list's default store, pre-selected for new items
                'icon' => $list->icon,
                'archived' => $list->archived_at !== null,
                'visibility' => $list->visibility(),
                // The list's own choices in Edit list (S2b); null = follow the family's (catalog.defaults).
                'sort' => $list->sort,
                'cleanAfterDays' => $list->clean_after_days,
            ],
            'canDelete' => $list->created_by === $request->user()->id, // same rule as destroyList
            // Reuse the core sharing UI (ShareSheet); shopping lists are registered as `shopping_list`.
            'share' => $this->shareState($list, $family),
            'items' => $list->items()->orderBy('position')->orderBy('id')->get()
                ->each->setRelation('list', $list)
                ->map(fn (ShoppingItem $i) => $this->presentItem($i))->values(),
            'members' => $members,
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    public function updateList(Request $request, ShoppingList $list): RedirectResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            'store' => ['sometimes', 'nullable', 'string', 'max:120'],
            'color' => ['sometimes', 'string', 'max:20'],
            'icon' => ['sometimes', 'string', 'max:20'],
            'archived' => ['sometimes', 'boolean'],
            'visibility' => ['sometimes', 'in:family,invited,private'],
            // Edit list (S2b): null puts the list back on the family default.
            'sort' => ['sometimes', 'nullable', 'in:aisle,az,added'],
            'clean_after_days' => ['sometimes', 'nullable', 'integer', 'in:0,1,3,7,14,30'],
        ]);

        // #412: who can see it is the owner's call (same rule as ShareController::visibility); an editor edits content only.
        abort_if(array_key_exists('visibility', $data) && ! $this->access->canManage($request->user(), $list), 403);

        if (array_key_exists('archived', $data)) {
            $list->archived_at = $data['archived'] ? now() : null;
        }
        $list->fill(array_intersect_key($data, array_flip(['name', 'store', 'color', 'icon', 'sort', 'clean_after_days'])))->save();

        if (array_key_exists('visibility', $data)) {
            $list->setVisibility($data['visibility']);
        }

        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    /**
     * "Clear N bought items now" (S2c): what auto-clean would do later, right away. Into Recently deleted like
     * auto-clean, through the model one by one so SoftDeletes + CascadesTrash keep restore working.
     */
    public function clearBought(Request $request, ShoppingList $list): RedirectResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);

        $list->items()->where('bought', true)->get()->each->delete();
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    public function destroyList(Request $request, ShoppingList $list): RedirectResponse
    {
        abort_unless($list->created_by === $request->user()->id, 403);
        // Notify BEFORE delete — recipients are derived from the list's shares/visibility.
        Notify::toAccessOf($list, 'shopping', $request->user()->id, 'Shopping', "{$request->user()->name} deleted list: {$list->name}", route('shopping.index', [], false));
        $list->delete();
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return to_route('shopping.index');
    }

    // Add one item: to a list, or straight into Shopping (no list). Every page's item sheet posts here.
    public function storeItem(Request $request, ?ShoppingList $list = null): RedirectResponse
    {
        $list = $this->targetList($request, $list);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'quantity' => ['nullable', 'string', 'max:60'],
            // Aisles are per-shop and dynamic now, so accept any slug; the client only offers the
            // shop's aisles, and the list groups unknown slugs under a catch-all "Other".
            'department' => ['nullable', 'string', 'max:60'],
            'note' => ['nullable', 'string', 'max:255'],
            'assigned_to' => ['nullable', 'integer'],
            'due_date' => ['nullable', 'date'],
            'store' => ['nullable', 'string', 'max:120'],           // primary shop; null => inherit list store
            'alt_stores' => ['nullable', 'array'],                  // also-available-at shops
            'alt_stores.*' => ['string', 'max:120'],
            'client_key' => ['nullable', 'string', 'max:64'], // see isReplay()
        ]);
        $this->warnIfDuplicate($request, $list, $data['name']);
        if ($this->isReplay($request)) {
            return back();
        }

        // A shop typed for the first time becomes a real shop in ShoppingItem's saving hook.
        $item = ShoppingItem::create([
            'shopping_list_id' => $list?->id,
            'name' => $data['name'],
            'quantity' => $data['quantity'] ?? null,
            'department' => $data['department'] ?? 'other',
            'note' => $data['note'] ?? null,
            'assigned_to' => $data['assigned_to'] ?? null,
            'due_date' => $data['due_date'] ?? null,
            'store' => $data['store'] ?? null,
            'alt_stores' => $data['alt_stores'] ?? null,
            'created_by' => $request->user()->id,
        ]);

        $item->notifyPeople($request->user(), "{$request->user()->name} added: {$item->name}");
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    // Voice/AI: turn a spoken brain-dump into aisle-sorted items for the review screen. Returns plain
    // JSON (not an Inertia redirect) because the client shows the parsed items for editing, then bulk-
    // adds them. 404 when Gemini isn't configured, so the client falls back to a naive local split.
    // For a list, a shop (`store`), or plain items.
    public function parseVoice(Request $request, ?ShoppingList $list = null): JsonResponse
    {
        abort_unless(GroceryParser::configured(), 404);
        $list = $this->targetList($request, $list);
        $data = $request->validate(['transcript' => ['required', 'string', 'max:2000'], 'store' => ['nullable', 'string', 'max:120']]);

        try {
            // Sort into THIS shop's aisles (e.g. plumbing/electrical for a bricolage run), not the default.
            $items = (new GroceryParser($this->aisleSlugs($data['store'] ?? $list?->store)))->parse($data['transcript']);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['items' => ShoppingItem::flagOnList($list, ShoppingItem::dedupeNames($items))]);
    }

    // Paste a block of text (a list copied from WhatsApp / notes / another chat) and get candidate
    // items back for the review screen. Always answers: the naive line/comma split needs no AI; when
    // Gemini is configured the cleaned lines go through it for aisles + tidier quantities, falling back
    // to the naive result if the model call fails, so paste never depends on the AI being up.
    public function parsePaste(Request $request, ?ShoppingList $list = null): JsonResponse
    {
        $list = $this->targetList($request, $list);
        $data = $request->validate(['text' => ['required', 'string', 'max:5000'], 'store' => ['nullable', 'string', 'max:120']]);

        $items = GroceryParser::splitPasted($data['text']);
        if ($items !== [] && GroceryParser::configured()) {
            try {
                // Feed the de-noised lines (qty folded back in) so the model sorts aisles, not bullets.
                $lines = array_map(fn ($i) => trim(($i['quantity'] ? $i['quantity'].' ' : '').$i['name']), $items);
                $items = (new GroceryParser($this->aisleSlugs($data['store'] ?? $list?->store)))->parse(implode("\n", $lines)) ?: $items;
            } catch (\RuntimeException) {
                // keep the naive split
            }
        }

        // Same name twice in one paste ("milk" on two lines) reviews as one row; rows already on the list
        // are tagged (on_list) for the review screen but kept — a real repeat is legit, the user decides.
        return response()->json(['items' => ShoppingItem::flagOnList($list, ShoppingItem::dedupeNames($items))]);
    }

    // Bulk-insert reviewed voice/photo/pasted items in one go: onto a list, for a shop (`store`), or both.
    public function storeItems(Request $request, ?ShoppingList $list = null): RedirectResponse
    {
        $list = $this->targetList($request, $list);

        $data = $request->validate([
            'store' => ['nullable', 'string', 'max:120'],
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.name' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['nullable', 'string', 'max:60'],
            'items.*.department' => ['nullable', 'string', 'max:60'],
            'items.*.note' => ['nullable', 'string', 'max:255'],
        ]);

        ShoppingItem::addMany($request->user(), $list, $data['items'], $data['store'] ?? null);

        return back();
    }

    public function updateItem(Request $request, ShoppingItem $item): RedirectResponse
    {
        abort_unless($item->editableBy($request->user()), 403);

        $wasBought = $item->bought; // captured before the update so we can spot the not-bought -> bought edge

        // No body => a plain check/uncheck toggle (the common case, one tap in the list).
        if (! $request->hasAny(['name', 'quantity', 'department', 'note', 'assigned_to', 'due_date', 'bought', 'store', 'alt_stores', 'list_id'])) {
            $item->update(['bought' => ! $item->bought]);
        } else {
            $data = $request->validate([
                'name' => ['sometimes', 'string', 'max:255'],
                'quantity' => ['sometimes', 'nullable', 'string', 'max:60'],
                'department' => ['sometimes', 'string', 'max:60'],
                'note' => ['sometimes', 'nullable', 'string', 'max:255'],
                'assigned_to' => ['sometimes', 'nullable', 'integer'],
                'due_date' => ['sometimes', 'nullable', 'date'],
                'bought' => ['sometimes', 'boolean'],
                'store' => ['sometimes', 'nullable', 'string', 'max:120'],
                'alt_stores' => ['sometimes', 'nullable', 'array'],
                'alt_stores.*' => ['string', 'max:120'],
            ]);
            if ($request->has('list_id')) {
                // Moving it: onto a list this person can add to, or off every list (null).
                $data['shopping_list_id'] = $this->targetList($request, null)?->id;
                $item->unsetRelation('list');
            }
            $item->update($data);
        }

        // "Shopping done" ping + the `shopping.item.bought` hook (Inventory's replenishment loop listens),
        // shared with the MCP tools. Hook fires only on the false -> true edge. See ShoppingItem::settleBought.
        $item->settleBought($wasBought, $request->user());

        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    public function destroyItem(Request $request, ShoppingItem $item): RedirectResponse
    {
        abort_unless($item->editableBy($request->user()), 403);
        $item->delete();

        $item->notifyPeople($request->user(), "{$request->user()->name} removed: {$item->name}");
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return back();
    }

    // ---------------------------------------------------------------------------------------------
    // Aisles: per-shop, keyed by the list's free-text store name. Shared family config (behind the
    // `family` + `module:shopping` middleware), so any family member may edit; the BelongsToFamily
    // scope keeps other families out. The editor opens from a list, so endpoints take the list and
    // derive its store. A shop with no rows uses the default Grocery set until it is edited.
    // ---------------------------------------------------------------------------------------------

    /** @return Collection<int, ShoppingAisle> */
    // {shop} route binding runs before the `family` middleware sets the tenant (BelongsToFamily's scope isn't on
    // yet), so another family's shop would resolve: every {shop} endpoint checks it's the active family's.
    private function ownShop(ShoppingShop $shop): void
    {
        abort_unless((int) $shop->family_id === (int) CurrentFamily::id(), 404);
    }

    private function aisleRows(?string $store)
    {
        return ShoppingAisle::where('store', (string) $store)->orderBy('position')->orderBy('id')->get();
    }

    /** This shop's aisles as {slug,name,icon}, falling back to the default Grocery set. */
    private function resolveAisles(?string $store): array
    {
        // Built-in names are localised for display only (see StoreTemplates::displayName); AisleGuesser
        // calls ShoppingAisle::resolve directly and keeps the English names for its AI prompt.
        return array_map(
            fn (array $a) => [...$a, 'name' => StoreTemplates::displayName($a['slug'], $a['name'])],
            ShoppingAisle::resolve($store, (int) CurrentFamily::id()),
        );
    }

    private function aisleSlugs(?string $store): array
    {
        return array_column($this->resolveAisles($store), 'slug');
    }

    // Persist the default set for a shop that only has the virtual fallback, so its aisles become
    // editable rows. No-op once the shop has custom rows.
    private function materializeAisles(?string $store): void
    {
        if ($this->aisleRows($store)->isNotEmpty()) {
            return;
        }
        foreach (StoreTemplates::default() as $i => [$slug, $name, $icon]) {
            ShoppingAisle::create(['store' => (string) $store, 'slug' => $slug, 'name' => $name, 'icon' => $icon, 'position' => $i]);
        }
    }

    private function uniqueSlug(?string $store, string $name): string
    {
        $base = Str::slug($name) ?: 'aisle';
        $slug = $base;
        $taken = $this->aisleRows($store)->pluck('slug')->all();
        $n = 2;
        while (in_array($slug, $taken, true)) {
            $slug = $base.'-'.$n++;
        }

        return $slug;
    }

    private function aisleListJson(?string $store): array
    {
        return $this->aisleRows($store)
            ->map(fn (ShoppingAisle $a) => ['id' => $a->id, 'slug' => $a->slug, 'name' => StoreTemplates::displayName($a->slug, $a->name), 'icon' => $a->icon, 'position' => $a->position])
            ->values()->all();
    }

    // Which shop's aisles an editor request targets. A list spans several shops now, so the client
    // says which one; falls back to the list's default store.
    private function aisleStore(Request $request, ShoppingList $list): ?string
    {
        return $request->filled('store') ? (string) $request->input('store') : $list->store;
    }

    // Editor opens: materialize the fallback into editable rows, then return them + template options.
    public function ensureAisles(Request $request, ShoppingList $list): JsonResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);
        $store = $this->aisleStore($request, $list);
        $this->materializeAisles($store);

        return response()->json([
            'store' => $store,
            'aisles' => $this->aisleListJson($store),
            'templates' => StoreTemplates::options(),
        ]);
    }

    public function storeAisle(Request $request, ShoppingList $list): JsonResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);
        $data = $request->validate(['name' => ['required', 'string', 'max:60'], 'icon' => ['required', 'string', 'max:40']]);
        $store = $this->aisleStore($request, $list);
        $this->materializeAisles($store);

        ShoppingAisle::create([
            'store' => (string) $store,
            'slug' => $this->uniqueSlug($store, $data['name']),
            'name' => $data['name'],
            'icon' => $data['icon'],
            'position' => (int) $this->aisleRows($store)->max('position') + 1,
        ]);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($store)]);
    }

    public function updateAisle(Request $request, ShoppingAisle $aisle): JsonResponse
    {
        // Route-model binding runs before the `family` middleware sets the tenant, so it is not
        // family-scoped. Guard explicitly: the aisle must belong to the caller's active family.
        abort_unless((int) $aisle->family_id === (int) CurrentFamily::id(), 404);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:60'],
            'icon' => ['sometimes', 'string', 'max:40'],
        ]);
        // The editor shows built-in names translated; saving that field untouched (blur) must not
        // overwrite the stored English name with the translation, or it would stop following the locale.
        if (($data['name'] ?? null) === StoreTemplates::displayName($aisle->slug, $aisle->name)) {
            unset($data['name']);
        }
        $aisle->update($data);
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($aisle->store)]);
    }

    public function destroyAisle(Request $request, ShoppingAisle $aisle): JsonResponse
    {
        abort_unless((int) $aisle->family_id === (int) CurrentFamily::id(), 404);
        $store = $aisle->store;
        $aisle->delete();
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($store)]);
    }

    // Reorder a shop's aisles to the given slug order (drives the walk order in the list + focus mode).
    public function reorderAisles(Request $request, ShoppingList $list): JsonResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);
        $data = $request->validate(['slugs' => ['required', 'array'], 'slugs.*' => ['string']]);
        $store = $this->aisleStore($request, $list);

        foreach (array_values($data['slugs']) as $i => $slug) {
            ShoppingAisle::where('store', (string) $store)->where('slug', $slug)->update(['position' => $i]);
        }
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($store)]);
    }

    // Replace this shop's aisles with a starter template.
    public function applyTemplate(Request $request, ShoppingList $list): JsonResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);
        $data = $request->validate(['template' => ['required', 'in:'.implode(',', array_keys(StoreTemplates::TEMPLATES))]]);
        $store = $this->aisleStore($request, $list);

        ShoppingAisle::where('store', (string) $store)->delete();
        foreach (StoreTemplates::TEMPLATES[$data['template']] as $i => [$slug, $name, $icon]) {
            ShoppingAisle::create(['store' => (string) $store, 'slug' => $slug, 'name' => $name, 'icon' => $icon, 'position' => $i]);
        }
        Realtime::broadcast(new ShoppingChanged((int) CurrentFamily::id()));

        return response()->json(['aisles' => $this->aisleListJson($store)]);
    }
}
