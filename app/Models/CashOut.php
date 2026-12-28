<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CashOut extends Model
{
    protected $table = 'cash_outs';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = [
        'id', 'date', 'timestamp', 'category', 'affects_profit', 'amount', 'note',
        'cashier_name', 'updated_by', 'linked_purchase_id', 'approval_request_id', 'approved_by',
    ];

    protected $casts = [
        'affects_profit' => 'boolean',
        'amount' => 'integer',
    ];

    public function toApiArray(): array
    {
        $arr = [
            'id' => $this->id,
            'date' => $this->date,
            'timestamp' => $this->timestamp,
            'category' => $this->category,
            'affectsProfit' => (bool) $this->affects_profit,
            'amount' => (int) $this->amount,
            'note' => $this->note,
            'cashierName' => (string) ($this->cashier_name ?? ''),
        ];
        if ($this->updated_by) {
            $arr['updatedBy'] = $this->updated_by;
        }
        if ($this->linked_purchase_id) {
            $arr['linkedPurchaseId'] = $this->linked_purchase_id;
        }
        if ($this->approval_request_id) {
            $arr['approvalRequestId'] = $this->approval_request_id;
        }
        if ($this->approved_by) {
            $arr['approvedBy'] = $this->approved_by;
        }
        return $arr;
    }
}
