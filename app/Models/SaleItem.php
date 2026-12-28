<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SaleItem extends Model
{
    protected $table = 'sale_items';
    protected $fillable = [
        'sale_id', 'rice_id', 'tier_id', 'rice_name', 'mode', 'qty', 'unit',
        'price_per_unit', 'cost_per_unit', 'subtotal', 'total_cost', 'profit',
        'stock_before', 'stock_after', 'total_retail_before', 'total_retail_after',
        'stock_deducted', 'stock_deductions', 'unfulfilled_liters',
    ];

    protected $casts = [
        'qty' => 'float',
        'price_per_unit' => 'integer',
        'cost_per_unit' => 'integer',
        'subtotal' => 'integer',
        'total_cost' => 'integer',
        'profit' => 'integer',
        'stock_before' => 'float',
        'stock_after' => 'float',
        'total_retail_before' => 'float',
        'total_retail_after' => 'float',
        'stock_deducted' => 'float',
        'stock_deductions' => 'array',
        'unfulfilled_liters' => 'float',
    ];

    public function toApiArray(bool $isOwner = true): array
    {
        return [
            'riceId' => $this->rice_id,
            'tierId' => $this->tier_id,
            'riceName' => $this->rice_name,
            'mode' => $this->mode,
            'qty' => round((float) $this->qty, 2),
            'unit' => $this->unit,
            'pricePerUnit' => (int) $this->price_per_unit,
            'costPerUnit' => $isOwner ? (int) $this->cost_per_unit : 0,
            'subtotal' => (int) $this->subtotal,
            'totalCost' => $isOwner ? (int) $this->total_cost : 0,
            'profit' => $isOwner ? (int) $this->profit : 0,
            'stockBefore' => $this->stock_before !== null ? round((float) $this->stock_before, 2) : null,
            'stockAfter' => $this->stock_after !== null ? round((float) $this->stock_after, 2) : null,
            'totalRetailBefore' => $this->total_retail_before !== null ? round((float) $this->total_retail_before, 2) : null,
            'totalRetailAfter' => $this->total_retail_after !== null ? round((float) $this->total_retail_after, 2) : null,
            'stockDeducted' => $this->stock_deducted !== null ? round((float) $this->stock_deducted, 2) : null,
            'stockDeductions' => $this->stock_deductions ?? [],
            'unfulfilledLiters' => round((float) ($this->unfulfilled_liters ?? 0), 2),
        ];
    }
}
