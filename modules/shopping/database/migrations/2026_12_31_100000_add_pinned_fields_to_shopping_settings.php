<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Pinned fields (design S3d): which fields New item shows up front; the rest wait under More details.
// null = never changed, so the default can still change for those families (ShoppingSetting::pinnedFields).
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('shopping_settings', 'pinned_fields')) {
            Schema::table('shopping_settings', fn (Blueprint $table) => $table->json('pinned_fields')->nullable());
        }
    }

    public function down(): void
    {
        Schema::table('shopping_settings', fn (Blueprint $table) => $table->dropColumn('pinned_fields'));
    }
};
