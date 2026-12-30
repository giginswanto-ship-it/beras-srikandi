<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppUser;
use App\Models\CashOut;
use App\Models\DailyCashOpening;
use App\Models\IcihPayment;
use App\Models\RetailTier;
use App\Models\RiceType;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\StockCashRequest;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class TransactionController extends Controller
{
    public function __construct(private readonly InventoryService $inv)
    {
    }

    // ==================== SALES ====================
    public function createSale(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $items = $request->input('items');
        if (!is_array($items) || count($items) === 0) {
            return response()->json(['error' => 'Keranjang penjualan kosong'], 400);
        }

        $result = DB::transaction(function () use ($request, $authUser, $isOwner, $items) {
            $riceTypes = RiceType::orderBy('created_at')->orderBy('id')->get();
            $retailTiers = RetailTier::orderBy('price_per_liter')->orderBy('id')->get();

            $sanitizedItems = [];
            $total = 0;
            $totalCost = 0;
            $totalProfit = 0;

            foreach ($items as $rawItem) {
                if (!is_array($rawItem)) {
                    continue;
                }
                $rawMode = strtolower((string) ($rawItem['mode'] ?? 'liter'));
                $mode = in_array($rawMode, ['karung', 'kg', 'liter'], true) ? $rawMode : 'liter';
                $rawQty = $rawItem['qty'] ?? null;
                if (!is_numeric($rawQty) || (float) $rawQty < 1 || floor((float) $rawQty) != (float) $rawQty) {
                    return [
                        'error' => 'Satuan penjualan terkecil adalah 1 liter/kg/karung (harus bilangan bulat, tidak boleh pecahan)',
                        'status' => 400,
                    ];
                }
                $qty = (int) $rawQty;

                if ($mode === 'karung') {
                    $rice = $this->inv->findMatchingRiceType($riceTypes, $rawItem);
                    if (!$rice) {
                        $lbl = $rawItem['riceName'] ?? $rawItem['riceId'] ?? '-';
                        return ['error' => "Jenis beras karungan \"{$lbl}\" tidak ditemukan di data stok", 'status' => 400];
                    }
                    $pricePerUnit = (int) round((float) ($rawItem['pricePerUnit'] ?? $rice->sell_per_bag));
                    $costPerUnit = (int) $rice->cost_per_bag;
                    $subtotal = (int) round($qty * $pricePerUnit);
                    $itemCost = (int) round($qty * $costPerUnit);
                    $profit = $subtotal - $itemCost;

                    $prevStock = $this->inv->round2((float) $rice->stock_bags);
                    $nextStock = max(0.0, $this->inv->round2($prevStock - $qty));
                    $stockDeducted = $this->inv->round2($prevStock - $nextStock);
                    $rice->stock_bags = $nextStock;
                    $rice->save();

                    $sanitizedItems[] = [
                        'riceId' => $rice->id,
                        'tierId' => null,
                        'riceName' => $rice->name,
                        'mode' => 'karung',
                        'qty' => $qty,
                        'unit' => 'Karung',
                        'pricePerUnit' => $pricePerUnit,
                        'costPerUnit' => $costPerUnit,
                        'subtotal' => $subtotal,
                        'totalCost' => $itemCost,
                        'profit' => $profit,
                        'stockBefore' => $prevStock,
                        'stockAfter' => $nextStock,
                        'totalRetailBefore' => null,
                        'totalRetailAfter' => null,
                        'stockDeducted' => $stockDeducted,
                        'stockDeductions' => [],
                        'unfulfilledLiters' => 0.0,
                    ];
                } else {
                    $tier = $this->inv->findMatchingRetailTier($retailTiers, $rawItem);
                    if (!$tier) {
                        $lbl = $rawItem['riceName'] ?? $rawItem['tierId'] ?? '-';
                        return ['error' => "Kotak beras eceran \"{$lbl}\" tidak ditemukan di data stok", 'status' => 400];
                    }
                    $isKgMode = $mode === 'kg';
                    $defaultPrice = $isKgMode
                        ? (int) round((int) $tier->price_per_liter * InventoryService::DEFAULT_LITERS_PER_KG)
                        : (int) $tier->price_per_liter;
                    $pricePerUnit = (int) round((float) ($rawItem['pricePerUnit'] ?? $defaultPrice));
                    $costPerUnit = $isKgMode
                        ? (int) round((int) $tier->avg_cost_per_liter * InventoryService::DEFAULT_LITERS_PER_KG)
                        : (int) $tier->avg_cost_per_liter;
                    $litersNeeded = $isKgMode
                        ? $this->inv->round2($qty * InventoryService::DEFAULT_LITERS_PER_KG)
                        : (float) $qty;

                    $subtotal = (int) round($qty * $pricePerUnit);
                    $itemCost = (int) round($qty * $costPerUnit);
                    $profit = $subtotal - $itemCost;

                    $prevTotalRetail = $this->inv->round2((float) $retailTiers->sum('stock_liters'));
                    $prevTierStock = $this->inv->round2((float) $tier->stock_liters);
                    $ded = $this->inv->deductRetailStockLiters($retailTiers, $tier, $litersNeeded);
                    $nextTierStock = $this->inv->round2((float) $tier->stock_liters);
                    $nextTotalRetail = $this->inv->round2((float) $retailTiers->sum('stock_liters'));

                    $sanitizedItems[] = [
                        'riceId' => null,
                        'tierId' => $tier->id,
                        'riceName' => $tier->name,
                        'mode' => $isKgMode ? 'kg' : 'liter',
                        'qty' => $qty,
                        'unit' => $isKgMode ? 'Kg' : 'Liter',
                        'pricePerUnit' => $pricePerUnit,
                        'costPerUnit' => $costPerUnit,
                        'subtotal' => $subtotal,
                        'totalCost' => $itemCost,
                        'profit' => $profit,
                        'stockBefore' => $prevTierStock,
                        'stockAfter' => $nextTierStock,
                        'totalRetailBefore' => $prevTotalRetail,
                        'totalRetailAfter' => $nextTotalRetail,
                        'stockDeducted' => $ded['totalDeducted'],
                        'stockDeductions' => $ded['deductions'],
                        'unfulfilledLiters' => $ded['remaining'],
                    ];
                }

                $total += $subtotal;
                $totalCost += $itemCost;
                $totalProfit += $profit;
            }

            if (count($sanitizedItems) === 0) {
                return ['error' => 'Tidak ada item valid dalam transaksi', 'status' => 400];
            }

            $paymentMethod = $request->input('paymentMethod') === 'transfer' ? 'transfer' : 'tunai';
            $received = $paymentMethod === 'transfer'
                ? $total
                : max(0, (int) round((float) ($request->input('received') ?: $total)));
            $change = max(0, $received - $total);
            $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
            $saleId = 'TRX-' . (int) round(microtime(true) * 1000);

            $sale = Sale::create([
                'id' => $saleId,
                'date' => $dateStr,
                'timestamp' => (string) ($request->input('timestamp') ?: $this->inv->localTime()),
                'customer_name' => trim((string) $request->input('customerName', '')),
                'cashier_name' => $authUser->username,
                'cashier_role' => $authUser->role,
                'payment_method' => $paymentMethod,
                'total' => $total,
                'total_cost' => $totalCost,
                'total_profit' => $totalProfit,
                'received' => $received,
                'change_amount' => $change,
            ]);

            foreach ($sanitizedItems as $it) {
                SaleItem::create([
                    'sale_id' => $saleId,
                    'rice_id' => $it['riceId'],
                    'tier_id' => $it['tierId'],
                    'rice_name' => $it['riceName'],
                    'mode' => $it['mode'],
                    'qty' => $it['qty'],
                    'unit' => $it['unit'],
                    'price_per_unit' => $it['pricePerUnit'],
                    'cost_per_unit' => $it['costPerUnit'],
                    'subtotal' => $it['subtotal'],
                    'total_cost' => $it['totalCost'],
                    'profit' => $it['profit'],
                    'stock_before' => $it['stockBefore'],
                    'stock_after' => $it['stockAfter'],
                    'total_retail_before' => $it['totalRetailBefore'],
                    'total_retail_after' => $it['totalRetailAfter'],
                    'stock_deducted' => $it['stockDeducted'],
                    'stock_deductions' => $it['stockDeductions'],
                    'unfulfilled_liters' => $it['unfulfilledLiters'],
                ]);
            }

            $this->inv->syncSnapshotForBackdate($dateStr, $sanitizedItems, -1);
            $snap = $this->inv->saveTodaySnapshot();
            $sale->load('items');

            return [
                'status' => 201,
                'payload' => [
                    'sale' => $sale->toApiArray($isOwner),
                    'riceTypes' => RiceType::orderBy('created_at')->orderBy('id')->get()
                        ->map(fn (RiceType $r) => $r->toApiArray($isOwner))->values()->all(),
                    'retailTiers' => RetailTier::orderBy('price_per_liter')->orderBy('id')->get()
                        ->map(fn (RetailTier $t) => $t->toApiArray($isOwner))->values()->all(),
                    'stockSnapshot' => $isOwner ? $snap : null,
                    'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function deleteSale(Request $request, string $id): JsonResponse
    {
        $sale = Sale::with('items')->find($id);
        if (!$sale) {
            return response()->json(['error' => 'Transaksi tidak ditemukan'], 404);
        }
        $restoreStock = $request->query('restoreStock', 'true') !== 'false';

        DB::transaction(function () use ($sale, $restoreStock) {
            if ($restoreStock && $sale->items->count() > 0) {
                $riceTypes = RiceType::all();
                $retailTiers = RetailTier::all();
                $itemsArr = [];

                foreach ($sale->items as $item) {
                    $itemsArr[] = $item->toApiArray(true);
                    if ($item->mode === 'karung') {
                        $restoreQty = $this->inv->round2((float) ($item->stock_deducted ?? $item->qty));
                        if ($restoreQty <= 0) {
                            continue;
                        }
                        $rice = $this->inv->findMatchingRiceType($riceTypes, [
                            'riceId' => $item->rice_id,
                            'riceName' => $item->rice_name,
                        ]);
                        if ($rice) {
                            if ($sale->source === 'warung_icih') {
                                $rice->stock_bags_icih = $this->inv->round2((float) $rice->stock_bags_icih + $restoreQty);
                            } else {
                                $rice->stock_bags = $this->inv->round2((float) $rice->stock_bags + $restoreQty);
                            }
                            $rice->save();
                        }
                    } else {
                        $this->inv->restoreRetailStockLiters($retailTiers, $item);
                    }
                }
                $this->inv->syncSnapshotForBackdate($sale->date, $itemsArr, +1);
            }

            if ($sale->source === 'warung_icih') {
                IcihPayment::where('linked_sale_id', $sale->id)
                    ->orWhere('id', $sale->linked_icih_payment_id)
                    ->delete();
            }

            $sale->delete();
            $this->inv->saveTodaySnapshot();
        });

        return response()->json(['ok' => true, 'restoredStock' => $restoreStock]);
    }

    // ==================== PERMINTAAN IZIN BELANJA STOK TUNAI (BU KARTIKA) ====================
    public function createStockCashRequest(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $amount = max(0, (int) round((float) $request->input('amount', 0)));
        $note = trim((string) $request->input('note', '')) ?: 'Permintaan belanja stok pakai uang tunai laci';
        $dateRaw = (string) $request->input('date', '');
        $dateStr = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateRaw) ? $dateRaw : $this->inv->localDate();

        $reqEntry = StockCashRequest::create([
            'id' => 'IZN-' . (int) round(microtime(true) * 1000),
            'date' => $dateStr,
            'timestamp' => (string) ($request->input('timestamp') ?: $this->inv->localTime()),
            'requested_by' => $authUser->username,
            'requested_by_id' => $authUser->id,
            'amount' => $amount,
            'note' => $note,
            'status' => 'pending',
            'decided_by' => '',
            'decided_at' => '',
            'decision_note' => '',
            'used_cash_out_id' => null,
        ]);

        $all = StockCashRequest::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (StockCashRequest $r) => $r->toApiArray())->values()->all();

        return response()->json([
            'request' => $reqEntry->toApiArray(),
            'stockCashRequests' => $all,
        ], 201);
    }

    public function decideStockCashRequest(Request $request, string $id): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $decision = $request->input('decision');
        if (!in_array($decision, ['approved', 'rejected'], true)) {
            return response()->json(['error' => 'Keputusan harus approved (Ya Diizinkan) atau rejected (Tidak Diizinkan)'], 400);
        }

        $target = StockCashRequest::find($id);
        if (!$target) {
            return response()->json(['error' => 'Permintaan izin tidak ditemukan'], 404);
        }

        $target->update([
            'status' => $decision,
            'decided_by' => $authUser->username,
            'decided_at' => $this->inv->localTime(),
            'decision_note' => trim((string) $request->input('decisionNote', '')),
        ]);

        $all = StockCashRequest::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (StockCashRequest $r) => $r->toApiArray())->values()->all();

        return response()->json([
            'request' => $target->toApiArray(),
            'stockCashRequests' => $all,
        ]);
    }

    public function deleteStockCashRequest(Request $request, string $id): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $target = StockCashRequest::find($id);
        if (!$target) {
            return response()->json(['error' => 'Permintaan izin tidak ditemukan'], 404);
        }
        if (!$isOwner) {
            $isOwn = $target->requested_by_id === $authUser->id
                || strtolower($target->requested_by) === strtolower($authUser->username);
            if (!$isOwn || $target->status !== 'pending') {
                return response()->json(['error' => 'Hanya dapat membatalkan permintaan izin Anda yang masih menunggu'], 403);
            }
        }
        $target->delete();

        $all = StockCashRequest::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (StockCashRequest $r) => $r->toApiArray())->values()->all();

        return response()->json(['ok' => true, 'stockCashRequests' => $all]);
    }

    // ==================== CASH OUTS ====================
    public function createCashOut(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $amount = (int) round((float) $request->input('amount', 0));
        $note = trim((string) $request->input('note', ''));
        $category = (string) ($request->input('category') ?: 'operasional');
        if ($amount <= 0) {
            return response()->json(['error' => 'Nominal uang keluar harus lebih dari 0'], 400);
        }
        if ($note === '') {
            return response()->json(['error' => 'Keterangan pengeluaran wajib diisi'], 400);
        }

        $catMeta = $this->inv->getCategoryMeta($category);
        $affectsProfit = $request->has('affectsProfit')
            ? $request->boolean('affectsProfit')
            : $catMeta['affectsProfit'];
        $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());

        $result = DB::transaction(function () use ($request, $authUser, $isOwner, $catMeta, $affectsProfit, $amount, $note, $dateStr) {
            $approvedReq = null;
            if (!$isOwner && $catMeta['id'] === 'belanja_stok') {
                $reqId = (string) $request->input('approvalRequestId', '');
                if ($reqId !== '') {
                    $approvedReq = StockCashRequest::where('id', $reqId)->where('status', 'approved')->first();
                }
                if (!$approvedReq) {
                    $approvedReq = StockCashRequest::where('status', 'approved')
                        ->where(function ($q) use ($authUser) {
                            $q->where('requested_by_id', $authUser->id)
                                ->orWhereRaw('LOWER(requested_by) = ?', [strtolower($authUser->username)]);
                        })
                        ->orderByDesc('created_at')
                        ->first();
                }
                if (!$approvedReq) {
                    return [
                        'error' => 'Minta Izin ke Bu Kartika Terlebih dahulu ya! Belanja Stok Tunai hanya bisa dilakukan setelah diizinkan Owner.',
                        'status' => 403,
                    ];
                }
            }

            $entry = CashOut::create([
                'id' => 'KAS-' . (int) round(microtime(true) * 1000),
                'date' => $dateStr,
                'timestamp' => (string) ($request->input('timestamp') ?: $this->inv->localTime()),
                'category' => $catMeta['id'],
                'affects_profit' => $affectsProfit,
                'amount' => $amount,
                'note' => $note,
                'cashier_name' => $authUser->username,
                'approval_request_id' => $approvedReq?->id,
                'approved_by' => $approvedReq ? ($approvedReq->decided_by ?: 'Bu Kartika') : null,
            ]);

            if ($approvedReq) {
                $approvedReq->update([
                    'status' => 'used',
                    'used_cash_out_id' => $entry->id,
                    'used_at' => $this->inv->localTime(),
                ]);
            }

            $allReqs = StockCashRequest::orderByDesc('created_at')->orderByDesc('id')->get()
                ->map(fn (StockCashRequest $r) => $r->toApiArray())->values()->all();

            return [
                'status' => 201,
                'payload' => [
                    'cashOut' => $entry->toApiArray(),
                    'stockCashRequests' => $allReqs,
                    'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function updateCashOut(Request $request, string $id): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $entry = CashOut::find($id);
        if (!$entry) {
            return response()->json(['error' => 'Catatan uang keluar tidak ditemukan'], 404);
        }

        $amount = (int) round((float) $request->input('amount', 0));
        $note = trim((string) $request->input('note', ''));
        $category = (string) ($request->input('category') ?: $entry->category ?: 'operasional');
        if ($amount <= 0) {
            return response()->json(['error' => 'Nominal uang keluar harus lebih dari 0'], 400);
        }
        if ($note === '') {
            return response()->json(['error' => 'Keterangan pengeluaran wajib diisi'], 400);
        }

        $catMeta = $this->inv->getCategoryMeta($category);
        if (!$isOwner && $catMeta['id'] === 'belanja_stok' && $entry->category !== 'belanja_stok') {
            $approvedReq = StockCashRequest::where('status', 'approved')
                ->where(function ($q) use ($authUser) {
                    $q->where('requested_by_id', $authUser->id)
                        ->orWhereRaw('LOWER(requested_by) = ?', [strtolower($authUser->username)]);
                })
                ->orderByDesc('created_at')
                ->first();
            if (!$approvedReq) {
                return response()->json([
                    'error' => 'Minta Izin ke Bu Kartika Terlebih dahulu ya! Tidak bisa mengubah ke Belanja Stok Tunai tanpa izin Owner.',
                ], 403);
            }
            $approvedReq->update([
                'status' => 'used',
                'used_cash_out_id' => $entry->id,
                'used_at' => $this->inv->localTime(),
            ]);
            $entry->approval_request_id = $approvedReq->id;
            $entry->approved_by = $approvedReq->decided_by ?: 'Bu Kartika';
        }

        $affectsProfit = $request->has('affectsProfit')
            ? $request->boolean('affectsProfit')
            : $catMeta['affectsProfit'];
        $dateRaw = (string) $request->input('date', '');
        $dateStr = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateRaw) ? $dateRaw : $entry->date;

        $entry->update([
            'date' => $dateStr,
            'category' => $catMeta['id'],
            'affects_profit' => $affectsProfit,
            'amount' => $amount,
            'note' => $note,
            'updated_by' => $authUser->username,
        ]);

        return response()->json([
            'cashOut' => $entry->toApiArray(),
            'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
        ]);
    }

    public function deleteCashOut(string $id): JsonResponse
    {
        CashOut::where('id', $id)->delete();
        return response()->json(['ok' => true]);
    }

    // ==================== OPENING CASH ====================
    public function saveOpeningCash(Request $request): JsonResponse
    {
        $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
        $amount = max(0, (int) round((float) $request->input('amount', 0)));
        DailyCashOpening::updateOrCreate(['date' => $dateStr], ['amount' => $amount]);

        return response()->json([
            'date' => $dateStr,
            'amount' => $amount,
            'recap' => $this->inv->computeDailyRecap($dateStr),
        ]);
    }
}
