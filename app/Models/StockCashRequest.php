<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class StockCashRequest extends Model
{
    protected $table = 'stock_cash_requests';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'requested_by', 'requested_by_id',
        'amount', 'note', 'status', 'decided_by', 'decided_at',
        'decision_note', 'used_cash_out_id', 'used_at',
    ];

    protected $casts = [
        'amount' => 'integer',
    ];

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'requestedBy' => (string) ($this->requested_by ?? ''),
            'requestedById' => (string) ($this->requested_by_id ?? ''),
            'amount' => (int) $this->amount,
            'note' => (string) ($this->note ?? ''),
            'status' => $this->status ?: 'pending',
            'decidedBy' => (string) ($this->decided_by ?? ''),
            'decidedAt' => (string) ($this->decided_at ?? ''),
            'decisionNote' => (string) ($this->decision_note ?? ''),
            'usedCashOutId' => $this->used_cash_out_id,
            'usedAt' => $this->used_at,
        ];
    }
}
