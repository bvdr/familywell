<?php

use App\Support\Modules\Hooks;
use App\Support\Tenancy\CurrentFamily;
use Modules\Shopping\ShoppingItem;
use Modules\Shopping\ShoppingList;
use Modules\Shopping\ShoppingShop;

function shoppingToken(int $members = 2): array
{
    [$family, $users] = mcpFamily(['shopping'], $members);
    $token = mcpConnect($users[0], $family->id, ['shopping' => 'write'])['access_token'];

    return [$family, $users, $token];
}

it('creates a list, adds items, warns on a duplicate, and reads them back', function () {
    [, , $token] = shoppingToken();

    [$err, $list] = mcpTool($token, 'shopping_create_list', ['name' => 'Groceries', 'store' => 'Lidl']);
    expect($err)->toBeFalse()->and($list['store'])->toBe('Lidl');

    [, $milk] = mcpTool($token, 'shopping_add_item', ['list_id' => $list['id'], 'name' => 'Milk', 'quantity' => '2']);
    expect($milk['name'])->toBe('Milk')->and($milk)->not->toHaveKey('warning');

    // Soft duplicate check: still added, but the assistant is told.
    [$err, $again] = mcpTool($token, 'shopping_add_item', ['list_id' => $list['id'], 'name' => ' milk ']);
    expect($err)->toBeFalse()->and($again['warning'])->toContain('Milk was already there');

    [, $got] = mcpTool($token, 'shopping_get_list', ['list_id' => $list['id']]);
    expect($got['items'])->toHaveCount(2);

    [, $lists] = mcpTool($token, 'shopping_list_shopping_lists');
    expect(collect($lists['lists'])->firstWhere('id', $list['id'])['to_buy_count'])->toBe(2);

    [, $found] = mcpTool($token, 'shopping_search', ['query' => 'MILK']);
    expect($found['items'])->toHaveCount(2);
});

it('adds, finds, edits and trashes an item that is on no list', function () {
    [, , $token] = shoppingToken();
    [$err, $item] = mcpTool($token, 'shopping_add_item', ['name' => 'Batteries', 'store' => 'Lidl']);
    expect($err)->toBeFalse()->and($item['list_id'])->toBeNull()->and($item['url'])->toEndWith('/m/shopping');

    [, $lists] = mcpTool($token, 'shopping_list_shopping_lists');
    expect($lists['lists'])->toBe([])->and($lists['items_without_a_list'][0]['name'])->toBe('Batteries');
    [, $found] = mcpTool($token, 'shopping_search', ['query' => 'batter']);
    expect($found['items'])->toHaveCount(1);

    [, $upd] = mcpTool($token, 'shopping_update_item', ['item_id' => $item['id'], 'bought' => true]);
    expect($upd['bought'])->toBeTrue();
    [$err] = mcpTool($token, 'shopping_delete_item', ['item_id' => $item['id']]);
    expect($err)->toBeFalse();
    [, $back] = mcpTool($token, 'shopping_restore', ['type' => 'item', 'id' => $item['id']]);
    expect($back['restored'])->toBeTrue()->and($back['url'])->toEndWith('/m/shopping');
});

it('ticks an item off as bought, firing the same hook as the app (Inventory restock)', function () {
    [, , $token] = shoppingToken();
    $fired = 0;
    app(Hooks::class)->listen('shopping.item.bought', function () use (&$fired) {
        $fired++;
    });
    [, $list] = mcpTool($token, 'shopping_create_list', ['name' => 'L']);
    [, $item] = mcpTool($token, 'shopping_add_item', ['list_id' => $list['id'], 'name' => 'Eggs']);

    [, $upd] = mcpTool($token, 'shopping_update_item', ['item_id' => $item['id'], 'bought' => true, 'quantity' => '12']);
    mcpTool($token, 'shopping_update_item', ['item_id' => $item['id'], 'bought' => true]); // already bought: no second fire
    expect($upd['bought'])->toBeTrue()->and($upd['quantity'])->toBe('12')->and($fired)->toBe(1);

    [, $l] = mcpTool($token, 'shopping_update_list', ['list_id' => $list['id'], 'name' => 'Renamed', 'archived' => true]);
    expect($l['name'])->toBe('Renamed')->and($l['archived'])->toBeTrue();
});

