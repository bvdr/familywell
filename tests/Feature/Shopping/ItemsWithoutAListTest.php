<?php

use App\Models\Family;
use App\Models\User;
use App\Support\Modules\ModuleRegistry;
use App\Support\Tenancy\CurrentFamily;
use Modules\Shopping\ShoppingAisle;
use Modules\Shopping\ShoppingItem;
use Modules\Shopping\ShoppingList;
use Modules\Shopping\ShoppingSetting;
use Modules\Shopping\ShoppingShop;

// The Shopping rework (design XpODZ): items with no list, shops that merge / undo / delete, archived lists.

/** @return array{0: Family, 1: User, 2: User} */
function reworkFamily(): array
{
    [$a, $b] = User::factory()->count(2)->create();
    $family = Family::factory()->create(['owner_id' => $a->id]);
    $family->members()->attach($a, ['role' => 'admin']);
    $family->members()->attach($b, ['role' => 'member']);
    session(['active_family_id' => $family->id]);
    test()->artisan('modules:migrate');
    app(ModuleRegistry::class)->enable('shopping', $family->id);
    CurrentFamily::set($family->id);

    return [$family, $a, $b];
}

it('adds an item without a list, which the whole family sees and can change', function () {
    [, $a, $b] = reworkFamily();
    $this->actingAs($a)->post('/m/shopping/items', ['name' => 'Milk', 'quantity' => '1 carton', 'store' => 'Lidl'])->assertRedirect();
    $item = ShoppingItem::firstOrFail();
    expect($item->shopping_list_id)->toBeNull()->and(ShoppingList::count())->toBe(0);

    $this->actingAs($b)->get('/m/shopping')->assertInertia(fn ($p) => $p->has('items', 1)
        ->where('items.0.listId', null)->where('shops.0.toBuy', 1)->has('lists', 0));
    $this->patch("/m/shopping/items/{$item->id}", ['bought' => true])->assertRedirect();
    expect($item->fresh()->bought)->toBeTrue();

    // Same name again warns, among the items on no list only.
    ShoppingItem::query()->update(['bought' => false]);
    $this->post('/m/shopping/items', ['name' => 'milk'])->assertSessionHasErrors('add_anyway');
});

it('keeps another family out of an item on no list', function () {
    [, $a] = reworkFamily();
    $this->actingAs($a)->post('/m/shopping/items', ['name' => 'Milk']);
    $item = ShoppingItem::firstOrFail();

    [, $stranger] = reworkFamily();
    // As in production: route binding runs before the family is known, so editableBy() has to catch it.
    CurrentFamily::forget();
    $this->actingAs($stranger)->patch("/m/shopping/items/{$item->id}", ['name' => 'Hacked'])->assertForbidden();
    CurrentFamily::forget();
    $this->delete("/m/shopping/items/{$item->id}")->assertForbidden();
    expect(ShoppingItem::withoutGlobalScopes()->find($item->id)->name)->toBe('Milk');
});

it('moves an item onto a list and off it, but never onto one the person cannot add to', function () {
    [, $a, $b] = reworkFamily();
    $list = ShoppingList::createFor($a, ['name' => 'Groceries']);
    $private = ShoppingList::createFor($a, ['name' => 'Gifts'], 'private');
    $this->actingAs($b)->post('/m/shopping/items', ['name' => 'Milk', 'list_id' => $list->id])->assertRedirect();
    $item = ShoppingItem::firstOrFail();
    expect($item->shopping_list_id)->toBe($list->id);

    $this->patch("/m/shopping/items/{$item->id}", ['list_id' => null])->assertRedirect();
    expect($item->fresh()->shopping_list_id)->toBeNull();

    $this->patch("/m/shopping/items/{$item->id}", ['list_id' => $private->id])->assertForbidden();
    $this->post('/m/shopping/items', ['name' => 'Ring', 'list_id' => $private->id])->assertForbidden();
    expect($item->fresh()->shopping_list_id)->toBeNull()->and(ShoppingItem::count())->toBe(1);
});

it('keeps private and archived lists out of Items and Shops', function () {
    [, $a, $b] = reworkFamily();
    ShoppingList::createFor($a, ['name' => 'Gifts'], 'private')->items()->create(['name' => 'Ring', 'created_by' => $a->id, 'store' => 'Lidl']);
    $old = ShoppingList::createFor($a, ['name' => 'Old']);
    $old->items()->create(['name' => 'Tent', 'created_by' => $a->id, 'store' => 'Lidl']);
    $old->update(['archived_at' => now()]);

    $this->actingAs($b)->get('/m/shopping')->assertInertia(fn ($p) => $p->has('items', 0)->where('archivedCount', 1)->where('shops.0.toBuy', 0));
    $this->get('/m/shopping/archived')->assertInertia(fn ($p) => $p->component('shopping/archived')
        ->has('lists', 1)->where('lists.0.name', 'Old')->where('lists.0.itemCount', 1));
    $this->patch("/m/shopping/lists/{$old->id}", ['archived' => false]);
    $this->get('/m/shopping')->assertInertia(fn ($p) => $p->has('items', 1)->where('archivedCount', 0));
});

it('puts an item back in the aisle it was moved to last time', function () {
    [, $a] = reworkFamily();
    $this->actingAs($a)->post('/m/shopping/items', ['name' => 'Oat milk']);
    $this->patch('/m/shopping/items/'.ShoppingItem::value('id'), ['department' => 'dairy']);
    $this->delete('/m/shopping/items/'.ShoppingItem::value('id')); // cleaned up since: still remembered

    $this->post('/m/shopping/items', ['name' => 'oat milk']);
    expect(ShoppingItem::firstOrFail()->department)->toBe('dairy');
    // A shop without that aisle doesn't get it.
    $this->post('/m/shopping/items', ['name' => 'Oat milk', 'store' => 'Dedeman', 'add_anyway' => true]);
    expect(ShoppingItem::where('store', 'Dedeman')->value('department'))->toBe('other');
});

