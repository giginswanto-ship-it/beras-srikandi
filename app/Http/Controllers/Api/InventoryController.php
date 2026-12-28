<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppUser;
use App\Models\BagOpen;
use App\Models\CashOut;
use App\Models\IcihPayment;
use App\Models\IcihTransfer;
use App\Models\Purchase;
use App\Models\RetailTier;
use App\Models\RiceType;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class InventoryController extends Controller
{
    public function __construct(private readonly InventoryService $inv)
    {
    }

    // ==================== RICE TYPES (KHUSUS OWNER) ====================
    public function createRice(Request $request): JsonResponse
    {
        $name = trim((string) $request->input('name', ''));
        if ($name === '') {
            return response()->json(['error' => 'Nama jenis beras wajib diisi'], 400);
        }

        $kgPerBag = max(0.1, $this->inv->round2((float) ($request->input('kgPerBag') ?: InventoryService::DEFAULT_KG_PER_BAG)));
        $conv = $this->inv->round2($kgPerBag * InventoryService::DEFAULT_LITERS_PER_KG);

        $rice = RiceType::create([
            'id' => 'r' . (int) round(microtime(true) * 1000),
            'name' => $name,
            'kg_per_bag' => $kgPerBag,
            'liters_per_kg' => InventoryService::DEFAULT_LITERS_PER_KG,
            'liters_per_bag' => $conv,
            'cost_per_bag' => max(0, (int) round((float) $request->input('costPerBag', 0))),
            'sell_per_bag' => max(0, (int) round((float) $request->input('sellPerBag', 0))),
            'sell_per_liter' => max(0, (int) round((float) $request->input('sellPerLiter', 0))),
            'stock_bags' => max(0.0, $this->inv->round2((float) $request->input('stockBags', 0))),
            'stock_bags_icih' => max(0.0, $this->inv->round2((float) $request->input('stockBagsIcih', 0))),
        ]);
        $this->inv->saveTodaySnapshot();

        return response()->json(['rice' => $rice->toApiArray(true)], 201);
    }

    public function updateRice(Request $request, string $id): JsonResponse
    {
        $rice = RiceType::find($id);
        if (!$rice) {
            return response()->json(['error' => 'Jenis beras tidak ditemukan'], 404);
        }

        if ($request->has('name')) {
            $n = trim((string) $request->input('name', ''));
            if ($n !== '') {
                $rice->name = $n;
            }
        }
        if ($request->has('kgPerBag')) {
            $rice->kg_per_bag = max(0.1, $this->inv->round2((float) ($request->input('kgPerBag') ?: $rice->kg_per_bag)));
        }
        $rice->liters_per_kg = InventoryService::DEFAULT_LITERS_PER_KG;
        $rice->liters_per_bag = $this->inv->round2($rice->kg_per_bag * InventoryService::DEFAULT_LITERS_PER_KG);

        if ($request->has('costPerBag')) {
            $rice->cost_per_bag = max(0, (int) round((float) $request->input('costPerBag', 0)));
        }
        if ($request->has('sellPerLiter')) {
            $rice->sell_per_liter = max(0, (int) round((float) $request->input('sellPerLiter', 0)));
        }
        if ($request->has('sellPerBag')) {
            $rice->sell_per_bag = max(0, (int) round((float) $request->input('sellPerBag', 0)));
        }
        if ($request->has('stockBags')) {
            $rice->stock_bags = max(0.0, $this->inv->round2((float) $request->input('stockBags', 0)));
        }
        if ($request->has('stockBagsIcih')) {
            $rice->stock_bags_icih = max(0.0, $this->inv->round2((float) $request->input('stockBagsIcih', 0)));
        }
        $rice->save();
        $this->inv->saveTodaySnapshot();

        return response()->json(['rice' => $rice->toApiArray(true)]);
    }

    public function deleteRice(string $id): JsonResponse
    {
        RiceType::where('id', $id)->delete();
        $this->inv->saveTodaySnapshot();
        return response()->json(['ok' => true]);
    }

    // ==================== RETAIL TIERS (KHUSUS OWNER) ====================
    public function createRetailTier(Request $request): JsonResponse
    {
        $pricePerLiter = (int) round((float) $request->input('pricePerLiter', 0));
        if ($pricePerLiter <= 0) {
            return response()->json(['error' => 'Harga jual per liter wajib lebih dari 0'], 400);
        }
        $avgCost = max(0, (int) round((float) $request->input('avgCostPerLiter', 0)));
        $stockLiters = max(0.0, $this->inv->round2((float) $request->input('stockLiters', 0)));
        $name = trim((string) $request->input('name', '')) ?: ('Eceran Rp ' . number_format($pricePerLiter, 0, ',', '.'));

        $tier = RetailTier::create([
            'id' => 't' . (int) round(microtime(true) * 1000),
            'name' => $name,
            'price_per_liter' => $pricePerLiter,
            'avg_cost_per_liter' => $avgCost,
            'stock_liters' => $stockLiters,
            'stock_cost_value' => $stockLiters > 0 ? $this->inv->round2($stockLiters * $avgCost) : 0.0,
            'mix_notes' => trim((string) $request->input('mixNotes', '')),
        ]);
        $this->inv->saveTodaySnapshot();

        return response()->json(['tier' => $tier->toApiArray(true)], 201);
    }

    public function updateRetailTier(Request $request, string $id): JsonResponse
    {
        $tier = RetailTier::find($id);
        if (!$tier) {
            return response()->json(['error' => 'Tipe harga eceran tidak ditemukan'], 404);
        }

        if ($request->has('name')) {
            $n = trim((string) $request->input('name', ''));
            if ($n !== '') {
                $tier->name = $n;
            }
        }
        if ($request->has('pricePerLiter')) {
            $tier->price_per_liter = max(0, (int) round((float) $request->input('pricePerLiter', 0)));
        }
        if ($request->has('avgCostPerLiter')) {
            $tier->avg_cost_per_liter = max(0, (int) round((float) $request->input('avgCostPerLiter', 0)));
        }
        if ($request->has('stockLiters')) {
            $tier->stock_liters = max(0.0, $this->inv->round2((float) $request->input('stockLiters', 0)));
        }
        if ($request->has('avgCostPerLiter') || $request->has('stockLiters')) {
            $tier->stock_cost_value = $tier->stock_liters > 0
                ? $this->inv->round2($tier->stock_liters * $tier->avg_cost_per_liter)
                : 0.0;
        }
        if ($request->has('mixNotes')) {
            $tier->mix_notes = trim((string) $request->input('mixNotes', ''));
        }
        $tier->save();
        $this->inv->saveTodaySnapshot();

        return response()->json(['tier' => $tier->toApiArray(true)]);
    }

    public function deleteRetailTier(string $id): JsonResponse
    {
        if (RetailTier::count() <= 1) {
            return response()->json(['error' => 'Minimal harus ada 1 tipe harga eceran'], 400);
        }
        RetailTier::where('id', $id)->delete();
        $this->inv->saveTodaySnapshot();
        return response()->json(['ok' => true]);
    }

    // ==================== PURCHASES (KHUSUS OWNER) ====================
    public function createPurchase(Request $request): JsonResponse
    {
        $bags = $this->inv->round2((float) $request->input('bags', 0));
        $priceBag = max(0, (int) round((float) $request->input('pricePerBag', 0)));
        if ($bags <= 0 || $priceBag <= 0) {
            return response()->json(['error' => 'Jumlah karung dan harga beli wajib lebih dari 0'], 400);
        }

        $result = DB::transaction(function () use ($request, $bags, $priceBag) {
            $newRiceName = trim((string) $request->input('newRiceName', ''));
            $createdNewRice = false;
            $rice = null;

            if ($newRiceName !== '') {
                $rice = RiceType::whereRaw('LOWER(TRIM(name)) = ?', [strtolower($newRiceName)])->first();
                if (!$rice) {
                    $initKg = max(0.1, $this->inv->round2((float) ($request->input('kgPerBag') ?: InventoryService::DEFAULT_KG_PER_BAG)));
                    $rice = RiceType::create([
                        'id' => 'r' . (int) round(microtime(true) * 1000),
                        'name' => $newRiceName,
                        'kg_per_bag' => $initKg,
                        'liters_per_kg' => InventoryService::DEFAULT_LITERS_PER_KG,
                        'liters_per_bag' => $this->inv->round2($initKg * InventoryService::DEFAULT_LITERS_PER_KG),
                        'cost_per_bag' => $priceBag,
                        'sell_per_liter' => max(0, (int) round((float) $request->input('sellPerLiter', 0))),
                        'sell_per_bag' => max(0, (int) round((float) $request->input('sellPerBag', 0))),
                        'stock_bags' => 0,
                        'stock_bags_icih' => 0,
                    ]);
                    $createdNewRice = true;
                }
            } else {
                $rice = RiceType::find((string) $request->input('riceId', ''));
            }

            if (!$rice) {
                return ['error' => 'Pilih jenis beras atau isi kolom Jenis Beras Baru!', 'status' => 404];
            }

            $kgPerBag = max(0.1, $this->inv->round2((float) ($request->input('kgPerBag') ?: $rice->kg_per_bag ?: InventoryService::DEFAULT_KG_PER_BAG)));
            $conv = $this->inv->round2($kgPerBag * InventoryService::DEFAULT_LITERS_PER_KG);
            $sellLiter = (int) round((float) $request->input('sellPerLiter', 0));
            $sellBag = (int) round((float) $request->input('sellPerBag', 0));

            $paymentSource = $request->input('paymentSource') === 'cash_drawer'
                ? 'cash_drawer'
                : ($request->input('paymentSource') === 'owner_bank'
                    ? 'owner_bank'
                    : ($request->boolean('paidFromCash') ? 'cash_drawer' : 'owner_bank'));
            $paidFromCash = $paymentSource === 'cash_drawer';
            $paymentSourceLabel = $paidFromCash
                ? 'Uang Kas Laci Warung'
                : 'Uang Owner di Bank (Bukan Uang Kas)';

            $addedLiters = $this->inv->round2($bags * $conv);
            $costPerLiter = $conv > 0 ? (int) round($priceBag / $conv) : 0;
            $totalBuy = (int) round($bags * $priceBag);
            $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
            $timestamp = (string) ($request->input('timestamp') ?: $this->inv->localTime());

            $rice->kg_per_bag = $kgPerBag;
            $rice->liters_per_kg = InventoryService::DEFAULT_LITERS_PER_KG;
            $rice->liters_per_bag = $conv;
            $rice->cost_per_bag = $priceBag;
            if ($sellLiter > 0) {
                $rice->sell_per_liter = $sellLiter;
            }
            if ($sellBag > 0) {
                $rice->sell_per_bag = $sellBag;
            }
            $rice->stock_bags = $this->inv->round2((float) $rice->stock_bags + $bags);
            $rice->save();

            $nowMs = (int) round(microtime(true) * 1000);
            $purchaseId = 'BLI-' . $nowMs;
            $linkedCashOutId = null;

            if ($paidFromCash) {
                $linkedCashOutId = 'KAS-' . ($nowMs + 1);
                CashOut::create([
                    'id' => $linkedCashOutId,
                    'date' => $dateStr,
                    'timestamp' => $timestamp,
                    'category' => 'belanja_stok',
                    'affects_profit' => false,
                    'amount' => $totalBuy,
                    'note' => sprintf('Belanja supplier: %s (%s karung × %s kg @ %s)', $rice->name, $bags, $kgPerBag, number_format($priceBag, 0, ',', '.')),
                    'cashier_name' => $request->attributes->get('authUser')?->username ?? '',
                    'linked_purchase_id' => $purchaseId,
                ]);
            }

            $purchase = Purchase::create([
                'id' => $purchaseId,
                'date' => $dateStr,
                'timestamp' => $timestamp,
                'rice_id' => $rice->id,
                'rice_name' => $rice->name,
                'supplier_name' => trim((string) $request->input('supplierName', '')),
                'bags' => $bags,
                'kg_per_bag' => $kgPerBag,
                'liters_per_kg' => InventoryService::DEFAULT_LITERS_PER_KG,
                'liters_per_bag' => $conv,
                'added_liters' => $addedLiters,
                'price_per_bag' => $priceBag,
                'cost_per_liter' => $costPerLiter,
                'total_buy' => $totalBuy,
                'payment_source' => $paymentSource,
                'payment_source_label' => $paymentSourceLabel,
                'paid_from_cash' => $paidFromCash,
                'linked_cash_out_id' => $linkedCashOutId,
            ]);

            $this->inv->saveTodaySnapshot();

            return [
                'status' => 201,
                'payload' => [
                    'purchase' => $purchase->toApiArray(),
                    'rice' => $rice->toApiArray(true),
                    'createdNewRice' => $createdNewRice,
                    'recap' => $this->inv->computeDailyRecap($dateStr),
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function deletePurchase(Request $request, string $id): JsonResponse
    {
        $p = Purchase::find($id);
        if (!$p) {
            return response()->json(['error' => 'Riwayat pembelian tidak ditemukan'], 404);
        }
        $revertStock = $request->query('revertStock', 'true') !== 'false';

        DB::transaction(function () use ($p, $revertStock) {
            if ($revertStock) {
                $rice = RiceType::find($p->rice_id) ?: RiceType::where('name', $p->rice_name)->first();
                if ($rice) {
                    $rice->stock_bags = max(0.0, $this->inv->round2((float) $rice->stock_bags - (float) $p->bags));
                    $rice->save();
                }
            }
            if ($p->linked_cash_out_id) {
                CashOut::where('id', $p->linked_cash_out_id)->delete();
            }
            $p->delete();
            $this->inv->saveTodaySnapshot();
        });

        return response()->json(['ok' => true]);
    }

    // ==================== OPEN BAG & MIX (KASIR & OWNER) ====================
    public function createBagOpen(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $bags = $this->inv->round2((float) $request->input('bags', 1));
        if ($bags <= 0) {
            return response()->json(['error' => 'Jumlah karung yang dibuka harus lebih dari 0'], 400);
        }

        $result = DB::transaction(function () use ($request, $authUser, $isOwner, $bags) {
            $rice = RiceType::find((string) $request->input('riceId', ''));
            if (!$rice) {
                return ['error' => 'Jenis beras karungan tidak ditemukan', 'status' => 404];
            }
            $tier = RetailTier::find((string) $request->input('tierId', ''))
                ?: RetailTier::orderBy('price_per_liter')->first();
            if (!$tier) {
                return ['error' => 'Kotak tipe harga eceran tujuan tidak ditemukan', 'status' => 404];
            }
            if ((float) $rice->stock_bags < $bags) {
                return ['error' => "Stok karung utuh {$rice->name} tidak cukup (tersedia {$rice->stock_bags} karung)", 'status' => 400];
            }

            $kgPerBag = max(0.1, $this->inv->round2((float) ($rice->kg_per_bag ?: InventoryService::DEFAULT_KG_PER_BAG)));
            $totalAddedKg = $this->inv->round2($bags * $kgPerBag);
            $litersPerBag = $this->inv->round2($kgPerBag * InventoryService::DEFAULT_LITERS_PER_KG);
            $addedLiters = $this->inv->round2($totalAddedKg * InventoryService::DEFAULT_LITERS_PER_KG);
            $addedValue = (int) round($bags * (int) $rice->cost_per_bag);

            $prevLiters = $this->inv->round2((float) $tier->stock_liters);
            $prevAvgCost = (int) $tier->avg_cost_per_liter;
            $prevValue = $tier->getExactCostValue();

            $rice->stock_bags = max(0.0, $this->inv->round2((float) $rice->stock_bags - $bags));
            $rice->save();

            $newLiters = $this->inv->round2($prevLiters + $addedLiters);
            $newTotalCostVal = $this->inv->round2($prevValue + $addedValue);
            $tier->stock_liters = $newLiters;
            $tier->stock_cost_value = $newTotalCostVal;
            $tier->avg_cost_per_liter = $newLiters > 0
                ? (int) round($newTotalCostVal / $newLiters)
                : ($litersPerBag > 0 ? (int) round((int) $rice->cost_per_bag / $litersPerBag) : 0);

            $tier->mix_notes = $this->appendMixNote((string) $tier->mix_notes, $rice->name);
            $tier->save();

            $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
            $entry = BagOpen::create([
                'id' => 'BKA-' . (int) round(microtime(true) * 1000),
                'date' => $dateStr,
                'timestamp' => (string) ($request->input('timestamp') ?: $this->inv->localTime()),
                'rice_id' => $rice->id,
                'rice_name' => $rice->name,
                'tier_id' => $tier->id,
                'tier_name' => $tier->name,
                'tier_price_per_liter' => (int) $tier->price_per_liter,
                'bags' => $bags,
                'kg_per_bag' => $kgPerBag,
                'liters_per_bag' => $litersPerBag,
                'added_liters' => $addedLiters,
                'added_value' => $addedValue,
                'prev_avg_cost' => $prevAvgCost,
                'new_avg_cost' => (int) $tier->avg_cost_per_liter,
                'note' => trim((string) $request->input('note', '')),
                'cashier_name' => $authUser->username,
                'stock_bags_after' => $rice->stock_bags,
                'stock_liters_after' => $tier->stock_liters,
            ]);

            $this->inv->saveTodaySnapshot();

            return [
                'status' => 201,
                'payload' => [
                    'bagOpen' => $entry->toApiArray($isOwner),
                    'rice' => $rice->toApiArray($isOwner),
                    'tier' => $tier->toApiArray($isOwner),
                    'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function updateBagOpen(Request $request, string $id): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $newBags = $this->inv->round2((float) $request->input('bags', 0));
        if ($newBags <= 0) {
            return response()->json(['error' => 'Jumlah karung yang dibuka harus lebih dari 0'], 400);
        }

        $result = DB::transaction(function () use ($request, $id, $authUser, $isOwner, $newBags) {
            $entry = BagOpen::find($id);
            if (!$entry) {
                return ['error' => 'Riwayat buka karung tidak ditemukan', 'status' => 404];
            }

            $newRice = RiceType::find((string) ($request->input('riceId') ?: $entry->rice_id))
                ?: RiceType::where('name', $entry->rice_name)->first();
            if (!$newRice) {
                return ['error' => 'Jenis beras karungan tidak ditemukan', 'status' => 404];
            }

            $newTier = RetailTier::find((string) ($request->input('tierId') ?: $entry->tier_id))
                ?: RetailTier::where('name', $entry->tier_name)->first()
                ?: RetailTier::orderBy('price_per_liter')->first();
            if (!$newTier) {
                return ['error' => 'Kotak tipe harga eceran tujuan tidak ditemukan', 'status' => 404];
            }

            $oldRice = RiceType::find($entry->rice_id) ?: RiceType::where('name', $entry->rice_name)->first();
            $oldTier = RetailTier::find($entry->tier_id) ?: RetailTier::where('name', $entry->tier_name)->first();

            $availBags = ($oldRice && $oldRice->id === $newRice->id)
                ? $this->inv->round2((float) $newRice->stock_bags + (float) $entry->bags)
                : $this->inv->round2((float) $newRice->stock_bags);
            if ($availBags < $newBags) {
                return ['error' => "Stok karung utuh {$newRice->name} tidak cukup (tersedia {$availBags} karung)", 'status' => 400];
            }

            // 1. Kembalikan efek lama
            if ($oldRice) {
                $oldRice->stock_bags = $this->inv->round2((float) $oldRice->stock_bags + (float) $entry->bags);
                $oldRice->save();
                if ($oldRice->id === $newRice->id) {
                    $newRice->refresh();
                }
            }
            if ($oldTier) {
                $curLiters = $this->inv->round2((float) $oldTier->stock_liters);
                $curVal = $oldTier->getExactCostValue();
                $remLiters = max(0.0, $this->inv->round2($curLiters - (float) $entry->added_liters));
                $remVal = $remLiters > 0 ? max(0.0, $this->inv->round2($curVal - (int) $entry->added_value)) : 0.0;
                $oldTier->stock_liters = $remLiters;
                $oldTier->stock_cost_value = $remVal;
                if ($remLiters > 0 && $remVal > 0) {
                    $oldTier->avg_cost_per_liter = (int) round($remVal / $remLiters);
                } elseif ((int) $entry->prev_avg_cost > 0) {
                    $oldTier->avg_cost_per_liter = (int) $entry->prev_avg_cost;
                }
                $oldTier->save();
                if ($oldTier->id === $newTier->id) {
                    $newTier->refresh();
                }
            }

            // 2. Terapkan nilai baru
            $kgPerBag = max(0.1, $this->inv->round2((float) ($newRice->kg_per_bag ?: InventoryService::DEFAULT_KG_PER_BAG)));
            $totalAddedKg = $this->inv->round2($newBags * $kgPerBag);
            $litersPerBag = $this->inv->round2($kgPerBag * InventoryService::DEFAULT_LITERS_PER_KG);
            $addedLiters = $this->inv->round2($totalAddedKg * InventoryService::DEFAULT_LITERS_PER_KG);
            $addedValue = (int) round($newBags * (int) $newRice->cost_per_bag);

            $prevLiters = $this->inv->round2((float) $newTier->stock_liters);
            $prevAvgCost = (int) $newTier->avg_cost_per_liter;
            $prevValue = $newTier->getExactCostValue();

            $newRice->stock_bags = max(0.0, $this->inv->round2((float) $newRice->stock_bags - $newBags));
            $newRice->save();

            $newLiters = $this->inv->round2($prevLiters + $addedLiters);
            $newTotalCostVal = $this->inv->round2($prevValue + $addedValue);
            $newTier->stock_liters = $newLiters;
            $newTier->stock_cost_value = $newTotalCostVal;
            $newTier->avg_cost_per_liter = $newLiters > 0
                ? (int) round($newTotalCostVal / $newLiters)
                : ($litersPerBag > 0 ? (int) round((int) $newRice->cost_per_bag / $litersPerBag) : 0);
            $newTier->mix_notes = $this->appendMixNote((string) $newTier->mix_notes, $newRice->name);
            $newTier->save();

            $dateStr = trim((string) ($request->input('date') ?: $entry->date));
            $entry->update([
                'date' => $dateStr,
                'rice_id' => $newRice->id,
                'rice_name' => $newRice->name,
                'tier_id' => $newTier->id,
                'tier_name' => $newTier->name,
                'tier_price_per_liter' => (int) $newTier->price_per_liter,
                'bags' => $newBags,
                'kg_per_bag' => $kgPerBag,
                'liters_per_bag' => $litersPerBag,
                'added_liters' => $addedLiters,
                'added_value' => $addedValue,
                'prev_avg_cost' => $prevAvgCost,
                'new_avg_cost' => (int) $newTier->avg_cost_per_liter,
                'note' => $request->has('note') ? trim((string) $request->input('note', '')) : (string) ($entry->note ?? ''),
                'stock_bags_after' => $newRice->stock_bags,
                'stock_liters_after' => $newTier->stock_liters,
                'edited_at' => $this->inv->localTime(),
                'edited_by' => $authUser->username,
            ]);

            $this->inv->saveTodaySnapshot();

            return [
                'status' => 200,
                'payload' => [
                    'bagOpen' => $entry->toApiArray($isOwner),
                    'rice' => $newRice->toApiArray($isOwner),
                    'tier' => $newTier->toApiArray($isOwner),
                    'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload']);
    }

    public function deleteBagOpen(string $id): JsonResponse
    {
        $entry = BagOpen::find($id);
        if (!$entry) {
            return response()->json(['error' => 'Riwayat buka karung tidak ditemukan'], 404);
        }

        DB::transaction(function () use ($entry) {
            $rice = RiceType::find($entry->rice_id) ?: RiceType::where('name', $entry->rice_name)->first();
            if ($rice) {
                $rice->stock_bags = $this->inv->round2((float) $rice->stock_bags + (float) $entry->bags);
                $rice->save();
            }

            $tier = RetailTier::find($entry->tier_id) ?: RetailTier::where('name', $entry->tier_name)->first();
            if ($tier) {
                $curLiters = $this->inv->round2((float) $tier->stock_liters);
                $curVal = $tier->getExactCostValue();
                $remLiters = max(0.0, $this->inv->round2($curLiters - (float) $entry->added_liters));
                $remVal = $remLiters > 0 ? max(0.0, $this->inv->round2($curVal - (int) $entry->added_value)) : 0.0;
                $tier->stock_liters = $remLiters;
                $tier->stock_cost_value = $remVal;
                if ($remLiters > 0 && $remVal > 0) {
                    $tier->avg_cost_per_liter = (int) round($remVal / $remLiters);
                } elseif ((int) $entry->prev_avg_cost > 0) {
                    $tier->avg_cost_per_liter = (int) $entry->prev_avg_cost;
                }
                $tier->save();
            }

            $entry->delete();
            $this->inv->saveTodaySnapshot();
        });

        return response()->json(['ok' => true]);
    }

    // ==================== WARUNG ICIH / EMPUD ====================
    public function createIcihTransfer(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $isOwner = (bool) $request->attributes->get('isOwner', false);

        $bags = (int) floor((float) $request->input('bags', 0));
        if ($bags < 1) {
            return response()->json(['error' => 'Jumlah karung yang dipindah minimal 1 karung (bilangan bulat)'], 400);
        }

        $result = DB::transaction(function () use ($request, $authUser, $isOwner, $bags) {
            $rice = RiceType::find((string) $request->input('riceId', ''));
            if (!$rice) {
                return ['error' => 'Jenis beras karungan tidak ditemukan', 'status' => 404];
            }
            if ((float) $rice->stock_bags < $bags) {
                return ['error' => "Stok karung di Warung Girang tidak cukup (tersedia {$rice->stock_bags} karung)", 'status' => 400];
            }

            $rice->stock_bags = max(0.0, $this->inv->round2((float) $rice->stock_bags - $bags));
            $rice->stock_bags_icih = $this->inv->round2((float) $rice->stock_bags_icih + $bags);
            $rice->save();

            $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
            $entry = IcihTransfer::create([
                'id' => 'TRF-' . (int) round(microtime(true) * 1000),
                'date' => $dateStr,
                'timestamp' => (string) ($request->input('timestamp') ?: $this->inv->localTime()),
                'rice_id' => $rice->id,
                'rice_name' => $rice->name,
                'bags' => $bags,
                'kg_per_bag' => (float) ($rice->kg_per_bag ?: InventoryService::DEFAULT_KG_PER_BAG),
                'note' => trim((string) $request->input('note', '')),
                'cashier_name' => $authUser->username,
                'stock_girang_after' => $rice->stock_bags,
                'stock_icih_after' => $rice->stock_bags_icih,
            ]);
            $this->inv->saveTodaySnapshot();

            return [
                'status' => 201,
                'payload' => [
                    'transfer' => $entry->toApiArray(),
                    'rice' => $rice->toApiArray($isOwner),
                    'recap' => $isOwner ? $this->inv->computeDailyRecap($dateStr) : null,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function deleteIcihTransfer(string $id): JsonResponse
    {
        $entry = IcihTransfer::find($id);
        if (!$entry) {
            return response()->json(['error' => 'Riwayat pindah karung tidak ditemukan'], 404);
        }

        $result = DB::transaction(function () use ($entry) {
            $rice = RiceType::find($entry->rice_id) ?: RiceType::where('name', $entry->rice_name)->first();
            if ($rice) {
                if ((float) $rice->stock_bags_icih < (float) $entry->bags) {
                    return [
                        'error' => "Tidak dapat dibatalkan: sisa stok {$rice->name} di Warung Icih/Empud hanya {$rice->stock_bags_icih} karung (sebagian sudah dibayar/terjual).",
                        'status' => 400,
                    ];
                }
                $rice->stock_bags_icih = max(0.0, $this->inv->round2((float) $rice->stock_bags_icih - (float) $entry->bags));
                $rice->stock_bags = $this->inv->round2((float) $rice->stock_bags + (float) $entry->bags);
                $rice->save();
            }
            $entry->delete();
            $this->inv->saveTodaySnapshot();
            return ['ok' => true];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json(['ok' => true]);
    }

    public function createIcihPayment(Request $request): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        $bags = (int) floor((float) $request->input('bags', 0));
        if ($bags < 1) {
            return response()->json(['error' => 'Jumlah karung yang dibayar minimal 1 karung (bilangan bulat)'], 400);
        }

        $result = DB::transaction(function () use ($request, $authUser, $bags) {
            $rice = RiceType::find((string) $request->input('riceId', ''));
            if (!$rice) {
                return ['error' => 'Jenis beras tidak ditemukan', 'status' => 404];
            }
            if ((float) $rice->stock_bags_icih < $bags) {
                return ['error' => "Stok {$rice->name} di Warung Icih/Empud tidak cukup (tersedia {$rice->stock_bags_icih} karung)", 'status' => 400];
            }

            $costPerBag = max(0, (int) $rice->cost_per_bag);
            $rawSpread = $request->input('spreadPerBag');
            $spreadPerBag = ($rawSpread !== null && $rawSpread !== '')
                ? max(0, (int) round((float) $rawSpread))
                : InventoryService::DEFAULT_ICIH_SPREAD;
            $pricePerBag = $costPerBag + $spreadPerBag;
            $totalOmzet = (int) round($bags * $pricePerBag);
            $totalCost = (int) round($bags * $costPerBag);
            $totalSpread = $totalOmzet - $totalCost;
            $paymentMethod = $request->input('paymentMethod') === 'transfer' ? 'transfer' : 'tunai';
            $dateStr = (string) ($request->input('date') ?: $this->inv->localDate());
            $timestamp = (string) ($request->input('timestamp') ?: $this->inv->localTime());
            $note = trim((string) $request->input('note', ''));

            $rice->stock_bags_icih = max(0.0, $this->inv->round2((float) $rice->stock_bags_icih - $bags));
            $rice->save();

            $nowMs = (int) round(microtime(true) * 1000);
            $paymentId = 'ICH-' . $nowMs;
            $saleId = 'TRX-' . ($nowMs + 1);

            $sale = Sale::create([
                'id' => $saleId,
                'date' => $dateStr,
                'timestamp' => $timestamp,
                'source' => 'warung_icih',
                'linked_icih_payment_id' => $paymentId,
                'payment_method' => $paymentMethod,
                'customer_name' => 'Warung Icih/Empud',
                'cashier_name' => $authUser->username,
                'cashier_role' => $authUser->role,
                'total' => $totalOmzet,
                'total_cost' => $totalCost,
                'total_profit' => $totalSpread,
                'received' => $totalOmzet,
                'change_amount' => 0,
                'note' => $note,
            ]);

            SaleItem::create([
                'sale_id' => $saleId,
                'rice_id' => $rice->id,
                'tier_id' => null,
                'rice_name' => "{$rice->name} (Warung Icih)",
                'mode' => 'karung',
                'qty' => $bags,
                'unit' => 'Karung',
                'price_per_unit' => $pricePerBag,
                'cost_per_unit' => $costPerBag,
                'subtotal' => $totalOmzet,
                'total_cost' => $totalCost,
                'profit' => $totalSpread,
                'stock_deducted' => $bags,
            ]);

            $payment = IcihPayment::create([
                'id' => $paymentId,
                'date' => $dateStr,
                'timestamp' => $timestamp,
                'rice_id' => $rice->id,
                'rice_name' => $rice->name,
                'bags' => $bags,
                'cost_per_bag' => $costPerBag,
                'spread_per_bag' => $spreadPerBag,
                'price_per_bag' => $pricePerBag,
                'total_omzet' => $totalOmzet,
                'total_cost' => $totalCost,
                'total_spread' => $totalSpread,
                'payment_method' => $paymentMethod,
                'note' => $note,
                'cashier_name' => $authUser->username,
                'linked_sale_id' => $saleId,
                'stock_icih_after' => $rice->stock_bags_icih,
            ]);

            $sale->load('items');
            $this->inv->saveTodaySnapshot();

            return [
                'status' => 201,
                'payload' => [
                    'payment' => $payment->toApiArray(),
                    'sale' => $sale->toApiArray(true),
                    'rice' => $rice->toApiArray(true),
                    'recap' => $this->inv->computeDailyRecap($dateStr),
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['error' => $result['error']], $result['status']);
        }
        return response()->json($result['payload'], 201);
    }

    public function deleteIcihPayment(string $id): JsonResponse
    {
        $p = IcihPayment::find($id);
        if (!$p) {
            return response()->json(['error' => 'Riwayat pembayaran Warung Icih tidak ditemukan'], 404);
        }

        DB::transaction(function () use ($p) {
            $rice = RiceType::find($p->rice_id) ?: RiceType::where('name', $p->rice_name)->first();
            if ($rice) {
                $rice->stock_bags_icih = $this->inv->round2((float) $rice->stock_bags_icih + (float) $p->bags);
                $rice->save();
            }
            if ($p->linked_sale_id) {
                Sale::where('id', $p->linked_sale_id)->delete();
            }
            $p->delete();
            $this->inv->saveTodaySnapshot();
        });

        return response()->json(['ok' => true]);
    }

    private function appendMixNote(string $existing, string $riceName): string
    {
        $cleaned = preg_replace('/^Mix:\s*/i', '', $existing) ?? '';
        $names = array_values(array_filter(array_map('trim', explode('+', $cleaned)), fn ($s) => $s !== ''));
        $exists = false;
        foreach ($names as $n) {
            if (strtolower($n) === strtolower($riceName)) {
                $exists = true;
                break;
            }
        }
        if (!$exists) {
            $names[] = $riceName;
        }
        $recent = array_slice($names, -3);
        return count($recent) > 1 ? 'Mix: ' . implode(' + ', $recent) : ($recent[0] ?? $riceName);
    }
}
