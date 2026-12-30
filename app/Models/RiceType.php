<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RiceType extends Model
{
    protected $table = 'rice_types';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'name', 'kg_per_bag', 'liters_per_kg', 'liters_per_bag',
        'cost_per_bag', 'sell_per_bag', 'sell_per_liter', 'stock_bags', 'stock_bags_icih',
    ];

    protected $casts = [
        'kg_per_bag' => 'float',
        'liters_per_kg' => 'float',
        'liters_per_bag' => 'float',
        'cost_per_bag' => 'integer',
        'sell_per_bag' => 'integer',
        'sell_per_liter' => 'integer',
        'stock_bags' => 'float',
        'stock_bags_icih' => 'float',
    ];

    public function toApiArray(bool $isOwner = true): array
    {
        $kg = max(0.1, round((float) ($this->kg_per_bag ?: 25), 2));
        $litersPerBag = round($kg * 1.25, 2);
        $costPerBag = (int) $this->cost_per_bag;
        $sellPerBag = (int) $this->sell_per_bag;
        return [
            'id' => $this->id,
            'name' => $this->name,
            'kgPerBag' => $kg,
            'litersPerKg' => 1.25,
            'litersPerBag' => $litersPerBag,
            'costPerBag' => $isOwner ? $costPerBag : 0,
            'costPerLiter' => $isOwner && $litersPerBag > 0 ? (int) round($costPerBag / $litersPerBag) : 0,
            'costPerKg' => $isOwner && $kg > 0 ? (int) round($costPerBag / $kg) : 0,
            'sellPerBag' => $sellPerBag,
            'sellPerLiter' => (int) $this->sell_per_liter,
            'sellPerLiterAuto' => $litersPerBag > 0 ? (int) round($sellPerBag / $litersPerBag) : 0,
            'sellPerKgAuto' => $kg > 0 ? (int) round($sellPerBag / $kg) : 0,
            'stockBags' => max(0, round((float) $this->stock_bags, 2)),
            'stockBagsIcih' => max(0, round((float) $this->stock_bags_icih, 2)),
        ];
    }
}
