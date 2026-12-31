<?php

namespace Modules\Tasks;

use App\Support\Modules\Hooks;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Builder;

/**
 * Auto-clean (design qzQcv): done tasks leave N days after they were ticked, into Recently deleted (30 days). N is the
 * list's own clean_after_days (0 = never), else the family's setting. Daily. Left alone:
 *  - archived lists ("nothing in them is cleaned up") and project / event to-dos (not in Tasks);
 *  - a task with a sub-task still open, and sub-tasks themselves: they go with their parent;
 *  - whatever an add-on still needs: `task.clean` narrows the query (a repeating task waits, done, for its next date).
 */
class CleanDoneTasks extends Command
{
    protected $signature = 'tasks:clean-done';

    protected $description = 'Move done tasks past their list\'s clean-up time to Recently deleted';

    public function handle(Hooks $hooks): int
    {
        $settings = TaskSetting::withoutGlobalScopes()->get()->keyBy('family_id');
        $days = fn (int $familyId): int => ($settings[$familyId] ?? new TaskSetting)->cleanDays();
        $moved = 0;
        $clean = function (Builder $tasks, int $days) use ($hooks, &$moved) {
            if ($days < 1) {
                return;
            }
            $tasks->whereNull('parent_id')->where('done', true)->where('done_at', '<', now()->subDays($days))
                ->whereDoesntHave('childTasks', fn (Builder $q) => $q->withoutGlobalScope('family')->where('done', false));
            // Through the model, so sub-tasks go along and a restore works. eachById: deleting while paging by offset
            // would skip rows. Only the family scope is off (no active family here); the trash scope stays.
            $hooks->filter('task.clean', $tasks)->eachById(function (Task $task) use (&$moved) {
                $task->delete();
                $moved++;
            });
        };
        $all = fn () => Task::withoutGlobalScope('family');
        foreach (TaskList::withoutGlobalScope('family')->whereNull('archived_at')->get(['id', 'family_id', 'clean_after_days']) as $list) {
            $clean($all()->where('task_list_id', $list->id), $list->clean_after_days ?? $days($list->family_id));
        }
        foreach ($all()->where('standalone', true)->where('done', true)->distinct()->pluck('family_id') as $familyId) {
            $clean($all()->where('standalone', true)->where('family_id', $familyId), $days((int) $familyId));
        }
        $this->info("Moved {$moved} done tasks to Recently deleted.");

        return self::SUCCESS;
    }
}
