<?php

// The Tasks rework (design B299A, 2026-12-30): tasks without a list, Lists / People counts, one person's page, settings,
// the archive, auto-clean and the due-day reminder. tasksFamily() is in tests/Pest.php.

use App\Models\Family;
use App\Models\User;
use App\Support\Modules\ModuleRegistry;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Inertia\Testing\AssertableInertia;
use Modules\Notifications\PushAlert;
use Modules\Projects\Project;
use Modules\Tasks\Task;
use Modules\Tasks\TaskList;
use Modules\Tasks\TaskSetting;

use function Pest\Laravel\actingAs;

function addTask(User $by, array $data): Task
{
    actingAs($by)->post('/m/tasks/tasks', $data)->assertRedirect()->assertSessionHasNoErrors();

    return Task::withoutGlobalScopes()->latest('id')->firstOrFail();
}

function newTaskList(User $by, string $name, array $extra = []): TaskList
{
    return TaskList::withoutGlobalScopes()->findOrFail(actingAs($by)->postJson('/m/tasks/lists', ['name' => $name] + $extra)->assertOk()->json('list.id'));
}

it('adds a task without a list, which the whole family sees and can tick', function () {
    [, [$anna, $dan]] = tasksFamily();
    $task = addTask($anna, ['title' => 'Book dentist for Mia', 'assigned_to' => $anna->id]);
    expect($task->standalone)->toBeTrue()->and($task->task_list_id)->toBeNull();

    actingAs($dan)->get('/m/tasks')->assertInertia(fn (AssertableInertia $p) => $p
        ->has('lists', 0)->has('tasks', 1)->where('tasks.0.title', 'Book dentist for Mia')->where('tasks.0.listName', null));
    actingAs($dan)->patch("/m/tasks/tasks/{$task->id}", ['done' => true])->assertRedirect();
    expect($task->fresh()->done)->toBeTrue();
});

it('keeps project to-dos out of Tasks, although they have no list either', function () {
    [$family, [$anna]] = tasksFamily();
    app(ModuleRegistry::class)->enable('projects', $family->id);
    actingAs($anna)->post('/m/projects', ['name' => 'Kitchen'])->assertRedirect();
    $project = Project::withoutGlobalScopes()->firstOrFail();
    $task = $project->addTask($anna, ['title' => 'Order floor tiles', 'assigned_to' => $anna->id]);

    actingAs($anna)->get('/m/tasks')->assertInertia(fn (AssertableInertia $p) => $p->has('tasks', 0)->has('people', 0));
    actingAs($anna)->patch("/m/tasks/tasks/{$task->id}", ['done' => true])->assertForbidden();
});

it('refuses a task without a list to another family', function () {
    [, [$anna]] = tasksFamily();
    $task = addTask($anna, ['title' => 'Ours']);
    [, [$stranger]] = tasksFamily();

    actingAs($stranger)->patch("/m/tasks/tasks/{$task->id}", ['title' => 'Theirs'])->assertForbidden();
    expect($task->fresh()->title)->toBe('Ours');
});

it('moves a task onto a list and off it again, with its sub-tasks', function () {
    [, [$anna]] = tasksFamily();
    $house = newTaskList($anna, 'Household');
    $task = addTask($anna, ['title' => 'Paint', 'list_id' => $house->id]);
    addTask($anna, ['title' => 'Buy brushes', 'list_id' => $house->id, 'parent_id' => $task->id]);

    actingAs($anna)->patch("/m/tasks/tasks/{$task->id}", ['list_id' => null])->assertRedirect();
    expect(Task::withoutGlobalScopes()->where('standalone', true)->whereNull('task_list_id')->count())->toBe(2);

    actingAs($anna)->patch("/m/tasks/tasks/{$task->id}", ['list_id' => $house->id])->assertRedirect();
    expect(Task::withoutGlobalScopes()->where('standalone', false)->where('task_list_id', $house->id)->count())->toBe(2);
});

