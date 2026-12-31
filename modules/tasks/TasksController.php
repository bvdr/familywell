<?php

namespace Modules\Tasks;

use App\Events\TasksChanged;
use App\Http\Controllers\Controller;
use App\Models\EntityVisit;
use App\Models\Family;
use App\Models\User;
use App\Support\Modules\Hooks;
use App\Support\Realtime;
use App\Support\Sharing\ShareAccess;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Translations;
use App\Support\TypeSafe;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Modules\Notifications\Notify;

class TasksController extends Controller
{
    public function __construct(private ShareAccess $access, private Hooks $hooks) {}

    /**
     * Tasks (design l8eUU / B299A / R4DG7b): one page with Tasks, Lists and People, switched on the client. Tasks: every
     * open one this person can see, plus those ticked in the last day, so a fresh tick can be taken back. Lists and
     * People only need counts, which the database adds up.
     */
    public function index(Request $request): Response
    {
        return $this->overview($request, null);
    }

    public function listsIndex(Request $request): Response
    {
        return $this->overview($request, 'lists');
    }

    public function peopleIndex(Request $request): Response
    {
        return $this->overview($request, 'people');
    }

    private function overview(Request $request, ?string $view): Response
    {
        $userId = $request->user()->id;
        $visible = fn () => Task::visibleTo($userId)->active();
        $counts = ['tasks as total', 'tasks as done' => fn ($q) => $q->where('done', true)];

        return Inertia::render('tasks/lists', [
            'initialView' => $view,
            'tasks' => Task::rows($visible()->with('list:id,name')
                ->where(fn ($q) => $q->where('done', false)->orWhere('done_at', '>', now()->subDay()))
                ->orderByRaw('due_date is null')->orderBy('due_date')->orderByDesc('id')->get()),
            // Newest list first: the one just made is on top.
            'lists' => TaskList::visibleTo($userId)->whereNull('archived_at')->with('shareSetting')->withCount($counts)->latest('id')->get()
                ->map(fn (TaskList $l) => [
                    'id' => $l->id, 'name' => $l->name, 'icon' => $l->icon, 'visibility' => $l->visibility(), 'total' => $l->total, 'done' => $l->done,
                ])->values(),
            'archivedCount' => TaskList::visibleTo($userId)->whereNotNull('archived_at')->count(),
            // Per person (id null = Anyone): how many in all, and how many of those are done.
            'people' => $visible()->withPerson()->toBase()
                ->selectRaw(Task::PERSON.' as person, count(*) as total, sum(case when tasks_tasks.done then 1 else 0 end) as done')
                ->groupByRaw(Task::PERSON)->get()
                ->map(fn ($r) => ['id' => $r->person === null ? null : (int) $r->person, 'total' => (int) $r->total, 'done' => (int) $r->done]),
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    /** What the task and list sheets choose from, on every Tasks page. */
    private function catalog(User $user): array
    {
        $settings = TaskSetting::current();

        return [
            'lists' => TaskList::editableBy($user->id)->whereNull('archived_at')->with(['shareSetting', 'shares'])->latest('id')->get()
                ->map(fn (TaskList $l) => $this->listRef($l))->values(),
            'members' => $this->members(),
            'defaults' => ['visibility' => $settings->visibility, 'sort' => $settings->sort, 'cleanAfterDays' => $settings->cleanDays()],
            'hideDone' => $settings->hide_done,
        ];
    }

    private function listRef(TaskList $l): array
    {
        return [
            'id' => $l->id, 'name' => $l->name, 'icon' => $l->icon,
            // Who a task there can be for: null = the whole family, else the people the list is shared with.
            'people' => $l->visibility() === 'family' ? null : $l->shares->pluck('user_id')->values(),
        ];
    }

    private function members(): Collection
    {
        return Family::findOrFail(CurrentFamily::id())->members->map(fn ($m) => ['id' => $m->id, 'name' => $m->name])->values();
    }

    /**
     * One person's tasks (L2v6I), from every list the viewer can see: open ones, and the last done. `anyone`: the ones
     * nobody has taken.
     */
    public function person(Request $request, string $person): Response
    {
        $member = $person === 'anyone' ? null : $this->members()->firstWhere('id', (int) $person);
        abort_unless($person === 'anyone' || $member, 404);
        $mine = fn () => Task::visibleTo($request->user()->id)->active()->withPerson()->select('tasks_tasks.*')
            ->whereRaw(Task::PERSON.($member ? ' = ?' : ' is null'), $member ? [$member['id']] : [])->with('list:id,name');

        return Inertia::render('tasks/person', [
            'person' => $member,
            // ponytail: the last 30 done ones; "Show more" if a family ever scrolls that far.
            'tasks' => Task::rows($mine()->where('tasks_tasks.done', false)->orderByRaw('tasks_tasks.due_date is null')
                ->orderBy('tasks_tasks.due_date')->orderBy('tasks_tasks.id')->get()
                ->concat($mine()->where('tasks_tasks.done', true)->latest('tasks_tasks.done_at')->limit(30)->get())),
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    // Archived lists (yWIqm), from the link under Lists or Tasks settings, latest first.
    public function archivedLists(Request $request): Response
    {
        return Inertia::render('tasks/archived', [
            'lists' => TaskList::visibleTo($request->user()->id)->whereNotNull('archived_at')->withCount('tasks')->latest('archived_at')->get()
                ->map(fn (TaskList $l) => [
                    'id' => $l->id, 'name' => $l->name, 'icon' => $l->icon, 'taskCount' => $l->tasks_count, 'archivedAt' => $l->archived_at->toDateString(),
                ])->values(),
        ]);
    }

    // Tasks settings (qzQcv), the cog on Tasks: family-wide.
    public function settings(Request $request): Response
    {
        return Inertia::render('tasks/settings', [
            'settings' => TaskSetting::current()->only(self::SETTINGS),
            'archived' => TaskList::visibleTo($request->user()->id)->whereNotNull('archived_at')->count(),
            'aiEnabled' => TypeSafe::configured(),
        ]);
    }

    private const SETTINGS = ['visibility', 'sort', 'ai_list', 'warn_duplicates', 'remind', 'hide_done', 'auto_clean', 'clean_after_days'];

    public function updateSettings(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'visibility' => ['sometimes', 'in:family,private'],
            'sort' => ['sometimes', Rule::in(TaskSetting::SORTS)],
            ...array_fill_keys(['ai_list', 'warn_duplicates', 'remind', 'hide_done', 'auto_clean'], ['sometimes', 'boolean']),
            'clean_after_days' => ['sometimes', Rule::in(TaskSetting::CLEAN_DAYS)],
        ]);
        TaskSetting::current()->fill($data)->save();
        $this->changed(); // Hide done and Sort change what every open list shows

        return back();
    }

    /** The New task sheet's list picker: which list a task with this title most likely belongs on (or null). */
    public function suggestList(Request $request): JsonResponse
    {
        $title = trim($request->validate(['title' => ['required', 'string', 'max:255']])['title']);

        return response()->json(['list' => ListGuesser::guess($request->user(), $title)]);
    }

    private function changed(): void
    {
        Realtime::broadcast(new TasksChanged((int) CurrentFamily::id()));
    }

    // Build the ShareState the core ShareSheet expects (visibility, per-member roles, public link).
    private function shareState(TaskList $list, Family $family): array
    {
        $visibility = $list->visibility();
        $sharesByUser = $list->shares->keyBy('user_id');
        $link = $list->shareLinks()->first();

        return [
            'type' => 'task_list',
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

    // From the task sheet's New list (answers JSON, so the sheet goes on with the list picked).
    public function storeList(Request $request): RedirectResponse|JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'color' => ['nullable', 'string', 'max:20'],
            'icon' => ['nullable', 'string', 'max:20'],
            'visibility' => ['nullable', 'in:family,invited,private'],
            'sort' => ['nullable', Rule::in(TaskSetting::SORTS)],
            'clean_after_days' => ['nullable', 'integer', Rule::in([0, ...TaskSetting::CLEAN_DAYS])],
        ]);

        // Creator owns the share (can manage visibility/roles).
        $list = TaskList::createFor($request->user(), $data, $data['visibility'] ?? null);
        $this->changed();

        return $request->wantsJson() ? response()->json(['list' => $this->listRef($list)]) : to_route('tasks.show', $list);
    }

    public function show(Request $request, TaskList $list): Response
    {
        // Self-heal lists created before an owner share existed. Idempotent.
        if (! $list->shares()->where('role', 'owner')->exists()) {
            $list->shares()->firstOrCreate(['user_id' => $list->created_by], ['role' => 'owner']);
        }

        abort_unless($this->access->canView($request->user(), $list), 403);

        // Mark this list as "just opened" for the dashboard's Pick-up-where-you-left-off.
        EntityVisit::record('task_list', $list->id);

        // Every task of the list, sub-tasks too (the page nests them by parentId and sorts). Columns are table-qualified and
        // the select is pinned to tasks_tasks.* because the `task.query` hook lets a module JOIN its own table in (to
        // filter or sort by it); `->getQuery()` hands it a plain Builder, the relation's constraints already in.
        $query = $this->hooks->filter('task.query', $list->tasks()->select('tasks_tasks.*')->getQuery(), $list);
        $tasks = $query->orderByRaw('tasks_tasks.due_date is null')->orderBy('tasks_tasks.due_date')
            ->orderBy('tasks_tasks.position')->orderBy('tasks_tasks.id')->get();
        $tasks->each(fn (Task $t) => $t->setRelation('list', $list)); // the row's list name, without a query each

        return Inertia::render('tasks/list', [
            'list' => [
                'id' => $list->id,
                'name' => $list->name,
                'icon' => $list->icon,
                'sort' => $list->sort,
                'cleanAfterDays' => $list->clean_after_days,
                'archived' => $list->archived_at !== null,
                'visibility' => $list->visibility(),
            ],
            'canEdit' => $this->access->canEdit($request->user(), $list),
            'canDelete' => $list->created_by === $request->user()->id,
            'share' => $this->shareState($list, Family::findOrFail(CurrentFamily::id())),
            'tasks' => Task::rows($tasks),
            'catalog' => $this->catalog($request->user()),
        ]);
    }

    public function updateList(Request $request, TaskList $list): RedirectResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            'color' => ['sometimes', 'string', 'max:20'],
            'icon' => ['sometimes', 'string', 'max:20'],
            'archived' => ['sometimes', 'boolean'],
            'visibility' => ['sometimes', 'in:family,invited,private'],
            'sort' => ['sometimes', 'nullable', Rule::in(TaskSetting::SORTS)],
            'clean_after_days' => ['sometimes', 'nullable', 'integer', Rule::in([0, ...TaskSetting::CLEAN_DAYS])],
        ]);

        // #412: who can see it is the owner's call (same rule as ShareController::visibility); an editor edits content only.
        abort_if(array_key_exists('visibility', $data) && ! $this->access->canManage($request->user(), $list), 403);

        if (array_key_exists('archived', $data)) {
            $list->archived_at = $data['archived'] ? now() : null;
        }
        $list->fill(array_intersect_key($data, array_flip(['name', 'color', 'icon', 'sort', 'clean_after_days'])))->save();

        if (array_key_exists('visibility', $data)) {
            $list->setVisibility($data['visibility']);
        }

        $this->changed();

        return back();
    }

