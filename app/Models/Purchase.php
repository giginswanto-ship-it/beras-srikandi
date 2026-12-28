<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Purchase extends Model
{
    protected $table = 'purchases';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'rice_id', 'rice_name', 'supplier_name',
        'bags', 'kg_per_bag', 'liters_per_kg', 'liters_per_bag', 'added_liters',
        'price_per_bag', 'cost_per_liter', 'total_buy', 'payment_source',
        'payment_source_label', 'paid_from_cash', 'linked_cash_out_id',
    ];

    protected $casts = [
        'bags' => 'float',
        'kg_per_bag' => 'float',
        'liters_per_kg' => 'float',
        'liters_per_bag' => 'float',
        'added_liters' => 'float',
        'price_per_bag' => 'integer',
        'cost_per_liter' => 'integer',
        'total_buy' => 'integer',
        'paid_from_cash' => 'boolean',
    ];

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'riceId' => $this->rice_id,
            'riceName' => $this->rice_name,
            'supplierName' => (string) ($this->supplier_name ?? ''),
            'bags' => round((float) $this->bags, 2),
            'kgPerBag' => round((float) $this->kg_per_bag, 2),
            'litersPerKg' => round((float) $this->liters_per_kg, 2),
            'litersPerBag' => round((float) $this->liters_per_bag, 2),
            'addedLiters' => round((float) $this->added_liters, 2),
            'pricePerBag' => (int) $this->price_per_bag,
            'costPerLiter' => (int) $this->cost_per_liter,
            'totalBuy' => (int) $this->total_buy,
            'paymentSource' => $this->payment_source,
            'paymentSourceLabel' => (string) ($this->payment_source_label ?? ''),
            'paidFromCash' => (bool) $this->paid_from_cash,
            'linkedCashOutId' => $this->linked_cash_out_id,
        ];
    }
}
