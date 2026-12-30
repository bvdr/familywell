<?php

namespace Modules\Tasks;

use App\Models\User;
use App\Support\TypeSafe;

/**
 * "Suggest a list with AI" (design qzQcv): which of this person's lists a new task most likely belongs on. Asked when
 * the list picker opens, so it never slows an add down. Where the AI isn't set up, the list whose tasks share a word
 * with the title stands in (TaskList::similarTo).
 */
class ListGuesser
{
    public static function guess(User $user, string $title): ?int
    {
        if (! TaskSetting::current()->ai_list) {
            return null;
        }
        if (! TypeSafe::configured()) {
            return TaskList::similarTo($user, $title, null)['value'] ?? null;
        }
        $lists = TaskList::editableBy($user->id)->whereNull('archived_at')->latest('id')->limit(20)->pluck('name', 'id');
        if ($lists->isEmpty()) {
            return null;
        }
        $criteria = $lists->mapWithKeys(fn ($name, $id) => ["list_{$id}" => $name])->all() + ['none' => 'None of the lists above clearly fit'];
        $answer = TypeSafe::ask(['task' => $title], ['list' => [
            'type' => 'choice', 'instructions' => 'On which of the family\'s to-do lists does `task` belong?', 'criteria' => $criteria,
        ]], 'task_list_guess')['list'] ?? [];
        $choice = $answer['choice'] ?? 'none';
        // Unsure = no suggestion: the pick has to beat 0.6, like the spending categories.
        if ($choice === 'none' || ! isset($criteria[$choice]) || (float) ($answer['probabilities'][$choice] ?? 0) < 0.6) {
            return null;
        }

        return (int) substr($choice, 5);
    }
}
