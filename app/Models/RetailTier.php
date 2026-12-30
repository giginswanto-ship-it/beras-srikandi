<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RetailTier extends Model
{
    protected $table = 'retail_tiers';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'name', 'price_per_liter', 'avg_cost_per_liter',
        'stock_liters', 'stock_cost_value', 'mix_notes',
    ];

    protected $casts = [
        'price_per_liter' => 'integer',
        'avg_cost_per_liter' => 'integer',
        'stock_liters' => 'float',
        'stock_cost_value' => 'float',
    ];

    public function getExactCostValue(): float
    {
        $liters = max(0, round((float) $this->stock_liters, 2));
        if ($liters <= 0) {
            return 0.0;
        }
        $raw = (float) $this->stock_cost_value;
        if ($raw > 0) {
            return round($raw, 2);
        }
        return round($liters * max(0, (int) $this->avg_cost_per_liter), 2);
    }

    public function toApiArray(bool $isOwner = true): array
    {
        $liters = max(0, round((float) $this->stock_liters, 2));
        $pricePerLiter = (int) $this->price_per_liter;
        $avgCostPerLiter = (int) $this->avg_cost_per_liter;
        return [
            'id' => $this->id,
            'name' => $this->name,
            'pricePerLiter' => $pricePerLiter,
            'pricePerKg' => (int) round($pricePerLiter * 1.25),
            'avgCostPerLiter' => $isOwner ? $avgCostPerLiter : 0,
            'avgCostPerKg' => $isOwner ? (int) round($avgCostPerLiter * 1.25) : 0,
            'stockLiters' => $liters,
            'stockKg' => round($liters / 1.25, 2),
            'stockCostValue' => $isOwner ? $this->getExactCostValue() : 0,
            'mixNotes' => (string) ($this->mix_notes ?? ''),
        ];
    }
}
