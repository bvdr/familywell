<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Tasks rework (design B299A, 2026-12-30).
// tasks_tasks.standalone: a to-do on no list ("No list or date needed"). It needs its own flag because "no list" already
// meant "belongs to a project or a calendar event": those keep standalone = false and stay out of Tasks.
// tasks_tasks.reminded_on: the day its due-day reminder went out, so a re-run never repeats it.
// tasks_lists.sort / clean_after_days: the list's own choices in Edit list; null = the family's default (0 = never clean).
// tasks_settings: one row per family (TaskSetting). Guarded so a half-run can resume.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('tasks_tasks', 'standalone')) {
            Schema::table('tasks_tasks', fn (Blueprint $table) => $table->boolean('standalone')->default(false));
        }
        if (! Schema::hasColumn('tasks_tasks', 'reminded_on')) {
            Schema::table('tasks_tasks', fn (Blueprint $table) => $table->date('reminded_on')->nullable());
        }
        if (! Schema::hasColumn('tasks_lists', 'sort')) {
            Schema::table('tasks_lists', fn (Blueprint $table) => $table->string('sort', 10)->nullable());
        }
        if (! Schema::hasColumn('tasks_lists', 'clean_after_days')) {
            Schema::table('tasks_lists', fn (Blueprint $table) => $table->unsignedSmallInteger('clean_after_days')->nullable());
        }
        if (! Schema::hasTable('tasks_settings')) {
            Schema::create('tasks_settings', function (Blueprint $table) {
                $table->id();
                $table->foreignId('family_id')->unique()->constrained()->cascadeOnDelete();
                $table->string('visibility', 10)->default('family');
                $table->string('sort', 10)->default('date');
                $table->boolean('ai_list')->default(true);
                $table->boolean('warn_duplicates')->default(true);
                $table->boolean('remind')->default(true);
                $table->boolean('hide_done')->default(true);
                $table->boolean('auto_clean')->default(true);
                $table->unsignedSmallInteger('clean_after_days')->default(7);
                $table->timestamps();
            });
        }
        // Clean-up is on by default, but a family that already has done tasks never agreed to lose them: the first night
        // would move all of them to Recently deleted, and 30 days later they'd be gone. It starts off for those families.
        DB::table('tasks_tasks')->where('done', true)->distinct()->pluck('family_id')->chunk(500)->each(
            fn ($ids) => DB::table('tasks_settings')->insertOrIgnore($ids->map(fn ($id) => [
                'family_id' => $id, 'auto_clean' => false, 'created_at' => now(), 'updated_at' => now(),
            ])->values()->all()),
        );
    }

    public function down(): void
    {
        Schema::dropIfExists('tasks_settings');
        Schema::table('tasks_lists', fn (Blueprint $table) => $table->dropColumn(['sort', 'clean_after_days']));
        Schema::table('tasks_tasks', fn (Blueprint $table) => $table->dropColumn(['standalone', 'reminded_on']));
    }
};
