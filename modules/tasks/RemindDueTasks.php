<?php

namespace Modules\Tasks;

use App\Models\Family;
use App\Models\User;
use App\Support\Modules\ModuleRegistry;
use App\Support\Tenancy\CurrentFamily;
use App\Support\Translations;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Modules\Notifications\Notify;

/**
 * "Remind on the due day" (design qzQcv): one push in the morning with what's due today, to whoever each task is for;
 * one nobody has taken reminds everyone who can see it. Hourly, one time zone at a time, once the family's own clock
 * has reached SEND_FROM_HOUR (like birthdays:notify). `reminded_on` makes it safe to run again.
 */
class RemindDueTasks extends Command
{
    public const SEND_FROM_HOUR = 8;

    protected $signature = 'tasks:remind';

    protected $description = 'Push each person the tasks due today (in the family\'s time zone).';

    public function handle(ModuleRegistry $modules): int
    {
        $prior = CurrentFamily::id();
        $sent = 0;
        try {
            // null = no zone picked yet: those families live on the app zone (FamilyClock::zone).
            foreach (Family::query()->distinct()->pluck('timezone') as $zone) {
                $local = now($zone ?? config('app.timezone'));
                if ($local->hour < self::SEND_FROM_HOUR) {
                    continue; // too early there; a later run catches it
                }
                $today = $local->toDateString();
                $tasks = Task::withoutGlobalScope('family')->where('done', false)->whereDate('due_date', $today)
                    ->where(fn ($q) => $q->whereNull('reminded_on')->orWhereDate('reminded_on', '<', $today))
                    ->where(fn ($q) => $q->where('standalone', true)
                        ->orWhereHas('list', fn ($l) => $l->withoutGlobalScope('family')->whereNull('archived_at')))
                    ->whereIn('family_id', Family::query()->where('timezone', $zone)->select('id')) // where(col, null) = IS NULL
                    ->with(['assignee', 'list' => fn ($q) => $q->withoutGlobalScope('family')->with(['shares', 'shareSetting'])])
                    ->orderBy('id')->get();
                foreach ($tasks->groupBy('family_id') as $familyId => $rows) {
                    if ($modules->isEnabled('tasks', (int) $familyId) && TaskSetting::current((int) $familyId)->remind) {
                        CurrentFamily::set((int) $familyId);
                        $sent += $this->remind($rows);
                    }
                    // Stamped either way: switching reminders on at noon must not send the morning's.
                    Task::withoutGlobalScopes()->whereKey($rows->modelKeys())->update(['reminded_on' => $today]);
                }
            }
        } finally {
            $prior !== null ? CurrentFamily::set($prior) : CurrentFamily::forget();
        }
        $this->info("Tasks: {$sent} reminder(s) sent.");

        return self::SUCCESS;
    }

    /** One push per person, however many are due. @param  Collection<int, Task>  $tasks  of one family */
    private function remind(Collection $tasks): int
    {
        $per = [];
        foreach ($tasks as $task) {
            foreach ($task->assignee ? [$task->assignee] : $task->people() as $user) {
                $per[$user->id] ??= ['user' => $user, 'tasks' => []];
                $per[$user->id]['tasks'][] = $task;
            }
        }
        foreach ($per as ['user' => $user, 'tasks' => $due]) {
            /** @var User $user */
            $n = count($due);
            $title = str_replace(':count', (string) $n, Translations::get($n === 1 ? 'tasks.due_today_one' : 'tasks.due_today_other', $user->locale ?? 'en'));
            Notify::push([$user], 'tasks', null, $title, implode(', ', array_map(fn (Task $t) => $t->title, $due)), $n === 1 ? $due[0]->path() : '/m/tasks');
        }

        return count($per);
    }
}
