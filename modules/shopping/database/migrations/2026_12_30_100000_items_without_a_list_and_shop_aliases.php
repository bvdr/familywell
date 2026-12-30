<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Shopping rework (design XpODZ, 2026-12-30): an item no longer needs a list ("No list needed; the item goes straight
// into Shopping"), so shopping_list_id becomes nullable. No data changes: every existing item keeps its list.
// Shops: `aliases` = the names of shops merged into this one, so typing the old name still finds it; `logo_path` = a
// logo the family uploaded itself (R2), which wins over the matched brand's. Guarded so a half-run can resume.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shopping_items', function (Blueprint $table) {
            $table->foreignId('shopping_list_id')->nullable()->change();
        });
        if (! Schema::hasColumn('shopping_shops', 'aliases')) {
            Schema::table('shopping_shops', fn (Blueprint $table) => $table->json('aliases')->nullable());
        }
        if (! Schema::hasColumn('shopping_shops', 'logo_path')) {
            Schema::table('shopping_shops', fn (Blueprint $table) => $table->string('logo_path')->nullable());
        }
    }

    public function down(): void
    {
        // shopping_list_id stays nullable: items without a list would have nowhere to go.
        Schema::table('shopping_shops', fn (Blueprint $table) => $table->dropColumn(['aliases', 'logo_path']));
    }
};
