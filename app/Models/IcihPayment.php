<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class IcihPayment extends Model
{
    protected $table = 'icih_payments';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'rice_id', 'rice_name', 'bags', 'cost_per_bag',
        'spread_per_bag', 'price_per_bag', 'total_omzet', 'total_cost', 'total_spread',
        'payment_method', 'note', 'cashier_name', 'linked_sale_id', 'stock_icih_after',
    ];

    protected $casts = [
        'bags' => 'float',
        'cost_per_bag' => 'integer',
        'spread_per_bag' => 'integer',
        'price_per_bag' => 'integer',
        'total_omzet' => 'integer',
        'total_cost' => 'integer',
        'total_spread' => 'integer',
        'stock_icih_after' => 'float',
    ];

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'riceId' => $this->rice_id,
            'riceName' => $this->rice_name,
            'bags' => round((float) $this->bags, 2),
            'costPerBag' => (int) $this->cost_per_bag,
            'spreadPerBag' => (int) $this->spread_per_bag,
            'pricePerBag' => (int) $this->price_per_bag,
            'totalOmzet' => (int) $this->total_omzet,
            'totalCost' => (int) $this->total_cost,
            'totalSpread' => (int) $this->total_spread,
            'paymentMethod' => $this->payment_method ?: 'tunai',
            'note' => (string) ($this->note ?? ''),
            'cashierName' => (string) ($this->cashier_name ?? ''),
            'linkedSaleId' => $this->linked_sale_id,
            'stockIcihAfter' => round((float) $this->stock_icih_after, 2),
        ];
    }
}