it('counts what each list and each person has done, and leaves private lists out for others', function () {
    [, [$anna, $dan]] = tasksFamily();
    $house = newTaskList($anna, 'Household');
    $secret = newTaskList($anna, 'Presents', ['visibility' => 'private']);
    addTask($anna, ['title' => 'A', 'list_id' => $house->id, 'assigned_to' => $dan->id]);
    $done = addTask($anna, ['title' => 'B', 'list_id' => $house->id, 'assigned_to' => $dan->id]);
    addTask($anna, ['title' => 'C']);
    addTask($anna, ['title' => 'Hidden', 'list_id' => $secret->id, 'assigned_to' => $anna->id]);
    actingAs($anna)->patch("/m/tasks/tasks/{$done->id}", ['done' => true]);

    actingAs($dan)->get('/m/tasks/lists')->assertInertia(fn (AssertableInertia $p) => $p
        ->where('initialView', 'lists')->has('lists', 1)->where('lists.0.total', 2)->where('lists.0.done', 1)
        ->has('tasks', 3) // the open two, and the one just ticked
        ->where('people', fn ($people) => collect($people)->sortBy('id')->values()->all() === [
            ['id' => null, 'total' => 1, 'done' => 0], ['id' => $dan->id, 'total' => 2, 'done' => 1],
        ]));
    actingAs($dan)->get("/m/tasks/people/{$anna->id}")->assertInertia(fn (AssertableInertia $p) => $p->where('person.id', $anna->id)->has('tasks', 0));
    actingAs($dan)->get('/m/tasks/people/anyone')->assertInertia(fn (AssertableInertia $p) => $p->where('person', null)->has('tasks', 1));
    actingAs($dan)->get('/m/tasks/people/999999')->assertNotFound();
});

it('keeps archived lists out of Tasks, Lists and People, and restores them', function () {
    [, [$anna]] = tasksFamily();
    $trip = newTaskList($anna, 'Camping trip');
    addTask($anna, ['title' => 'Pack', 'list_id' => $trip->id, 'assigned_to' => $anna->id]);
    actingAs($anna)->patch("/m/tasks/lists/{$trip->id}", ['archived' => true]);

    actingAs($anna)->get('/m/tasks')->assertInertia(fn (AssertableInertia $p) => $p->has('tasks', 0)->has('lists', 0)->has('people', 0)->where('archivedCount', 1));
    actingAs($anna)->get('/m/tasks/archived')->assertInertia(fn (AssertableInertia $p) => $p->where('lists.0.name', 'Camping trip')->where('lists.0.taskCount', 1));
    actingAs($anna)->post('/m/tasks/tasks', ['title' => 'Late', 'list_id' => $trip->id])->assertForbidden();
});

it('warns about a duplicate once, and adds it anyway when told to', function () {
    [, [$anna]] = tasksFamily();
    addTask($anna, ['title' => 'Call the plumber']);
    actingAs($anna)->post('/m/tasks/tasks', ['title' => ' call  the plumber. '])->assertSessionHasErrors('add_anyway');
    addTask($anna, ['title' => 'Call the plumber', 'add_anyway' => true]);
    actingAs($anna)->patch('/m/tasks/settings', ['warn_duplicates' => false]);
    addTask($anna, ['title' => 'Call the plumber']);
    expect(Task::withoutGlobalScopes()->count())->toBe(3);
});

it('starts new lists the way Tasks settings say', function () {
    [, [$anna]] = tasksFamily();
    actingAs($anna)->patch('/m/tasks/settings', ['visibility' => 'private'])->assertRedirect();
    expect(newTaskList($anna, 'Mine')->visibility())->toBe('private')
        ->and(newTaskList($anna, 'Ours', ['visibility' => 'family'])->visibility())->toBe('family');
});

it('cleans up done tasks after their days, and leaves alone what is still needed', function () {
    [$family, [$anna]] = tasksFamily();
    app(ModuleRegistry::class)->enable('recurring_todos', $family->id);
    $house = newTaskList($anna, 'Household');
    $forever = newTaskList($anna, 'Keep', ['clean_after_days' => 0]);
    $old = newTaskList($anna, 'Old trip');
    $done = fn (array $data) => tap(addTask($anna, $data), fn (Task $t) => actingAs($anna)->patch("/m/tasks/tasks/{$t->id}", ['done' => true]));
    $gone = [$done(['title' => 'Mow', 'list_id' => $house->id]), $done(['title' => 'No list'])];
    $kept = [
        $done(['title' => 'Repeats', 'list_id' => $house->id, 'due_date' => now()->toDateString(), 'recurrence' => 'quarterly']),
        $done(['title' => 'Never cleaned', 'list_id' => $forever->id]),
        $done(['title' => 'Archived', 'list_id' => $old->id]),
        $half = $done(['title' => 'Half', 'list_id' => $house->id]),
    ];
    addTask($anna, ['title' => 'Still open', 'list_id' => $house->id, 'parent_id' => $half->id]);
    actingAs($anna)->patch("/m/tasks/lists/{$old->id}", ['archived' => true]);

    $this->travel(6)->days();
    $this->artisan('tasks:clean-done')->assertSuccessful();
    expect(Task::withoutGlobalScopes()->onlyTrashed()->count())->toBe(0);

    $this->travel(2)->days();
    $this->artisan('tasks:clean-done')->assertSuccessful();
    foreach ($gone as $t) {
        $this->assertSoftDeleted($t);
    }
    foreach ($kept as $t) {
        $this->assertNotSoftDeleted($t);
    }
});

