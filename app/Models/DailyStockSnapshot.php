<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DailyStockSnapshot extends Model
{
    protected $table = 'daily_stock_snapshots';
    protected $primaryKey = 'date';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = ['date', 'snapshot'];

    protected $casts = [
        'snapshot' => 'array',
    ];
}
