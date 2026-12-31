<?php

namespace Modules\Tasks;

use App\Models\Family;
use App\Models\User;
use App\Support\Modules\Hooks;
use App\Support\Sharing\ShareAccess;
use App\Support\Tenancy\BelongsToFamily;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Trash\CascadesTrash;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Collection;
use Modules\Notifications\Notify;

/**
 * A to-do. Its home is one of three: a list (task_list_id), nothing but the family (`standalone`, the Tasks page), or a
 * project / calendar event (neither, linked from that module, which owns its rules). visibleTo() is "the ones in Tasks".
 */
class Task extends Model
{
    use BelongsToFamily;

    // Deleting a task goes to the 30-day trash with its sub-tasks; restoring one brings back its trashed
    // parent task / list first (see CascadesTrash).
    use CascadesTrash, SoftDeletes;

    protected array $trashChildren = ['childTasks'];

    protected array $trashParents = ['list', 'parent'];

    protected $table = 'tasks_tasks';

    protected $fillable = ['task_list_id', 'standalone', 'parent_id', 'title', 'note', 'done', 'due_date', 'assigned_to', 'position', 'created_by'];

    protected $casts = ['done' => 'boolean', 'standalone' => 'boolean', 'due_date' => 'date', 'reminded_on' => 'date', 'done_at' => 'datetime'];

    protected static function booted(): void
    {
        // Moved to another day: remind again on the new one.
        static::updating(function (Task $task) {
            if ($task->isDirty('due_date')) {
                $task->reminded_on = null;
            }
        });
        // Who ticked it and when (a list's "last: Mow lawn, by David"); unticking clears both.
        static::saving(function (Task $task) {
            if ($task->isDirty('done')) {
                $task->done_at = $task->done ? now() : null;
                $task->done_by = $task->done ? auth()->id() : null;
            }
        });
        // Any change to a task touches its list: the overview's cards sort by it and say who and when. A plain
        // UPDATE, so the list's own updated_at (and its events) stay out of it.
        $touch = function (Task $task) {
            if ($task->task_list_id) {
                TaskList::withoutGlobalScopes()->whereKey($task->task_list_id)->update(['touched_at' => now(), 'touched_by' => auth()->id() ?? $task->created_by]);
            }
        };
        static::saved($touch);
        static::deleted($touch);
    }

    /** The to-dos of the Tasks module $userId can see: on a list they can see, or on no list (the whole family's). */
    public function scopeVisibleTo(Builder $query, int $userId): Builder
    {
        return $query->where(fn (Builder $q) => $q->where('tasks_tasks.standalone', true)
            ->orWhereHas('list', fn (Builder $l) => $l->visibleTo($userId)));
    }

    /** Whose it is in People and on a person's page: its own person, or for a sub-task nobody was put on, its task's. */
    public function scopeWithPerson(Builder $query): Builder
    {
        return $query->leftJoin('tasks_tasks as parent', 'parent.id', '=', 'tasks_tasks.parent_id');
    }

    public const PERSON = 'coalesce(tasks_tasks.assigned_to, parent.assigned_to)';

    /** Without the archived lists' to-dos: those stay out of Tasks, Lists and People (yWIqm). */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->where('tasks_tasks.standalone', true)
            ->orWhereHas('list', fn (Builder $l) => $l->whereNull('archived_at')));
    }

    /**
     * Whether $user may change this to-do: an editor of its list, or anyone in the family for a standalone one. Project
     * and event to-dos are a no: their modules decide. The family check is explicit because route binding runs before
     * the family scope is on.
     */
    public function editableBy(User $user): bool
    {
        if ((int) $this->family_id !== (int) CurrentFamily::id()) {
            return false;
        }

        return $this->standalone || ($this->list && app(ShareAccess::class)->canEdit($user, $this->list));
    }

    /** Where this to-do is looked at: its list, or the Tasks tab. */
    public function path(): string
    {
        return $this->task_list_id ? "/m/tasks/lists/{$this->task_list_id}" : '/m/tasks';
    }

    /** Everyone who can see it. */
    public function people(): Collection
    {
        return $this->list ? Notify::accessibleUsers($this->list) : (Family::find($this->family_id)?->members ?? collect());
    }

    /**
     * Push to the people this concerns: its list's, or for a standalone one whoever it's for (the family when that's
     * anyone). A plain to-do somebody keeps for themselves shouldn't buzz the whole house.
     */
    public function notifyPeople(User $actor, string $title, string $body): void
    {
        Notify::push($this->standalone && $this->assignee ? [$this->assignee] : $this->people(), 'tasks', $actor->id, $title, $body, $this->path());
    }

    /** Put it (and its sub-tasks) on $list, or on none. */
    public function moveTo(?TaskList $list): void
    {
        $home = ['task_list_id' => $list?->id, 'standalone' => $list === null];
        static::where('parent_id', $this->id)->update($home);
        $this->update($home);
        $this->unsetRelation('list');
    }

    /** The open to-do on $list (null: among the ones on no list) that reads the same as $title, if any. */
    public static function activeDuplicate(?TaskList $list, string $title): ?self
    {
        // Compared in PHP: databases disagree on lower() beyond ASCII. ponytail: loads the open titles, tens of rows.
        $key = fn (string $s) => mb_strtolower(trim(preg_replace('/\s+/u', ' ', $s) ?? $s, " \t\n.,!?"));

        return static::query()->where('done', false)
            ->when($list, fn (Builder $q) => $q->where('task_list_id', $list->id), fn (Builder $q) => $q->where('standalone', true))
            ->get(['id', 'title'])->first(fn (self $t) => $key($t->title) === $key($title));
    }

    /**
     * What every Tasks page draws a row from. Add-ons add their own keys through `task.serialize` (important,
     * recurrence); `task.serializing` hands them all the ids first, so each can read its table once, not once per row.
     *
     * @param  Collection<int, Task>  $tasks
     */
    public static function rows(Collection $tasks): Collection
    {
        $hooks = app(Hooks::class);
        $hooks->fire('task.serializing', $tasks->modelKeys());

        return $tasks->map(fn (self $t) => $hooks->filter('task.serialize', [
            'id' => $t->id,
            'parentId' => $t->parent_id,
            'title' => $t->title,
            'note' => $t->note,
            'done' => $t->done,
            'dueDate' => $t->due_date?->toDateString(),
            'assignedTo' => $t->assigned_to,
            'listId' => $t->task_list_id,
            'listName' => $t->list?->name,
            'createdBy' => $t->created_by,
            'createdAt' => $t->created_at?->toDateString(),
        ], $t))->values();
    }

    public function list(): BelongsTo
    {
        return $this->belongsTo(TaskList::class, 'task_list_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'parent_id');
    }

    // One level only: sub-tasks never have sub-tasks of their own (enforced when creating).
    public function subtasks(): HasMany
    {
        return $this->hasMany(Task::class, 'parent_id')->orderBy('position')->orderBy('id');
    }

    // Same as subtasks() minus the ordering: the trash cascade UPDATEs through it and Postgres UPDATE has no ORDER BY.
    public function childTasks(): HasMany
    {
        return $this->hasMany(Task::class, 'parent_id');
    }

    public function doneBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'done_by');
    }

    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }
}
