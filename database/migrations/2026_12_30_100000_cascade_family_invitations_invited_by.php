<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Deleting an account 500'd ("Foreign key violation ... family_invitations_invited_by_foreign") for anyone with an
// invitation in their name. That is nearly every family owner: onboarding creates the family's join link, which is
// an invitation row. invited_by was the only foreign key to users without a delete rule, and Postgres checks it
// before the families -> family_invitations cascade has removed the row, so owning the family didn't help.
//
// Cascade, not null: an invitation from a deleted account shouldn't keep letting people in, the invite page and
// email show the inviter's name, and a family's join link is recreated the next time it's shown.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('family_invitations', function (Blueprint $table) {
            $table->dropForeign(['invited_by']);
            $table->foreign('invited_by')->references('id')->on('users')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('family_invitations', function (Blueprint $table) {
            $table->dropForeign(['invited_by']);
            $table->foreign('invited_by')->references('id')->on('users');
        });
    }
};
