<?php

use App\Models\Family;
use App\Models\User;
use App\Support\Modules\ModuleRegistry;
use Modules\Shopping\ShoppingList;
use Modules\Tasks\TaskList;

use function Pest\Laravel\actingAs;

// #412: a "viewer" share is read-only. Before the fix, shopping/tasks gated writes on "has any role"
// (roleFor !== null), so a viewer could edit items, rename the list and even flip its visibility.
// users[0] owns, users[1] is a viewer, users[2] is a family member with no share.
function viewerFamily(string $module): array
{
    $users = User::factory()->count(3)->create();
    $family = Family::factory()->create(['owner_id' => $users[0]->id]);
    foreach ($users as $i => $u) {
        $family->members()->attach($u, ['role' => $i === 0 ? 'admin' : 'member']);
    }
    session(['active_family_id' => $family->id]);
    test()->artisan('modules:migrate')->assertExitCode(0);
    app(ModuleRegistry::class)->enable($module, $family->id);

    return $users->all();
}

it('keeps a shopping list read-only for a viewer', function () {
    [$owner, $viewer, $other] = viewerFamily('shopping');
    actingAs($owner)->post('/m/shopping/lists', ['name' => 'Groceries', 'visibility' => 'invited'])->assertRedirect();
    $list = ShoppingList::latest('id')->first();
    $item = $list->items()->create(['name' => 'Milk', 'created_by' => $owner->id]);
    $list->shares()->create(['user_id' => $viewer->id, 'role' => 'viewer']);

    actingAs($viewer)->get("/m/shopping/lists/{$list->id}")->assertOk();
    actingAs($viewer)->post("/m/shopping/lists/{$list->id}/items", ['name' => 'Eggs'])->assertForbidden();
    actingAs($viewer)->patch("/m/shopping/items/{$item->id}", ['name' => 'Oat milk'])->assertForbidden();
    actingAs($viewer)->delete("/m/shopping/items/{$item->id}")->assertForbidden();
    actingAs($viewer)->post("/m/shopping/lists/{$list->id}/clear-bought")->assertForbidden();
    actingAs($viewer)->patch("/m/shopping/lists/{$list->id}", ['name' => 'Pwned'])->assertForbidden();
    actingAs($viewer)->patch("/m/shopping/lists/{$list->id}", ['visibility' => 'family'])->assertForbidden();

    expect($list->fresh()->name)->toBe('Groceries')
        ->and($list->fresh()->visibility())->toBe('invited')
        ->and($item->fresh()->name)->toBe('Milk')
        ->and($list->items()->count())->toBe(1);
    actingAs($other)->get("/m/shopping/lists/{$list->id}")->assertForbidden();
});

it('lets an editor edit a shopping list but only the owner change its visibility', function () {
    [$owner, $editor] = viewerFamily('shopping');
    actingAs($owner)->post('/m/shopping/lists', ['name' => 'Groceries', 'visibility' => 'invited'])->assertRedirect();
    $list = ShoppingList::latest('id')->first();
    $list->shares()->create(['user_id' => $editor->id, 'role' => 'editor']);

    actingAs($editor)->post("/m/shopping/lists/{$list->id}/items", ['name' => 'Eggs'])->assertRedirect();
    actingAs($editor)->patch("/m/shopping/lists/{$list->id}", ['name' => 'Food'])->assertRedirect();
    actingAs($editor)->patch("/m/shopping/lists/{$list->id}", ['visibility' => 'family'])->assertForbidden();
    actingAs($owner)->patch("/m/shopping/lists/{$list->id}", ['visibility' => 'family'])->assertRedirect();

    expect($list->fresh()->name)->toBe('Food')->and($list->fresh()->visibility())->toBe('family');
});

it('keeps a task list read-only for a viewer', function () {
    [$owner, $viewer, $other] = viewerFamily('tasks');
    actingAs($owner)->post('/m/tasks/lists', ['name' => 'Chores', 'visibility' => 'invited'])->assertRedirect();
    $list = TaskList::latest('id')->first();
    actingAs($owner)->post("/m/tasks/lists/{$list->id}/tasks", ['title' => 'Bins'])->assertRedirect();
    $task = $list->tasks()->first();
    $list->shares()->create(['user_id' => $viewer->id, 'role' => 'viewer']);

    actingAs($viewer)->get("/m/tasks/lists/{$list->id}")->assertOk();
    actingAs($viewer)->post("/m/tasks/lists/{$list->id}/tasks", ['title' => 'Nope'])->assertForbidden();
    actingAs($viewer)->post("/m/tasks/lists/{$list->id}/tasks/reorder", ['order' => [['id' => $task->id]]])->assertForbidden();
    actingAs($viewer)->patch("/m/tasks/tasks/{$task->id}", ['title' => 'Changed'])->assertForbidden();
    actingAs($viewer)->delete("/m/tasks/tasks/{$task->id}")->assertForbidden();
    actingAs($viewer)->patch("/m/tasks/lists/{$list->id}", ['name' => 'Pwned'])->assertForbidden();
    actingAs($viewer)->patch("/m/tasks/lists/{$list->id}", ['visibility' => 'family'])->assertForbidden();

    expect($list->fresh()->name)->toBe('Chores')
        ->and($list->fresh()->visibility())->toBe('invited')
        ->and($task->fresh()->title)->toBe('Bins')
        ->and($list->tasks()->count())->toBe(1);
    actingAs($other)->get("/m/tasks/lists/{$list->id}")->assertForbidden();
});