it('deletes to the trash, lists the trash, and restores', function () {
    [, , $token] = shoppingToken();
    [, $list] = mcpTool($token, 'shopping_create_list', ['name' => 'Party']);
    [, $item] = mcpTool($token, 'shopping_add_item', ['list_id' => $list['id'], 'name' => 'Balloons']);

    [, $d] = mcpTool($token, 'shopping_delete_item', ['item_id' => $item['id']]);
    expect($d['type'])->toBe('item');
    $this->travel(1)->minutes(); // the list is deleted later than the item (trash timestamps are per second)
    [, $dl] = mcpTool($token, 'shopping_delete_list', ['list_id' => $list['id']]);
    expect($dl['deleted'])->toBeTrue();

    [, $trash] = mcpTool($token, 'shopping_list_trash');
    expect(collect($trash['deleted'])->pluck('type')->sort()->values()->all())->toBe(['item', 'list']);

    // The item was trashed on its own before the list, so restoring the list leaves it in the trash...
    mcpTool($token, 'shopping_restore', ['type' => 'list', 'id' => $list['id']]);
    expect(ShoppingItem::withoutGlobalScope('family')->find($item['id']))->toBeNull();
    // ...until it is restored itself.
    [, $r] = mcpTool($token, 'shopping_restore', ['type' => 'item', 'id' => $item['id']]);
    expect($r['restored'])->toBeTrue()->and(ShoppingItem::withoutGlobalScope('family')->find($item['id']))->not->toBeNull();
});

it('cannot see or touch another member\'s private list, nor delete a list it did not create', function () {
    [$family, $users, $token] = shoppingToken();
    CurrentFamily::set($family->id);
    $private = ShoppingList::createFor($users[1], ['name' => 'Gifts'], 'private');
    $hidden = $private->items()->create(['name' => 'Surprise', 'created_by' => $users[1]->id]);
    $shared = ShoppingList::createFor($users[1], ['name' => 'Shared']);

    [, $lists] = mcpTool($token, 'shopping_list_shopping_lists');
    expect(collect($lists['lists'])->pluck('name')->all())->toBe(['Shared']);
    [, $found] = mcpTool($token, 'shopping_search', ['query' => 'Surprise']);
    expect($found['items'])->toBe([]);

    expect(mcpTool($token, 'shopping_get_list', ['list_id' => $private->id])[0])->toBeTrue()
        ->and(mcpTool($token, 'shopping_add_item', ['list_id' => $private->id, 'name' => 'x'])[0])->toBeTrue()
        ->and(mcpTool($token, 'shopping_update_item', ['item_id' => $hidden->id, 'bought' => true])[0])->toBeTrue()
        ->and(mcpTool($token, 'shopping_delete_list', ['list_id' => $shared->id])[1])->toContain('created this list');
    expect($hidden->fresh()->bought)->toBeFalse();
});

it('sets an item\'s primary and alternative stores, promoting each to a shop, and replaces them on update', function () {
    [$family, , $token] = shoppingToken();
    $shops = fn () => ShoppingShop::withoutGlobalScope('family')->where('family_id', $family->id)->orderBy('name')->pluck('name')->all();
    [, $list] = mcpTool($token, 'shopping_create_list', ['name' => 'Groceries']);

    [$err, $oil] = mcpTool($token, 'shopping_add_item', ['list_id' => $list['id'], 'name' => 'Ulei', 'store' => 'Lidl', 'alt_stores' => ['Kaufland', 'Mega Image']]);
    expect($err)->toBeFalse()
        ->and($oil['store'])->toBe('Lidl')
        ->and($oil['alt_stores'])->toBe(['Kaufland', 'Mega Image'])
        ->and($shops())->toBe(['Kaufland', 'Lidl', 'Mega Image']);

    [$err, $upd] = mcpTool($token, 'shopping_update_item', ['item_id' => $oil['id'], 'store' => 'Carrefour', 'alt_stores' => ['Auchan']]);
    expect($err)->toBeFalse()
        ->and($upd['store'])->toBe('Carrefour')
        ->and($upd['alt_stores'])->toBe(['Auchan'])
        ->and(ShoppingItem::withoutGlobalScopes()->find($oil['id'])->alt_stores)->toBe(['Auchan'])
        ->and($shops())->toBe(['Auchan', 'Carrefour', 'Kaufland', 'Lidl', 'Mega Image']);

    // Too-long store names are rejected with the web UI's max:120.
    expect(mcpTool($token, 'shopping_update_item', ['item_id' => $oil['id'], 'alt_stores' => [str_repeat('x', 121)]])[0])->toBeTrue();
});

it('reads but cannot change a list shared with it as viewer (#412)', function () {
    [$family, $users, $token] = shoppingToken();
    CurrentFamily::set($family->id);
    $list = ShoppingList::createFor($users[1], ['name' => 'Gifts'], 'invited');
    $item = $list->items()->create(['name' => 'Book', 'created_by' => $users[1]->id]);
    $list->shares()->create(['user_id' => $users[0]->id, 'role' => 'viewer']);

    expect(mcpTool($token, 'shopping_get_list', ['list_id' => $list->id])[0])->toBeFalse()
        ->and(mcpTool($token, 'shopping_add_item', ['list_id' => $list->id, 'name' => 'x'])[0])->toBeTrue()
        ->and(mcpTool($token, 'shopping_update_item', ['item_id' => $item->id, 'bought' => true])[0])->toBeTrue()
        ->and(mcpTool($token, 'shopping_update_list', ['list_id' => $list->id, 'name' => 'Mine'])[0])->toBeTrue();
    expect($item->fresh()->bought)->toBeFalse()->and($list->fresh()->name)->toBe('Gifts');
});
