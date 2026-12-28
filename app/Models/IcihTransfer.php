<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class IcihTransfer extends Model
{
    protected $table = 'icih_transfers';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'rice_id', 'rice_name', 'bags', 'kg_per_bag',
        'note', 'cashier_name', 'stock_girang_after', 'stock_icih_after',
    ];

    protected $casts = [
        'bags' => 'float',
        'kg_per_bag' => 'float',
        'stock_girang_after' => 'float',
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
            'kgPerBag' => round((float) $this->kg_per_bag, 2),
            'note' => (string) ($this->note ?? ''),
            'cashierName' => (string) ($this->cashier_name ?? ''),
            'stockGirangAfter' => round((float) $this->stock_girang_after, 2),
            'stockIcihAfter' => round((float) $this->stock_icih_after, 2),
        ];
    }
}
