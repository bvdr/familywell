<?php

namespace Modules\RecurringTodos;

use App\Support\Modules\Hooks;
use App\Support\Modules\ModuleRegistry;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Tenancy\FamilyClock;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\ServiceProvider;
use Modules\RecurringTodos\Console\ResetDueRecurringTodos;
use Modules\Tasks\Task;

/**
 * Makes a task repeat, entirely through the `task` primitive's hooks (no tasks-module edits):
 * - data `task.serialize`  → expose the task's `recurrence` interval to the UI
 * - behavior `task.saved`  → persist the chosen interval + keep next_occurrence in step with the date
 * - a scheduled command    → on each occurrence date, reset the task to "to do" and roll it forward
 *
 * The UI (an interval picker in the editor + a repeat badge on the row) lives in the prebuilt
 * resources/dist/recurring-todos.js. Every listener self-gates on isEnabled (see [[important_todos]]
 * for why that's mandatory).
 */
class RecurringTodosServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->commands([ResetDueRecurringTodos::class]);
    }

    public function boot(Hooks $hooks): void
    {
        // Reset due recurring tasks hourly. The schedule is registered app-wide, but the command only
        // ever touches tasks that have a rule row — which exist only for families that enabled +
        // configured recurrence — so it is naturally a no-op otherwise. Run by the `scheduler` worker.
        $this->callAfterResolving(Schedule::class, function (Schedule $schedule) {
            $schedule->command('recurring-todos:tick')->hourly()->withoutOverlapping();
        });

        // DATA — expose the interval (or null) on each task payload so the editor + row can render it.
        // A page about to list many tasks says so first (`task.serializing`): their rules in one query, not one each.
        $hooks->listen('task.serializing', function (array $ids) {
            if ($this->enabledHere()) {
                request()->attributes->set('recurring_todos.rules', RecurringRule::whereIn('task_id', $ids)->get(['task_id', 'interval', 'count_from'])->keyBy('task_id')->all()
                    + array_fill_keys($ids, null));
            }
        });
        // A repeating task that's done waits for its next date: auto-clean must not throw it (and the repeat) away.
        // Runs in the scheduler with no active family, so no enabledHere(): a rule only exists where someone set one.
        $hooks->listen('task.clean', fn (Builder $query) => $query->whereNotIn('tasks_tasks.id', RecurringRule::query()->select('task_id')));
        $hooks->listen('task.serialize', function (array $payload, Task $task) {
            if (! $this->enabledHere()) {
                return $payload;
            }
            $rules = request()->attributes->get('recurring_todos.rules', []);
            $rule = array_key_exists($task->id, $rules) ? $rules[$task->id] : RecurringRule::where('task_id', $task->id)->first(['interval', 'count_from']);
            $payload['recurrence'] = $rule?->interval;
            $payload['recurrence_from'] = $rule?->count_from ?? 'due';

            return $payload;
        });

        // MCP — offer `recurrence` on the Tasks create/update tools (the tools then fire task.saved with it,
        // which the listener below persists). Self-gated like every listener here.
        $hooks->listen('task.mcp.schema', function (array $props, $schema) {
            if (! $this->enabledHere()) {
                return $props;
            }

            return $props + ['recurrence' => $schema->string()
                ->description('Repeat the task: once done it resets to "to do" on the next occurrence. One of '.implode(', ', RecurringRule::INTERVALS).', or "N:day", "N:week", "N:month" (every N days / weeks / months); "none" stops repeating. Anchored to the due date (today if none).')];
        });

        // BEHAVIOR (save) — persist the chosen recurrence, and keep next_occurrence anchored to the
        // task's due date. A recurring task keeps its stored done state until the scheduler resets it
        // on the next occurrence (that is the whole point of the "stays done until due again" model).
        $hooks->listen('task.saved', function (Task $task, Request $request) {
            if (! $this->enabledHere()) {
                return;
            }

            // "Count next from" (T4): 'due' or 'done'; anything else is ignored.
            $from = in_array($request->input('recurrence_from'), RecurringRule::COUNT_FROM, true) ? $request->input('recurrence_from') : null;

            // The editor sent a recurrence choice: set, change, or clear the rule.
            if ($request->has('recurrence')) {
                $val = (string) $request->input('recurrence');
                if ($val === '' || $val === 'none' || ! RecurringRule::valid($val)) {
                    RecurringRule::where('task_id', $task->id)->delete();

                    return;
                }
                // A repeat needs a date to anchor to; default to today if the task has none yet.
                if (! $task->due_date) {
                    $task->due_date = FamilyClock::today();
                    $task->saveQuietly();
                }
                RecurringRule::updateOrCreate(
                    ['task_id' => $task->id],
                    ['interval' => $val, 'next_occurrence' => RecurringRule::advance($task->due_date, $val)] + ($from ? ['count_from' => $from] : []),
                );

                return;
            }
            if ($from) {
                RecurringRule::where('task_id', $task->id)->update(['count_from' => $from]);
            }

            // Ticked done on a rule counted from when it's done: the next one is one rhythm from today, not from
            // the due date (design T4: "Done late on Nov 2? The next one lands Feb 2, not Jan 19").
            if ($request->boolean('done') && $task->done) {
                $rule = RecurringRule::where('task_id', $task->id)->first();
                if ($rule?->count_from === 'done') {
                    $rule->update(['next_occurrence' => RecurringRule::advance(FamilyClock::date(), $rule->interval)]);

                    return;
                }
            }

            // The due date moved on an already-recurring task → recompute the next occurrence from it.
            if ($request->has('due_date') && $task->due_date) {
                $rule = RecurringRule::where('task_id', $task->id)->first();
                if ($rule) {
                    $rule->update(['next_occurrence' => RecurringRule::advance($task->due_date, $rule->interval)]);
                }
            }
        });
    }

    private function enabledHere(): bool
    {
        $familyId = CurrentFamily::id();

        return $familyId && app(ModuleRegistry::class)->isEnabled('recurring_todos', (int) $familyId);
    }
}