it('merges a shop into another, still finds it by the old name, and undoes it', function () {
    [, $a] = reworkFamily();
    $keep = ShoppingShop::ensure('Kaufland');
    $dup = ShoppingShop::ensure('Kaufland Militari');
    $list = ShoppingList::createFor($a, ['name' => 'Weekly', 'store' => 'Kaufland Militari']);
    ShoppingItem::create(['name' => 'Milk', 'store' => 'Kaufland Militari', 'created_by' => $a->id]);
    $both = ShoppingItem::create(['name' => 'Eggs', 'store' => 'Lidl', 'alt_stores' => ['Kaufland Militari', 'Kaufland'], 'created_by' => $a->id]);
    ShoppingSetting::current()->update(['default_shop' => 'Kaufland Militari']);
    ShoppingAisle::create(['store' => 'Kaufland Militari', 'slug' => 'deli', 'name' => 'Deli', 'icon' => 'ham', 'position' => 0]);

    $this->actingAs($a)->post("/m/shopping/shops/{$dup->id}/merge", ['into' => $keep->id])->assertRedirect('/m/shopping/settings/shops');
    expect(ShoppingShop::find($dup->id))->toBeNull()
        ->and(ShoppingItem::where('name', 'Milk')->value('store'))->toBe('Kaufland')
        ->and($both->fresh()->alt_stores)->toBe(['Kaufland'])
        ->and($list->fresh()->store)->toBe('Kaufland')
        ->and(ShoppingSetting::current()->fresh()->default_shop)->toBe('Kaufland')
        ->and(ShoppingShop::ensure('kaufland militari')->id)->toBe($keep->id);

    $token = null;
    $this->get('/m/shopping/settings/shops')->assertInertia(function ($p) use (&$token) {
        $token = $p->toArray()['props']['merged']['token'];

        return $p->where('merged.name', 'Kaufland');
    });
    $this->post('/m/shopping/shops/unmerge', ['token' => $token])->assertRedirect('/m/shopping/settings/shops');
    expect(ShoppingShop::find($dup->id)?->name)->toBe('Kaufland Militari')
        ->and(ShoppingItem::where('name', 'Milk')->value('store'))->toBe('Kaufland Militari')
        ->and($both->fresh()->alt_stores)->toBe(['Kaufland Militari', 'Kaufland'])
        ->and($list->fresh()->store)->toBe('Kaufland Militari')
        ->and(ShoppingAisle::where('store', 'Kaufland Militari')->count())->toBe(1)
        ->and($keep->fresh()->aliases)->toBeNull();
    // Once only.
    $this->post('/m/shopping/shops/unmerge', ['token' => $token])->assertStatus(410);
});

it('refuses to merge into or delete another family\'s shop', function () {
    reworkFamily();
    $theirs = ShoppingShop::ensure('Lidl');
    [, $a] = reworkFamily();
    $mine = ShoppingShop::ensure('Kaufland');
    $this->actingAs($a)->post("/m/shopping/shops/{$mine->id}/merge", ['into' => $theirs->id])->assertNotFound();
    $this->post("/m/shopping/shops/{$theirs->id}/merge", ['into' => $mine->id])->assertNotFound();
    $this->delete("/m/shopping/shops/{$theirs->id}")->assertNotFound();
    expect(ShoppingShop::withoutGlobalScopes()->count())->toBe(2);
});

it('deletes a shop and sends its items back to Any shop', function () {
    [, $a] = reworkFamily();
    $this->actingAs($a)->post('/m/shopping/items', ['name' => 'Milk', 'store' => 'Lidl']);
    $this->delete('/m/shopping/shops/'.ShoppingShop::value('id'))->assertRedirect('/m/shopping/settings/shops');
    expect(ShoppingShop::count())->toBe(0)->and(ShoppingItem::firstOrFail()->store)->toBeNull();
});

it('creates a list and a shop as JSON for the item sheet, and parses a paste for no list', function () {
    [, $a] = reworkFamily();
    $this->actingAs($a)->postJson('/m/shopping/lists', ['name' => 'Camping', 'icon' => 'tent', 'sort' => 'az', 'clean_after_days' => 0])
        ->assertOk()->assertJsonPath('list.name', 'Camping');
    expect(ShoppingList::firstOrFail()->only(['icon', 'sort', 'clean_after_days']))->toBe(['icon' => 'tent', 'sort' => 'az', 'clean_after_days' => 0]);

    $this->getJson('/m/shopping/shops/guess-template?name=Dedeman')->assertJsonPath('template', 'bricolage');
    $this->postJson('/m/shopping/shops', ['name' => 'Corner', 'template' => 'pharmacy', 'is_default' => true])->assertOk()->assertJsonPath('shop.name', 'Corner');
    expect(ShoppingShop::firstOrFail()->template)->toBe('pharmacy')->and(ShoppingSetting::current()->default_shop)->toBe('Corner');

    $this->postJson('/m/shopping/items/paste', ['text' => "milk\neggs"])->assertOk()->assertJsonCount(2, 'items');
    $this->post('/m/shopping/items/bulk', ['items' => [['name' => 'Milk'], ['name' => 'Eggs']], 'store' => 'Corner'])->assertRedirect();
    expect(ShoppingItem::where('store', 'Corner')->whereNull('shopping_list_id')->count())->toBe(2);
    // Newest first on Items: what was said first is on top.
    $this->get('/m/shopping')->assertInertia(fn ($p) => $p->where('items.0.name', 'Milk')->where('items.1.name', 'Eggs'));
});
