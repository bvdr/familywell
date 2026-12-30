<?php

namespace Modules\Shopping;

use App\Models\Family;
use App\Support\Media\StoredImage;
use App\Support\Tenancy\BelongsToFamily;
use App\Support\Tenancy\CurrentFamily;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

// A shop the family buys from. Owns the aisle layout and powers the "Shops" view (everything you need
// at that shop across every list you can see). Items/lists reference a shop by its `name`; renaming a
// shop cascades that name across items/lists/aisles so the links stay intact.
class ShoppingShop extends Model
{
    use BelongsToFamily;

    protected $table = 'shopping_shops';

    protected $fillable = ['name', 'icon', 'color', 'position', 'template', 'aliases', 'logo_path'];

    protected $casts = ['aliases' => 'array'];

    // Every way a shop gets or changes its name (web, MCP, a list's store) saves through here: match it to a known
    // brand for its logo (ShopBrands), preferring brands sold in the family's country.
    protected static function booted(): void
    {
        static::saving(function (ShoppingShop $shop) {
            if ($shop->isDirty('name')) {
                $tz = Family::whereKey($shop->family_id ?? CurrentFamily::id())->value('timezone');
                $shop->brand = ShopBrands::match($shop->name, ShopBrands::countryOf($tz));
            }
        });
        // A new shop's aisles are guessed from its name (S-shops "Never asked"): a DIY store or a pharmacy starts with
        // its own set however it was added. Grocery is what a shop without rows uses anyway, so nothing is written.
        static::created(function (ShoppingShop $shop) {
            $guess = StoreTemplates::guess($shop->name, $shop->brand);
            if ($guess !== 'grocery') {
                $shop->useTemplate($guess);
            }
        });
    }

    /** The logo to show: the family's own upload, else the matched brand's, else null for a letter tile. */
    public function logoUrl(): ?string
    {
        return $this->logo_path
            ? StoredImage::url('shopping.shops.logo', $this->id, $this->logo_path)
            : ShopBrands::logo($this->brand);
    }

    public function aisles(): HasMany
    {
        return $this->hasMany(ShoppingAisle::class, 'shop_id')->orderBy('position')->orderBy('id');
    }

    /** Start this shop's aisles over from a template. */
    public function useTemplate(string $key): void
    {
        DB::transaction(function () use ($key) {
            ShoppingAisle::where('store', $this->name)->delete();
            foreach (StoreTemplates::TEMPLATES[$key] as $i => [$slug, $name, $icon]) {
                ShoppingAisle::create(['store' => $this->name, 'slug' => $slug, 'name' => $name, 'icon' => $icon, 'position' => $i])
                    ->forceFill(['shop_id' => $this->id])->save(); // not fillable
            }
            $this->update(['template' => $key]);
        });
    }

    /** The family's shop a typed name means: its name, or the old name of one merged into it. Case doesn't matter. */
    public static function named(string $name): ?self
    {
        $key = mb_strtolower(trim($name));

        // In PHP, not SQL: a family has tens of shops, and sqlite / Postgres disagree on lower() beyond ASCII.
        return static::all()->sortBy(fn (self $s) => $s->name !== trim($name))->first(fn (self $s) => mb_strtolower($s->name) === $key
            || in_array($key, array_map(mb_strtolower(...), $s->aliases ?? []), true));
    }

    // The shop for a store name typed on an item or list, created when it's new, so the Shops list stays complete.
    // Null for an empty name. Family scoping via BelongsToFamily.
    public static function ensure(?string $name): ?self
    {
        $name = trim((string) $name);
        if ($name === '') {
            return null;
        }

        // createOrFirst: two people adding the first thing for the same new shop at once still make one shop.
        return static::named($name) ?? static::createOrFirst(['name' => $name]);
    }