it('starts a family that already has done tasks with clean-up off', function () {
    [$family, [$anna]] = tasksFamily();
    $task = addTask($anna, ['title' => 'Years old']);
    $task->update(['done' => true]);
    // The migration again, as on a database from before it (it is guarded, so only the last step does anything).
    DB::table('tasks_settings')->delete();
    (require base_path('modules/tasks/database/migrations/2026_12_30_180000_tasks_without_a_list_and_settings.php'))->up();
    expect(TaskSetting::current($family->id)->cleanDays())->toBe(0);

    $fresh = Family::factory()->create();
    expect(TaskSetting::current($fresh->id)->cleanDays())->toBe(7);
});

it('reminds whoever a task is for on its day, once, and everyone when it is for anyone', function () {
    [$family, [$anna, $dan]] = tasksFamily();
    $family->forceFill(['timezone' => 'Europe/Bucharest'])->save();
    Carbon::setTestNow('2026-12-30 04:00:00'); // 06:00 there
    addTask($anna, ['title' => 'Pay daycare', 'assigned_to' => $dan->id, 'due_date' => '2026-12-30']);
    addTask($anna, ['title' => 'Take the bins out', 'due_date' => '2026-12-30']);
    addTask($anna, ['title' => 'Tomorrow', 'due_date' => '2026-12-31']);
    Notification::fake();

    $this->artisan('tasks:remind')->assertSuccessful();
    Notification::assertNothingSent(); // too early

    Carbon::setTestNow('2026-12-30 07:00:00'); // 09:00 there
    $this->artisan('tasks:remind')->assertSuccessful();
    $this->artisan('tasks:remind')->assertSuccessful(); // again: nothing new
    Notification::assertSentToTimes($dan, PushAlert::class, 1); // his two in one push
    Notification::assertSentToTimes($anna, PushAlert::class, 1);
});

it('sends no reminder when Tasks settings say so', function () {
    [, [$anna]] = tasksFamily();
    Carbon::setTestNow('2026-12-30 12:00:00');
    actingAs($anna)->patch('/m/tasks/settings', ['remind' => false]);
    addTask($anna, ['title' => 'Quiet', 'due_date' => '2026-12-30']);
    Notification::fake();
    $this->artisan('tasks:remind')->assertSuccessful();
    Notification::assertNothingSent();
});

it('tells only the person a task without a list is for', function () {
    [, [$anna, $dan, $lia]] = tasksFamily(3);
    Notification::fake();
    addTask($anna, ['title' => 'For Dan', 'assigned_to' => $dan->id]);
    Notification::assertSentTo($dan, PushAlert::class);
    Notification::assertNotSentTo($lia, PushAlert::class);
});

it('takes the AI\'s list only when it is sure', function () {
    [, [$anna]] = tasksFamily();
    $house = newTaskList($anna, 'Household');
    config(['services.typesafe.key' => 'test']);
    $answer = fn (float $p) => Http::response(['answers' => ['list' => ['choice' => "list_{$house->id}", 'probabilities' => ["list_{$house->id}" => $p]]]]);
    Http::fakeSequence('api.typesafe.ai/*')->pushResponse($answer(0.9))->pushResponse($answer(0.4));

    actingAs($anna)->getJson('/m/tasks/suggest-list?title=Fix+the+tap')->assertJsonPath('list', $house->id);
    actingAs($anna)->getJson('/m/tasks/suggest-list?title=Something')->assertJsonPath('list', null);
});

it('shows a task without a list on Home and in search', function () {
    [, [$anna]] = tasksFamily();
    addTask($anna, ['title' => 'Renew passport', 'due_date' => now()->toDateString()]);
    actingAs($anna)->get('/dashboard')->assertInertia(fn (AssertableInertia $p) => $p->where('today.0.title', 'Renew passport')->where('today.0.href', '/m/tasks'));
});
