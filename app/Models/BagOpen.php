<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BagOpen extends Model
{
    protected $table = 'bag_opens';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'rice_id', 'rice_name', 'tier_id', 'tier_name',
        'tier_price_per_liter', 'bags', 'kg_per_bag', 'liters_per_bag', 'added_liters',
        'added_value', 'prev_avg_cost', 'new_avg_cost', 'note', 'cashier_name',
        'stock_bags_after', 'stock_liters_after', 'edited_at', 'edited_by',
    ];

    protected $casts = [
        'tier_price_per_liter' => 'integer',
        'bags' => 'float',
        'kg_per_bag' => 'float',
        'liters_per_bag' => 'float',
        'added_liters' => 'float',
        'added_value' => 'integer',
        'prev_avg_cost' => 'integer',
        'new_avg_cost' => 'integer',
        'stock_bags_after' => 'float',
        'stock_liters_after' => 'float',
    ];

    public function toApiArray(bool $isOwner = true): array
    {
        return [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'riceId' => $this->rice_id,
            'riceName' => $this->rice_name,
            'tierId' => $this->tier_id,
            'tierName' => (string) ($this->tier_name ?? ''),
            'tierPricePerLiter' => (int) $this->tier_price_per_liter,
            'bags' => round((float) $this->bags, 2),
            'kgPerBag' => round((float) $this->kg_per_bag, 2),
            'litersPerBag' => round((float) $this->liters_per_bag, 2),
            'addedLiters' => round((float) $this->added_liters, 2),
            'addedValue' => $isOwner ? (int) $this->added_value : 0,
            'prevAvgCost' => $isOwner ? (int) $this->prev_avg_cost : 0,
            'newAvgCost' => $isOwner ? (int) $this->new_avg_cost : 0,
            'note' => (string) ($this->note ?? ''),
            'cashierName' => (string) ($this->cashier_name ?? ''),
            'stockBagsAfter' => round((float) $this->stock_bags_after, 2),
            'stockLitersAfter' => round((float) $this->stock_liters_after, 2),
            'editedAt' => $this->edited_at,
            'editedBy' => $this->edited_by,
        ];
    }
}