    /**
     * Point everything that names $this at $to (null: at no shop): items, their other shops, lists, the default shop.
     * Shared by rename, merge and delete, so none of them can miss a place a shop's name is stored. Returns what it
     * touched, which is what undoing a merge needs.
     *
     * @return array{items: list<int>, alts: array<int, list<string>>, lists: list<int>, default: bool}
     */
    public function repoint(?string $to): array
    {
        $from = $this->name;
        // Trash included: something restored later must not bring the old shop back.
        $items = ShoppingItem::withTrashed()->where('store', $from)->pluck('id')->all();
        ShoppingItem::withTrashed()->whereIn('id', $items)->toBase()->update(['store' => $to]);
        $lists = ShoppingList::withTrashed()->where('store', $from)->pluck('id')->all();
        ShoppingList::withTrashed()->whereIn('id', $lists)->toBase()->update(['store' => $to]);
        $alts = [];
        foreach (ShoppingItem::withTrashed()->whereNotNull('alt_stores')->get(['id', 'store', 'alt_stores']) as $item) {
            if (in_array($from, $item->alt_stores ?? [], true)) {
                $alts[$item->id] = $item->alt_stores;
                $next = array_map(fn ($s) => $s === $from ? $to : $s, $item->alt_stores);
                $next = array_values(array_unique(array_filter($next, fn ($s) => $s !== null && $s !== $item->store)));
                ShoppingItem::withTrashed()->whereKey($item->id)->toBase()->update(['alt_stores' => $next ? json_encode($next) : null]);
            }
        }
        $setting = ShoppingSetting::current();
        $default = $setting->default_shop !== null && mb_strtolower($setting->default_shop) === mb_strtolower($from);
        if ($default) {
            $setting->update(['default_shop' => $to]);
        }

        return ['items' => $items, 'alts' => $alts, 'lists' => $lists, 'default' => $default];
    }

    /** Delete the shop, keeping its items: they go back to Any shop (S3b). */
    public function remove(): void
    {
        DB::transaction(function () {
            $this->repoint(null);
            ShoppingAisle::where('store', $this->name)->delete();
            $this->delete();
        });
        StoredImage::delete($this->logo_path);
    }

    /**
     * Merge this shop into $into (S3c): everything here moves there, and this shop's names become $into's aliases, so
     * typing the old one still finds it. Returns the snapshot unmerge() needs.
     *
     * @return array<string, mixed>
     */
    public function mergeInto(self $into): array
    {
        return DB::transaction(function () use ($into) {
            $aisles = ShoppingAisle::where('store', $this->name)->toBase()->get()->map(fn ($a) => (array) $a)->all();
            $snapshot = ['shop' => $this->getAttributes(), 'into' => $into->id, 'aisles' => $aisles, 'aliases' => $into->aliases]
                + $this->repoint($into->name);
            // $into keeps its own aisles; an item whose aisle it doesn't have shows under Other there.
            ShoppingAisle::where('store', $this->name)->delete();
            $this->delete();
            $into->update(['aliases' => array_values(array_unique([...($into->aliases ?? []), $this->name, ...($this->aliases ?? [])]))]);

            return $snapshot;
        });
    }

    /** Undo a merge from its snapshot. Only what still points at the shop it went into moves back. */
    public static function unmerge(array $s): ?self
    {
        $into = static::find($s['into']);
        if (! $into || static::whereKey($s['shop']['id'])->exists()) {
            return null; // the kept shop is gone, or this was undone already
        }

        return DB::transaction(function () use ($s, $into) {
            $into->update(['aliases' => $s['aliases']]);
            DB::table('shopping_shops')->insert($s['shop']);
            DB::table('shopping_aisles')->insert($s['aisles']);
            $name = $s['shop']['name'];
            ShoppingItem::withTrashed()->whereIn('id', $s['items'])->where('store', $into->name)->toBase()->update(['store' => $name]);
            ShoppingList::withTrashed()->whereIn('id', $s['lists'])->where('store', $into->name)->toBase()->update(['store' => $name]);
            foreach ($s['alts'] as $id => $alts) {
                ShoppingItem::withTrashed()->whereKey($id)->toBase()->update(['alt_stores' => json_encode($alts)]);
            }
            if ($s['default']) {
                ShoppingSetting::current()->update(['default_shop' => $name]);
            }

            return static::find($s['shop']['id']);
        });
    }
}
