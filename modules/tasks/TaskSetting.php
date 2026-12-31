<?php

namespace Modules\Tasks;

use App\Support\Tenancy\BelongsToFamily;
use App\Support\Tenancy\CurrentFamily;
use Illuminate\Database\Eloquent\Model;

// The family's Tasks settings (design qzQcv): what new lists start with (who sees them, sort), the helpers (suggest a
// list, warn about duplicates, remind on the due day) and what happens to done tasks. One row per family.
class TaskSetting extends Model
{
    use BelongsToFamily;

    public const SORTS = ['date', 'az', 'added'];

    public const CLEAN_DAYS = [1, 3, 7, 14, 30];

    protected $table = 'tasks_settings';

    protected $fillable = ['visibility', 'sort', 'ai_list', 'warn_duplicates', 'remind', 'hide_done', 'auto_clean', 'clean_after_days'];

    protected $casts = [
        'ai_list' => 'boolean', 'warn_duplicates' => 'boolean', 'remind' => 'boolean', 'hide_done' => 'boolean',
        'auto_clean' => 'boolean', 'clean_after_days' => 'integer',
    ];

    // Same as the columns' defaults, so a family with no row yet reads the same as a fresh one.
    protected $attributes = [
        'visibility' => 'family', 'sort' => 'date', 'ai_list' => true, 'warn_duplicates' => true, 'remind' => true,
        'hide_done' => true, 'auto_clean' => true, 'clean_after_days' => 7,
    ];

    /** The family's row; not saved until something in it is changed, so reading a page never writes. */
    public static function current(?int $familyId = null): self
    {
        $familyId ??= (int) CurrentFamily::id();

        return static::withoutGlobalScopes()->where('family_id', $familyId)->first()
            ?? (new static)->forceFill(['family_id' => $familyId]);
    }

    /** Days a done task stays before it's cleaned up; 0 = never. */
    public function cleanDays(): int
    {
        return $this->auto_clean ? $this->clean_after_days : 0;
    }
}
