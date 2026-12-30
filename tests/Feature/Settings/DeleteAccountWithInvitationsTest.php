<?php

use App\Models\Family;
use App\Models\FamilyInvitation;
use App\Models\User;
use Illuminate\Support\Facades\Schema;

// 2026-12-30: account deletion failed for anyone who had an invitation in their name.
test('a family owner with a pending invitation can be deleted', function () {
    $owner = User::factory()->create();
    $family = Family::factory()->create(['owner_id' => $owner->id]);
    $family->invitations()->create(['email' => 'guest@example.com', 'role' => 'member', 'invited_by' => $owner->id]);

    $owner->delete();

    expect(User::find($owner->id))->toBeNull()
        ->and(FamilyInvitation::count())->toBe(0);
});

test('an admin who invited someone can be deleted without touching the family', function () {
    $family = Family::factory()->create();
    $admin = User::factory()->create();
    $family->members()->attach($admin, ['role' => 'admin']);
    $family->invitations()->create(['email' => 'guest@example.com', 'role' => 'member', 'invited_by' => $admin->id]);

    $admin->delete();

    expect(User::find($admin->id))->toBeNull()
        ->and(Family::find($family->id))->not->toBeNull()
        ->and(FamilyInvitation::count())->toBe(0);
});

// The order Postgres checks foreign keys in isn't SQLite's, so also guard the rule itself: every foreign key to
// users must say what happens on delete, or it blocks account deletion.
test('no foreign key to users blocks deleting an account', function () {
    $blocking = collect(Schema::getTables())
        ->flatMap(fn ($table) => collect(Schema::getForeignKeys($table['name']))
            ->filter(fn ($fk) => $fk['foreign_table'] === 'users' && ! in_array($fk['on_delete'], ['cascade', 'set null'], true))
            ->map(fn ($fk) => $table['name'].'.'.implode(',', $fk['columns'])));

    expect($blocking->values()->all())->toBe([]);
});
