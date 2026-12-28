<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DailyCashOpening extends Model
{
    protected $table = 'daily_cash_openings';
    protected $primaryKey = 'date';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = ['date', 'amount'];

    protected $casts = [
        'amount' => 'integer',
    ];
}