    // Copy a list and its tasks (sub-tasks included, all reset to not-done) into a fresh owned list.
    public function duplicateList(Request $request, TaskList $list): RedirectResponse
    {
        abort_unless($this->access->canView($request->user(), $list), 403);

        $copy = TaskList::create([
            'name' => $list->name.' (copy)',
            'color' => $list->color,
            'icon' => $list->icon,
            'sort' => $list->sort,
            'clean_after_days' => $list->clean_after_days,
            'created_by' => $request->user()->id,
        ]);
        $copy->shares()->create(['user_id' => $request->user()->id, 'role' => 'owner']);

        foreach ($list->tasks()->whereNull('parent_id')->orderBy('position')->get() as $top) {
            $newTop = $copy->tasks()->create([
                'title' => $top->title,
                'note' => $top->note,
                'due_date' => $top->due_date,
                'assigned_to' => $top->assigned_to,
                'position' => $top->position,
                'created_by' => $request->user()->id,
            ]);
            foreach ($top->subtasks as $sub) {
                $copy->tasks()->create([
                    'parent_id' => $newTop->id,
                    'title' => $sub->title,
                    'note' => $sub->note,
                    'due_date' => $sub->due_date,
                    'assigned_to' => $sub->assigned_to,
                    'position' => $sub->position,
                    'created_by' => $request->user()->id,
                ]);
            }
        }

        $this->changed();

        return to_route('tasks.show', $copy);
    }

