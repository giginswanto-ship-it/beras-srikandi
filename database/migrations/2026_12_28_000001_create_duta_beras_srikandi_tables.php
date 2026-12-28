<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('app_settings', function (Blueprint $table) {
            $table->string('key', 100)->primary();
            $table->text('value')->nullable();
            $table->timestamps();
        });

        Schema::create('app_users', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('username', 80)->unique();
            $table->string('role', 20)->default('kasir')->index(); // 'owner' | 'kasir'
            $table->string('label', 120)->default('Kasir');
            $table->string('password_hash', 128);
            $table->timestamps();
        });

        Schema::create('rice_types', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('name', 150);
            $table->decimal('kg_per_bag', 10, 2)->default(25.00);
            $table->decimal('liters_per_kg', 10, 2)->default(1.25);
            $table->decimal('liters_per_bag', 10, 2)->default(31.25);
            $table->bigInteger('cost_per_bag')->default(0);
            $table->bigInteger('sell_per_bag')->default(0);
            $table->bigInteger('sell_per_liter')->default(0);
            $table->decimal('stock_bags', 12, 2)->default(0);
            $table->decimal('stock_bags_icih', 12, 2)->default(0);
            $table->timestamps();
        });

        Schema::create('retail_tiers', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('name', 150);
            $table->bigInteger('price_per_liter')->default(0)->index();
            $table->bigInteger('avg_cost_per_liter')->default(0);
            $table->decimal('stock_liters', 12, 2)->default(0);
            $table->decimal('stock_cost_value', 16, 2)->default(0);
            $table->string('mix_notes', 255)->default('');
            $table->timestamps();
        });

        Schema::create('sales', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('source', 40)->nullable()->index(); // null | 'warung_icih'
            $table->string('linked_icih_payment_id', 64)->nullable()->index();
            $table->string('customer_name', 150)->default('');
            $table->string('cashier_name', 80)->default('');
            $table->string('cashier_role', 20)->default('');
            $table->string('payment_method', 20)->default('tunai'); // 'tunai' | 'transfer'
            $table->bigInteger('total')->default(0);
            $table->bigInteger('total_cost')->default(0);
            $table->bigInteger('total_profit')->default(0);
            $table->bigInteger('received')->default(0);
            $table->bigInteger('change_amount')->default(0);
            $table->text('note')->nullable();
            $table->timestamps();
        });

        Schema::create('sale_items', function (Blueprint $table) {
            $table->id();
            $table->string('sale_id', 64)->index();
            $table->string('rice_id', 64)->nullable()->index();
            $table->string('tier_id', 64)->nullable()->index();
            $table->string('rice_name', 180);
            $table->string('mode', 20)->default('liter'); // 'liter' | 'karung'
            $table->decimal('qty', 12, 2)->default(1);
            $table->string('unit', 20)->default('Liter');
            $table->bigInteger('price_per_unit')->default(0);
            $table->bigInteger('cost_per_unit')->default(0);
            $table->bigInteger('subtotal')->default(0);
            $table->bigInteger('total_cost')->default(0);
            $table->bigInteger('profit')->default(0);
            $table->decimal('stock_before', 12, 2)->nullable();
            $table->decimal('stock_after', 12, 2)->nullable();
            $table->decimal('total_retail_before', 12, 2)->nullable();
            $table->decimal('total_retail_after', 12, 2)->nullable();
            $table->decimal('stock_deducted', 12, 2)->nullable();
            $table->json('stock_deductions')->nullable();
            $table->decimal('unfulfilled_liters', 12, 2)->default(0);
            $table->timestamps();

            $table->foreign('sale_id')->references('id')->on('sales')->onDelete('cascade');
        });

        Schema::create('purchases', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('rice_id', 64)->nullable()->index();
            $table->string('rice_name', 150);
            $table->string('supplier_name', 150)->default('');
            $table->decimal('bags', 12, 2)->default(0);
            $table->decimal('kg_per_bag', 10, 2)->default(25.00);
            $table->decimal('liters_per_kg', 10, 2)->default(1.25);
            $table->decimal('liters_per_bag', 10, 2)->default(31.25);
            $table->decimal('added_liters', 12, 2)->default(0);
            $table->bigInteger('price_per_bag')->default(0);
            $table->bigInteger('cost_per_liter')->default(0);
            $table->bigInteger('total_buy')->default(0);
            $table->string('payment_source', 30)->default('owner_bank');
            $table->string('payment_source_label', 150)->default('');
            $table->boolean('paid_from_cash')->default(false);
            $table->string('linked_cash_out_id', 64)->nullable()->index();
            $table->timestamps();
        });

        Schema::create('bag_opens', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('rice_id', 64)->nullable()->index();
            $table->string('rice_name', 150);
            $table->string('tier_id', 64)->nullable()->index();
            $table->string('tier_name', 150)->default('');
            $table->bigInteger('tier_price_per_liter')->default(0);
            $table->decimal('bags', 12, 2)->default(1);
            $table->decimal('kg_per_bag', 10, 2)->default(25.00);
            $table->decimal('liters_per_bag', 10, 2)->default(31.25);
            $table->decimal('added_liters', 12, 2)->default(0);
            $table->bigInteger('added_value')->default(0);
            $table->bigInteger('prev_avg_cost')->default(0);
            $table->bigInteger('new_avg_cost')->default(0);
            $table->text('note')->nullable();
            $table->string('cashier_name', 80)->default('');
            $table->decimal('stock_bags_after', 12, 2)->default(0);
            $table->decimal('stock_liters_after', 12, 2)->default(0);
            $table->string('edited_at', 10)->nullable();
            $table->string('edited_by', 80)->nullable();
            $table->timestamps();
        });

        Schema::create('icih_transfers', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('rice_id', 64)->nullable()->index();
            $table->string('rice_name', 150);
            $table->decimal('bags', 12, 2)->default(1);
            $table->decimal('kg_per_bag', 10, 2)->default(25.00);
            $table->text('note')->nullable();
            $table->string('cashier_name', 80)->default('');
            $table->decimal('stock_girang_after', 12, 2)->default(0);
            $table->decimal('stock_icih_after', 12, 2)->default(0);
            $table->timestamps();
        });

        Schema::create('icih_payments', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('rice_id', 64)->nullable()->index();
            $table->string('rice_name', 150);
            $table->decimal('bags', 12, 2)->default(1);
            $table->bigInteger('cost_per_bag')->default(0);
            $table->bigInteger('spread_per_bag')->default(5000);
            $table->bigInteger('price_per_bag')->default(0);
            $table->bigInteger('total_omzet')->default(0);
            $table->bigInteger('total_cost')->default(0);
            $table->bigInteger('total_spread')->default(0);
            $table->string('payment_method', 20)->default('tunai');
            $table->text('note')->nullable();
            $table->string('cashier_name', 80)->default('');
            $table->string('linked_sale_id', 64)->nullable()->index();
            $table->decimal('stock_icih_after', 12, 2)->default(0);
            $table->timestamps();
        });

        Schema::create('cash_outs', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('category', 40)->default('operasional')->index();
            $table->boolean('affects_profit')->default(true);
            $table->bigInteger('amount')->default(0);
            $table->text('note');
            $table->string('cashier_name', 80)->default('');
            $table->string('updated_by', 80)->nullable();
            $table->string('linked_purchase_id', 64)->nullable()->index();
            $table->string('approval_request_id', 64)->nullable()->index();
            $table->string('approved_by', 80)->nullable();
            $table->timestamps();
        });

        Schema::create('stock_cash_requests', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('date', 10)->index();
            $table->string('timestamp', 10)->default('00:00');
            $table->string('requested_by', 80)->default('');
            $table->string('requested_by_id', 64)->default('')->index();
            $table->bigInteger('amount')->default(0);
            $table->text('note');
            $table->string('status', 20)->default('pending')->index(); // 'pending' | 'approved' | 'rejected' | 'used'
            $table->string('decided_by', 80)->default('');
            $table->string('decided_at', 10)->default('');
            $table->text('decision_note')->nullable();
            $table->string('used_cash_out_id', 64)->nullable();
            $table->string('used_at', 10)->nullable();
            $table->timestamps();
        });

        Schema::create('daily_cash_openings', function (Blueprint $table) {
            $table->string('date', 10)->primary();
            $table->bigInteger('amount')->default(0);
            $table->timestamps();
        });

        Schema::create('daily_stock_snapshots', function (Blueprint $table) {
            $table->string('date', 10)->primary();
            $table->json('snapshot');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('daily_stock_snapshots');
        Schema::dropIfExists('daily_cash_openings');
        Schema::dropIfExists('stock_cash_requests');
        Schema::dropIfExists('cash_outs');
        Schema::dropIfExists('icih_payments');
        Schema::dropIfExists('icih_transfers');
        Schema::dropIfExists('bag_opens');
        Schema::dropIfExists('purchases');
        Schema::dropIfExists('sale_items');
        Schema::dropIfExists('sales');
        Schema::dropIfExists('retail_tiers');
        Schema::dropIfExists('rice_types');
        Schema::dropIfExists('app_users');
        Schema::dropIfExists('app_settings');
    }
};
