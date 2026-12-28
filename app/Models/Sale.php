<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Sale extends Model
{
    protected $table = 'sales';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'source', 'linked_icih_payment_id',
        'customer_name', 'cashier_name', 'cashier_role', 'payment_method',
        'total', 'total_cost', 'total_profit', 'received', 'change_amount', 'note',
    ];

    protected $casts = [
        'total' => 'integer',
        'total_cost' => 'integer',
        'total_profit' => 'integer',
        'received' => 'integer',
        'change_amount' => 'integer',
    ];

    public function items(): HasMany
    {
        return $this->hasMany(SaleItem::class, 'sale_id', 'id')->orderBy('id');
    }

    public function toApiArray(bool $isOwner = true): array
    {
        $arr = [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'customerName' => (string) ($this->customer_name ?? ''),
            'cashierName' => (string) ($this->cashier_name ?? ''),
            'cashierRole' => (string) ($this->cashier_role ?? ''),
            'paymentMethod' => $this->payment_method ?: 'tunai',
            'items' => $this->items->map(fn (SaleItem $it) => $it->toApiArray($isOwner))->values()->all(),
            'total' => (int) $this->total,
            'totalCost' => $isOwner ? (int) $this->total_cost : 0,
            'totalProfit' => $isOwner ? (int) $this->total_profit : 0,
            'received' => (int) $this->received,
            'change' => (int) $this->change_amount,
        ];
        if ($this->source) {
            $arr['source'] = $this->source;
        }
        if ($this->linked_icih_payment_id) {
            $arr['linkedIcihPaymentId'] = $this->linked_icih_payment_id;
        }
        if ($this->note !== null && $this->note !== '') {
            $arr['note'] = $this->note;
        }
        return $arr;
    }
}