    public function destroyList(Request $request, TaskList $list): RedirectResponse
    {
        abort_unless($list->created_by === $request->user()->id, 403);
        Notify::toAccessOf($list, 'tasks', $request->user()->id, 'Tasks', "{$request->user()->name} deleted list: {$list->name}", route('tasks.index', [], false));
        $list->delete();
        $this->changed();

        return to_route('tasks.index');
    }

    /** Add from a Tasks page (ozY6N): on a list, or on none. */
    public function addTask(Request $request): RedirectResponse
    {
        $request->validate(['list_id' => ['nullable', 'integer']]);
        $list = $this->targetList($request);

        return $this->store($request, $list);
    }

    /** Add straight to one list (the calendar's quick to-do). */
    public function storeTask(Request $request, TaskList $list): RedirectResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);

        return $this->store($request->merge(['add_anyway' => true]), $list); // no sheet there to ask "add anyway?"
    }

    /** The live list `list_id` names, one this person can add to; null = no list. */
    private function targetList(Request $request): ?TaskList
    {
        if (! $request->filled('list_id')) {
            return null;
        }
        $list = TaskList::find($request->integer('list_id'));
        abort_unless($list && ! $list->archived_at && $this->access->canEdit($request->user(), $list), 403);

        return $list;
    }

    private function store(Request $request, ?TaskList $list): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'note' => ['nullable', 'string', 'max:255'],
            'due_date' => ['nullable', 'date'],
            'assigned_to' => ['nullable', 'integer', Rule::in($this->members()->pluck('id'))],
            'parent_id' => ['nullable', 'integer'],
        ]);
        // Not a block: the sheet says "already there" and offers Add anyway (Tasks settings can switch it off).
        if (! $request->boolean('add_anyway') && TaskSetting::current()->warn_duplicates && $dup = Task::activeDuplicate($list, $data['title'])) {
            throw ValidationException::withMessages([
                'add_anyway' => str_replace(':name', $dup->title, Translations::get($list ? 'tasks.already_on_list' : 'tasks.already_in_tasks')),
            ]);
        }

        // One transaction: an add-on may still refuse (a 4th star), and then there must be no half-added task.
        $task = DB::transaction(function () use ($request, $list, $data) {
            // Sub-task rules (one level deep, parent in this list) live in TaskList::add.
            $task = TaskList::add($request->user(), $list, $data);
            // Behavior hook `task.saved`: a module persists its own per-task data from the request
            // (e.g. an `important` flag). No-op with no listener.
            $this->hooks->fire('task.saved', $task, $request);

            return $task;
        });

        $task->notifyPeople($request->user(), 'New task', "{$request->user()->name} added: {$data['title']}");
        $this->changed();

        return back();
    }

    // Drag-and-drop reorder + re-nest. Accepts the tasks in their new visual order, each with the
    // parent it now belongs to (null = top level). Positions are re-numbered per parent group.
    public function reorderTasks(Request $request, TaskList $list): RedirectResponse
    {
        abort_unless($this->access->canEdit($request->user(), $list), 403);
        $data = $request->validate([
            'order' => ['present', 'array'],
            'order.*.id' => ['required', 'integer'],
            'order.*.parent_id' => ['nullable', 'integer'],
        ]);

        $ids = collect($data['order'])->pluck('id')->all();
        $tasks = $list->tasks()->whereIn('id', $ids)->get()->keyBy('id');
        abort_unless($tasks->count() === count($ids), 422);

        // Enforce a single level of nesting: an id used as someone's parent may not itself be nested.
        $parentIds = collect($data['order'])->pluck('parent_id')->filter()->unique();
        foreach ($data['order'] as $row) {
            if ($row['parent_id'] !== null) {
                abort_unless($tasks->has($row['parent_id']), 422);
                abort_if($parentIds->contains($row['id']), 422, 'Only one level of nesting is allowed.');
            }
        }

        $counters = [];
        foreach ($data['order'] as $row) {
            $key = $row['parent_id'] ?? 'root';
            $pos = $counters[$key] = ($counters[$key] ?? -1) + 1;
            $tasks[$row['id']]->update(['parent_id' => $row['parent_id'], 'position' => $pos]);
        }

        $this->changed();

        return back();
    }

    public function updateTask(Request $request, Task $task): RedirectResponse
    {
        // Only the Tasks module's own; project and event to-dos go through their modules.
        abort_unless($task->editableBy($request->user()), 403);

        $actor = $request->user();
        $wasDone = $task->done;

        // Empty body => a plain check/uncheck toggle. A body carrying only a module's own field (e.g. `important`) must
        // NOT be mistaken for a toggle: it falls through to the edit branch, which leaves the core fields alone, and the
        // `task.saved` hook hands the field to the owning module.
        if (count($request->all()) === 0) {
            $task->update(['done' => ! $task->done]);
        } else {
            $data = $request->validate([
                'title' => ['sometimes', 'string', 'max:255'],
                'note' => ['sometimes', 'nullable', 'string', 'max:255'],
                'due_date' => ['sometimes', 'nullable', 'date'],
                'assigned_to' => ['sometimes', 'nullable', 'integer'],
                'done' => ['sometimes', 'boolean'],
                // Move it, with its sub-tasks: to another list this person can edit, or off every list (null).
                'list_id' => ['sometimes', 'nullable', 'integer'],
            ]);
            if (array_key_exists('list_id', $data) && $data['list_id'] !== $task->task_list_id) {
                abort_if($task->parent_id !== null, 422, 'A sub-task stays with its task.');
                $task->moveTo($this->targetList($request));
            }
            unset($data['list_id']);
            $before = $task->assigned_to;
            $task->update($data);
            // Ping the new assignee only on a genuine (re)assignment.
            if (array_key_exists('assigned_to', $data) && $data['assigned_to'] && $data['assigned_to'] !== $before) {
                Notify::push(User::whereKey($data['assigned_to'])->get(), 'tasks', $actor->id, 'Assigned to you', "{$actor->name} assigned you: {$task->title}", $task->path());
            }
        }
        if ($task->done && ! $wasDone) {
            $task->notifyPeople($actor, 'Task done', "{$actor->name} completed: {$task->title}");
        }

        // Behavior hook `task.saved`: a module persists its own per-task data from the request
        // (e.g. an `important` flag). No-op with no listener.
        $this->hooks->fire('task.saved', $task, $request);
        $this->changed();

        return back();
    }

    public function destroyTask(Request $request, Task $task): RedirectResponse
    {
        abort_unless($task->editableBy($request->user()), 403);
        $task->delete(); // cascades to sub-tasks

        $task->notifyPeople($request->user(), $task->list?->name ?? 'Tasks', "{$request->user()->name} deleted: {$task->title}");
        $this->changed();

        return back();
    }
}
