<?php

namespace App\Services;

use App\Models\AppSetting;
use App\Models\AppUser;
use App\Models\BagOpen;
use App\Models\CashOut;
use App\Models\DailyCashOpening;
use App\Models\DailyStockSnapshot;
use App\Models\IcihPayment;
use App\Models\IcihTransfer;
use App\Models\Purchase;
use App\Models\RetailTier;
use App\Models\RiceType;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\StockCashRequest;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class InventoryService
{
    public const DEFAULT_KG_PER_BAG = 25.0;
    public const DEFAULT_LITERS_PER_KG = 1.25; // Kalibrasi tetap: 1 kg = 1,25 liter
    public const DEFAULT_ICIH_SPREAD = 5000;

    public const EXPENSE_CATEGORIES = [
        ['id' => 'operasional', 'label' => 'Operasional Toko', 'affectsProfit' => true, 'icon' => '🏪'],
        ['id' => 'transport', 'label' => 'Transport & Kuli', 'affectsProfit' => true, 'icon' => '🚚'],
        ['id' => 'gaji', 'label' => 'Gaji & Makan', 'affectsProfit' => true, 'icon' => '👷'],
        ['id' => 'lainnya', 'label' => 'Biaya Lainnya', 'affectsProfit' => true, 'icon' => '🧾'],
        ['id' => 'belanja_stok', 'label' => 'Belanja Stok Tunai', 'affectsProfit' => false, 'icon' => '📦'],
        ['id' => 'setor_owner', 'label' => 'Setor / Prive Owner', 'affectsProfit' => false, 'icon' => '💼'],
    ];

    public function localDate(): string
    {
        return now()->format('Y-m-d');
    }

    public function localTime(): string
    {
        return now()->format('H:i');
    }

    public function round2(float|int|string|null $n): float
    {
        return round((float) ($n ?? 0), 2);
    }

    public function getCategoryMeta(string $category): array
    {
        foreach (self::EXPENSE_CATEGORIES as $c) {
            if ($c['id'] === $category) {
                return $c;
            }
        }
        return self::EXPENSE_CATEGORIES[0];
    }

    public function findMatchingRetailTier(Collection $tiers, array $item): ?RetailTier
    {
        if ($tiers->isEmpty()) {
            return null;
        }
        if (!empty($item['tierId'])) {
            $found = $tiers->firstWhere('id', $item['tierId']);
            if ($found) {
                return $found;
            }
        }
        if (!empty($item['riceId'])) {
            $found = $tiers->firstWhere('id', $item['riceId']);
            if ($found) {
                return $found;
            }
        }
        $normName = strtolower(trim((string) ($item['riceName'] ?? $item['tierName'] ?? '')));
        if ($normName !== '') {
            $found = $tiers->first(fn (RetailTier $t) => strtolower(trim($t->name)) === $normName);
            if ($found) {
                return $found;
            }
        }
        $unitPrice = (int) round((float) ($item['pricePerUnit'] ?? 0));
        if ($unitPrice > 0) {
            $isKg = strtolower((string) ($item['mode'] ?? '')) === 'kg';
            $found = $tiers->first(function (RetailTier $t) use ($unitPrice, $isKg) {
                if ($isKg) {
                    return (int) round((int) $t->price_per_liter * self::DEFAULT_LITERS_PER_KG) === $unitPrice
                        || (int) $t->price_per_liter === $unitPrice;
                }
                return (int) $t->price_per_liter === $unitPrice;
            });
            if ($found) {
                return $found;
            }
        }
        return null;
    }

    public function findMatchingRiceType(Collection $riceTypes, array $item): ?RiceType
    {
        if ($riceTypes->isEmpty()) {
            return null;
        }
        if (!empty($item['riceId'])) {
            $found = $riceTypes->firstWhere('id', $item['riceId']);
            if ($found) {
                return $found;
            }
        }
        $normName = strtolower(trim((string) ($item['riceName'] ?? '')));
        if ($normName !== '') {
            $found = $riceTypes->first(fn (RiceType $r) => strtolower(trim($r->name)) === $normName);
            if ($found) {
                return $found;
            }
        }
        return null;
    }

    /**
     * Potong stok beras eceran berjenjang: kotak terpilih dahulu,
     * lalu otomatis lanjut ke kotak eceran terdekat yang masih berstok
     * agar total stok eceran di dashboard pasti berkurang akurat.
     */
    public function deductRetailStockLiters(Collection $tiers, ?RetailTier $primaryTier, float $qty): array
    {
        $deductions = [];
        $remaining = $this->round2(max(0, $qty));
        if ($remaining <= 0) {
            return ['deductions' => [], 'totalDeducted' => 0.0, 'remaining' => 0.0];
        }

        if ($primaryTier) {
            $avail = $this->round2(max(0, (float) $primaryTier->stock_liters));
            $take = $this->round2(min($avail, $remaining));
            if ($take > 0) {
                $prevCostVal = $primaryTier->getExactCostValue();
                $nextLiters = max(0.0, $this->round2($avail - $take));
                $deductedCostVal = $nextLiters <= 0 ? $prevCostVal : $this->round2($prevCostVal * ($take / $avail));
                $primaryTier->stock_liters = $nextLiters;
                $primaryTier->stock_cost_value = $nextLiters <= 0 ? 0.0 : max(0.0, $this->round2($prevCostVal - $deductedCostVal));
                $primaryTier->save();

                $deductions[] = [
                    'tierId' => $primaryTier->id,
                    'tierName' => $primaryTier->name,
                    'qty' => $take,
                    'costValue' => $deductedCostVal,
                ];
                $remaining = $this->round2($remaining - $take);
            }
        }

        if ($remaining > 0) {
            $targetPrice = $primaryTier ? (int) $primaryTier->price_per_liter : 0;
            $candidates = $tiers
                ->filter(fn (RetailTier $t) => (!$primaryTier || $t->id !== $primaryTier->id) && (float) $t->stock_liters > 0)
                ->sort(function (RetailTier $a, RetailTier $b) use ($targetPrice) {
                    $diffA = abs((int) $a->price_per_liter - $targetPrice);
                    $diffB = abs((int) $b->price_per_liter - $targetPrice);
                    if ($diffA !== $diffB) {
                        return $diffA <=> $diffB;
                    }
                    return (float) $b->stock_liters <=> (float) $a->stock_liters;
                });

            foreach ($candidates as $cand) {
                if ($remaining <= 0) {
                    break;
                }
                $avail = $this->round2(max(0, (float) $cand->stock_liters));
                $take = $this->round2(min($avail, $remaining));
                if ($take > 0) {
                    $prevCostVal = $cand->getExactCostValue();
                    $nextLiters = max(0.0, $this->round2($avail - $take));
                    $deductedCostVal = $nextLiters <= 0 ? $prevCostVal : $this->round2($prevCostVal * ($take / $avail));
                    $cand->stock_liters = $nextLiters;
                    $cand->stock_cost_value = $nextLiters <= 0 ? 0.0 : max(0.0, $this->round2($prevCostVal - $deductedCostVal));
                    $cand->save();

                    $deductions[] = [
                        'tierId' => $cand->id,
                        'tierName' => $cand->name,
                        'qty' => $take,
                        'costValue' => $deductedCostVal,
                    ];
                    $remaining = $this->round2($remaining - $take);
                }
            }
        }

        $totalDeducted = $this->round2(array_sum(array_column($deductions, 'qty')));
        return [
            'deductions' => $deductions,
            'totalDeducted' => $totalDeducted,
            'remaining' => $remaining,
        ];
    }

    public function restoreRetailStockLiters(Collection $tiers, SaleItem $item): void
    {
        $deductions = is_array($item->stock_deductions) ? $item->stock_deductions : [];
        if (count($deductions) > 0) {
            foreach ($deductions as $d) {
                $q = $this->round2((float) ($d['qty'] ?? 0));
                if ($q <= 0) {
                    continue;
                }
                $t = !empty($d['tierId']) ? $tiers->firstWhere('id', $d['tierId']) : null;
                if (!$t && !empty($d['tierName'])) {
                    $norm = strtolower(trim((string) $d['tierName']));
                    $t = $tiers->first(fn (RetailTier $x) => strtolower(trim($x->name)) === $norm);
                }
                if ($t) {
                    $prevCostVal = $t->getExactCostValue();
                    $addCostVal = (float) ($d['costValue'] ?? 0) > 0
                        ? $this->round2((float) $d['costValue'])
                        : $this->round2($q * (int) $t->avg_cost_per_liter);
                    $t->stock_liters = $this->round2((float) $t->stock_liters + $q);
                    $t->stock_cost_value = $this->round2($prevCostVal + $addCostVal);
                    if ($t->stock_liters > 0 && $t->stock_cost_value > 0) {
                        $t->avg_cost_per_liter = (int) round($t->stock_cost_value / $t->stock_liters);
                    }
                    $t->save();
                }
            }
            return;
        }

        $fallbackQty = $item->mode === 'kg'
            ? $this->round2((float) $item->qty * self::DEFAULT_LITERS_PER_KG)
            : (float) $item->qty;
        $restoreQty = $this->round2((float) ($item->stock_deducted ?? $fallbackQty));
        if ($restoreQty <= 0) {
            return;
        }
        $tier = $this->findMatchingRetailTier($tiers, [
            'tierId' => $item->tier_id,
            'riceId' => $item->rice_id,
            'riceName' => $item->rice_name,
            'pricePerUnit' => $item->price_per_unit,
        ]);
        if ($tier) {
            $prevCostVal = $tier->getExactCostValue();
            $addCostVal = $this->round2($restoreQty * (int) $tier->avg_cost_per_liter);
            $tier->stock_liters = $this->round2((float) $tier->stock_liters + $restoreQty);
            $tier->stock_cost_value = $this->round2($prevCostVal + $addCostVal);
            $tier->save();
        }
    }

    public function buildStockSnapshot(): array
    {
        $riceTypes = RiceType::orderBy('created_at')->orderBy('id')->get();
        $retailTiers = RetailTier::orderBy('price_per_liter')->orderBy('id')->get();

        $totalBagsGirang = 0.0;
        $totalBagsIcih = 0.0;
        $totalBags = 0.0;
        $totalLiters = 0.0;
        $totalBagsGirangValue = 0;
        $totalBagsIcihValue = 0;
        $totalBagsValue = 0;
        $totalRetailValue = 0;

        $bagItems = [];
        foreach ($riceTypes as $r) {
            $kgPerBag = max(0.1, $this->round2((float) ($r->kg_per_bag ?: self::DEFAULT_KG_PER_BAG)));
            $litersPerBag = $this->round2($kgPerBag * self::DEFAULT_LITERS_PER_KG);
            $stockBags = max(0.0, $this->round2((float) $r->stock_bags));
            $stockBagsIcih = max(0.0, $this->round2((float) $r->stock_bags_icih));
            $totalItemBags = $this->round2($stockBags + $stockBagsIcih);
            $costPerBag = (int) $r->cost_per_bag;
            $costPerLiter = $litersPerBag > 0 ? (int) round($costPerBag / $litersPerBag) : 0;
            $girangValue = (int) round($stockBags * $costPerBag);
            $icihValue = (int) round($stockBagsIcih * $costPerBag);
            $bagsValue = $girangValue + $icihValue;

            $totalBagsGirang = $this->round2($totalBagsGirang + $stockBags);
            $totalBagsIcih = $this->round2($totalBagsIcih + $stockBagsIcih);
            $totalBags = $this->round2($totalBags + $totalItemBags);
            $totalBagsGirangValue += $girangValue;
            $totalBagsIcihValue += $icihValue;
            $totalBagsValue += $bagsValue;

            $bagItems[] = [
                'riceId' => $r->id,
                'name' => $r->name,
                'kgPerBag' => $kgPerBag,
                'litersPerBag' => $litersPerBag,
                'stockBags' => $stockBags,
                'stockBagsIcih' => $stockBagsIcih,
                'totalItemBags' => $totalItemBags,
                'costPerBag' => $costPerBag,
                'costPerLiter' => $costPerLiter,
                'girangValue' => $girangValue,
                'icihValue' => $icihValue,
                'bagsValue' => $bagsValue,
            ];
        }

        $retailItems = [];
        foreach ($retailTiers as $t) {
            $stockLiters = max(0.0, $this->round2((float) $t->stock_liters));
            $pricePerLiter = (int) $t->price_per_liter;
            $pricePerKg = (int) round($pricePerLiter * self::DEFAULT_LITERS_PER_KG);
            $avgCostPerLiter = (int) $t->avg_cost_per_liter;
            $avgCostPerKg = (int) round($avgCostPerLiter * self::DEFAULT_LITERS_PER_KG);
            $retailValue = (int) round($stockLiters * $pricePerLiter);

            $totalLiters = $this->round2($totalLiters + $stockLiters);
            $totalRetailValue += $retailValue;

            $retailItems[] = [
                'tierId' => $t->id,
                'name' => $t->name,
                'pricePerLiter' => $pricePerLiter,
                'pricePerKg' => $pricePerKg,
                'avgCostPerLiter' => $avgCostPerLiter,
                'avgCostPerKg' => $avgCostPerKg,
                'stockLiters' => $stockLiters,
                'stockKg' => $this->round2($stockLiters / self::DEFAULT_LITERS_PER_KG),
                'retailValue' => $retailValue,
                'mixNotes' => (string) ($t->mix_notes ?? ''),
            ];
        }

        return [
            'updatedAt' => $this->localTime(),
            'totalBagsGirang' => $totalBagsGirang,
            'totalBagsIcih' => $totalBagsIcih,
            'totalBags' => $totalBags,
            'totalLiters' => $totalLiters,
            'totalRetailKg' => $this->round2($totalLiters / self::DEFAULT_LITERS_PER_KG),
            'totalBagsGirangValue' => $totalBagsGirangValue,
            'totalBagsIcihValue' => $totalBagsIcihValue,
            'totalBagsValue' => $totalBagsValue,
            'totalRetailValue' => $totalRetailValue,
            'totalStockValue' => $totalBagsValue + $totalRetailValue,
            'bagItems' => $bagItems,
            'retailItems' => $retailItems,
        ];
    }

    public function saveTodaySnapshot(): array
    {
        $snap = $this->buildStockSnapshot();
        DailyStockSnapshot::updateOrCreate(
            ['date' => $this->localDate()],
            ['snapshot' => $snap]
        );
        return $snap;
    }

    public function syncSnapshotForBackdate(string $dateStr, array $items, int $direction): void
    {
        if ($dateStr === '' || $dateStr === $this->localDate() || empty($items)) {
            return;
        }
        $row = DailyStockSnapshot::find($dateStr);
        if (!$row || !is_array($row->snapshot)) {
            return;
        }
        $snap = $row->snapshot;
        $bagItems = $snap['bagItems'] ?? [];
        $retailItems = $snap['retailItems'] ?? [];

        foreach ($items as $item) {
            if (($item['mode'] ?? '') === 'karung') {
                $dq = $this->round2((float) ($item['stockDeducted'] ?? $item['qty'] ?? 0));
                if ($dq <= 0) {
                    continue;
                }
                foreach ($bagItems as &$b) {
                    if (($b['riceId'] ?? null) === ($item['riceId'] ?? null) || ($b['name'] ?? '') === ($item['riceName'] ?? '')) {
                        $b['stockBags'] = max(0.0, $this->round2((float) ($b['stockBags'] ?? 0) + $direction * $dq));
                        $b['totalItemBags'] = $this->round2($b['stockBags'] + (float) ($b['stockBagsIcih'] ?? 0));
                        $b['girangValue'] = (int) round($b['stockBags'] * (int) ($b['costPerBag'] ?? 0));
                        $b['bagsValue'] = $b['girangValue'] + (int) ($b['icihValue'] ?? 0);
                        break;
                    }
                }
                unset($b);
            } elseif (!empty($item['stockDeductions']) && is_array($item['stockDeductions'])) {
                foreach ($item['stockDeductions'] as $d) {
                    $dq = $this->round2((float) ($d['qty'] ?? 0));
                    if ($dq <= 0) {
                        continue;
                    }
                    foreach ($retailItems as &$r) {
                        if (($r['tierId'] ?? null) === ($d['tierId'] ?? null) || strtolower(trim((string) ($r['name'] ?? ''))) === strtolower(trim((string) ($d['tierName'] ?? '')))) {
                            $r['stockLiters'] = max(0.0, $this->round2((float) ($r['stockLiters'] ?? 0) + $direction * $dq));
                            $r['retailValue'] = (int) round($r['stockLiters'] * (int) ($r['pricePerLiter'] ?? 0));
                            break;
                        }
                    }
                    unset($r);
                }
            } else {
                $fallbackLiters = ($item['mode'] ?? '') === 'kg'
                    ? $this->round2((float) ($item['qty'] ?? 0) * self::DEFAULT_LITERS_PER_KG)
                    : (float) ($item['qty'] ?? 0);
                $dq = $this->round2((float) ($item['stockDeducted'] ?? $fallbackLiters));
                if ($dq <= 0) {
                    continue;
                }
                foreach ($retailItems as &$r) {
                    if (($r['tierId'] ?? null) === ($item['tierId'] ?? null) || strtolower(trim((string) ($r['name'] ?? ''))) === strtolower(trim((string) ($item['riceName'] ?? '')))) {
                        $r['stockLiters'] = max(0.0, $this->round2((float) ($r['stockLiters'] ?? 0) + $direction * $dq));
                        $r['stockKg'] = $this->round2($r['stockLiters'] / self::DEFAULT_LITERS_PER_KG);
                        $r['retailValue'] = (int) round($r['stockLiters'] * (int) ($r['pricePerLiter'] ?? 0));
                        break;
                    }
                }
                unset($r);
            }
        }

        $snap['bagItems'] = $bagItems;
        $snap['retailItems'] = $retailItems;
        $snap['totalBagsGirang'] = $this->round2(array_sum(array_column($bagItems, 'stockBags')));
        $snap['totalBagsIcih'] = $this->round2(array_sum(array_column($bagItems, 'stockBagsIcih')));
        $snap['totalBags'] = $this->round2($snap['totalBagsGirang'] + $snap['totalBagsIcih']);
        $snap['totalBagsGirangValue'] = (int) array_sum(array_column($bagItems, 'girangValue'));
        $snap['totalBagsIcihValue'] = (int) array_sum(array_column($bagItems, 'icihValue'));
        $snap['totalBagsValue'] = $snap['totalBagsGirangValue'] + $snap['totalBagsIcihValue'];
        $snap['totalLiters'] = $this->round2(array_sum(array_column($retailItems, 'stockLiters')));
        $snap['totalRetailKg'] = $this->round2($snap['totalLiters'] / self::DEFAULT_LITERS_PER_KG);
        $snap['totalRetailValue'] = (int) array_sum(array_column($retailItems, 'retailValue'));
        $snap['totalStockValue'] = $snap['totalBagsValue'] + $snap['totalRetailValue'];
        $snap['updatedAt'] = $this->localTime();

        $row->snapshot = $snap;
        $row->save();
    }

    public function getAllActiveDates(): array
    {
        $dates = collect([$this->localDate()])
            ->merge(Sale::query()->distinct()->pluck('date'))
            ->merge(Purchase::query()->distinct()->pluck('date'))
            ->merge(BagOpen::query()->distinct()->pluck('date'))
            ->merge(IcihTransfer::query()->distinct()->pluck('date'))
            ->merge(IcihPayment::query()->distinct()->pluck('date'))
            ->merge(CashOut::query()->distinct()->pluck('date'))
            ->merge(DailyCashOpening::query()->pluck('date'))
            ->merge(DailyStockSnapshot::query()->pluck('date'))
            ->filter()
            ->unique()
            ->sortDesc()
            ->values()
            ->all();

        return $dates;
    }

    public function computeDailyRecap(string $dateStr): array
    {
        $sales = Sale::with('items')->where('date', $dateStr)->get();
        $purchases = Purchase::where('date', $dateStr)->get();
        $bagOpens = BagOpen::where('date', $dateStr)->get();
        $cashOuts = CashOut::where('date', $dateStr)->get();

        $omzet = 0;
        $omzetCash = 0;
        $omzetNonCash = 0;
        $totalCost = 0;
        $grossProfit = 0;
        $literSold = 0.0;
        $literOmzet = 0;
        $kgSold = 0.0;
        $kgOmzet = 0;
        $bagSold = 0.0;
        $bagOmzet = 0;
        $byRice = [];

        foreach ($sales as $tx) {
            $tTotal = (int) $tx->total;
            $tCost = (int) $tx->total_cost;
            $tProfit = (int) $tx->total_profit;
            $omzet += $tTotal;
            $totalCost += $tCost;
            $grossProfit += $tProfit;
            if (($tx->payment_method ?: 'tunai') === 'tunai') {
                $omzetCash += $tTotal;
            } else {
                $omzetNonCash += $tTotal;
            }
            foreach ($tx->items as $item) {
                $key = $item->rice_name ?: 'Lainnya';
                if (!isset($byRice[$key])) {
                    $byRice[$key] = ['name' => $key, 'liters' => 0.0, 'kg' => 0.0, 'bags' => 0.0, 'omzet' => 0, 'cost' => 0, 'profit' => 0];
                }
                if ($item->mode === 'karung') {
                    $bagSold = $this->round2($bagSold + (float) $item->qty);
                    $bagOmzet += (int) $item->subtotal;
                    $byRice[$key]['bags'] = $this->round2($byRice[$key]['bags'] + (float) $item->qty);
                } elseif ($item->mode === 'kg') {
                    $kgSold = $this->round2($kgSold + (float) $item->qty);
                    $kgOmzet += (int) $item->subtotal;
                    $byRice[$key]['kg'] = $this->round2($byRice[$key]['kg'] + (float) $item->qty);
                } else {
                    $literSold = $this->round2($literSold + (float) $item->qty);
                    $literOmzet += (int) $item->subtotal;
                    $byRice[$key]['liters'] = $this->round2($byRice[$key]['liters'] + (float) $item->qty);
                }
                $byRice[$key]['omzet'] += (int) $item->subtotal;
                $byRice[$key]['cost'] += (int) $item->total_cost;
                $byRice[$key]['profit'] += (int) $item->profit;
            }
        }

        $purchaseBags = 0.0;
        $purchaseLiters = 0.0;
        $purchaseTotal = 0;
        foreach ($purchases as $p) {
            $purchaseBags = $this->round2($purchaseBags + (float) $p->bags);
            $purchaseLiters = $this->round2($purchaseLiters + (float) $p->added_liters);
            $purchaseTotal += (int) $p->total_buy;
        }

        $operationalExpense = 0;
        $nonOperationalCashOut = 0;
        $totalCashOut = 0;
        $cashOutByCategory = [];
        foreach ($cashOuts as $c) {
            $amt = (int) $c->amount;
            $totalCashOut += $amt;
            $catMeta = $this->getCategoryMeta((string) $c->category);
            $affects = (bool) $c->affects_profit;
            if ($affects) {
                $operationalExpense += $amt;
            } else {
                $nonOperationalCashOut += $amt;
            }
            $catKey = $c->category ?: 'lainnya';
            if (!isset($cashOutByCategory[$catKey])) {
                $cashOutByCategory[$catKey] = [
                    'id' => $catKey,
                    'label' => $catMeta['label'],
                    'affectsProfit' => $affects,
                    'total' => 0,
                    'count' => 0,
                ];
            }
            $cashOutByCategory[$catKey]['total'] += $amt;
            $cashOutByCategory[$catKey]['count'] += 1;
        }

        $openedBagsTotal = $this->round2((float) $bagOpens->sum('bags'));
        $openedLitersTotal = $this->round2((float) $bagOpens->sum('added_liters'));

        $openingCash = (int) (DailyCashOpening::find($dateStr)?->amount ?? 0);
        $estimatedNetProfit = $grossProfit - $operationalExpense;
        $netCashFlow = $omzetCash - $totalCashOut;
        $estimatedDrawerCash = $openingCash + $omzetCash - $totalCashOut;
        $profitMarginPct = $omzet > 0 ? $this->round2(($estimatedNetProfit / $omzet) * 100) : 0.0;

        $isToday = $dateStr === $this->localDate();
        $stockSnapshot = $isToday
            ? $this->buildStockSnapshot()
            : (DailyStockSnapshot::find($dateStr)?->snapshot ?? null);

        $byRiceValues = array_values($byRice);
        usort($byRiceValues, fn ($a, $b) => $b['omzet'] <=> $a['omzet']);
        $catValues = array_values($cashOutByCategory);
        usort($catValues, fn ($a, $b) => $b['total'] <=> $a['total']);

        return [
            'date' => $dateStr,
            'salesCount' => $sales->count(),
            'purchasesCount' => $purchases->count(),
            'bagOpensCount' => $bagOpens->count(),
            'cashOutsCount' => $cashOuts->count(),
            'omzet' => $omzet,
            'omzetCash' => $omzetCash,
            'omzetNonCash' => $omzetNonCash,
            'totalCost' => $totalCost,
            'grossProfit' => $grossProfit,
            'operationalExpense' => $operationalExpense,
            'nonOperationalCashOut' => $nonOperationalCashOut,
            'totalCashOut' => $totalCashOut,
            'estimatedNetProfit' => $estimatedNetProfit,
            'profitMarginPct' => $profitMarginPct,
            'openingCash' => $openingCash,
            'netCashFlow' => $netCashFlow,
            'estimatedDrawerCash' => $estimatedDrawerCash,
            'literSold' => $literSold,
            'literOmzet' => $literOmzet,
            'kgSold' => $kgSold,
            'kgOmzet' => $kgOmzet,
            'retailLitersEquivalent' => $this->round2($literSold + ($kgSold * self::DEFAULT_LITERS_PER_KG)),
            'retailOmzet' => $literOmzet + $kgOmzet,
            'bagSold' => $bagSold,
            'bagOmzet' => $bagOmzet,
            'purchaseBags' => $purchaseBags,
            'purchaseLiters' => $purchaseLiters,
            'purchaseTotal' => $purchaseTotal,
            'openedBagsTotal' => $openedBagsTotal,
            'openedLitersTotal' => $openedLitersTotal,
            'stockSnapshot' => $stockSnapshot,
            'byRice' => $byRiceValues,
            'cashOutByCategory' => $catValues,
        ];
    }

    public function buildFullState(AppUser $authUser): array
    {
        $isOwner = $authUser->role === 'owner';
        $this->saveTodaySnapshot();

        $storeName = AppSetting::getValue('store_name', 'DUTA BERAS SRIKANDI');
        $riceTypes = RiceType::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (RiceType $r) => $r->toApiArray($isOwner))->values()->all();
        $retailTiers = RetailTier::orderBy('price_per_liter')->orderBy('id')->get()
            ->map(fn (RetailTier $t) => $t->toApiArray($isOwner))->values()->all();
        $sales = Sale::with('items')->orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (Sale $s) => $s->toApiArray($isOwner))->values()->all();
        $bagOpens = BagOpen::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (BagOpen $b) => $b->toApiArray($isOwner))->values()->all();
        $icihTransfers = IcihTransfer::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (IcihTransfer $t) => $t->toApiArray())->values()->all();
        $cashOuts = CashOut::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (CashOut $c) => $c->toApiArray())->values()->all();
        $stockCashRequests = StockCashRequest::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (StockCashRequest $r) => $r->toApiArray())->values()->all();
        $dailyCashOpenings = DailyCashOpening::all()->pluck('amount', 'date')->all();

        if (!$isOwner) {
            return [
                'version' => 5,
                'storeName' => $storeName,
                'riceTypes' => $riceTypes,
                'retailTiers' => $retailTiers,
                'sales' => $sales,
                'purchases' => [],
                'bagOpens' => $bagOpens,
                'icihTransfers' => $icihTransfers,
                'icihPayments' => [],
                'cashOuts' => $cashOuts,
                'stockCashRequests' => $stockCashRequests,
                'dailyCashOpenings' => $dailyCashOpenings,
                'dailyStockSnapshots' => (object) [],
                'expenseCategories' => self::EXPENSE_CATEGORIES,
                'dailyRecaps' => [],
                'currentUser' => $authUser->toPublicArray(),
            ];
        }

        $purchases = Purchase::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (Purchase $p) => $p->toApiArray())->values()->all();
        $icihPayments = IcihPayment::orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn (IcihPayment $p) => $p->toApiArray())->values()->all();
        $snapshots = DailyStockSnapshot::all()->pluck('snapshot', 'date')->all();
        $dates = $this->getAllActiveDates();
        $dailyRecaps = array_map(fn (string $d) => $this->computeDailyRecap($d), $dates);
        $users = AppUser::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (AppUser $u) => $u->toPublicArray())->values()->all();

        return [
            'version' => 5,
            'storeName' => $storeName,
            'riceTypes' => $riceTypes,
            'retailTiers' => $retailTiers,
            'sales' => $sales,
            'purchases' => $purchases,
            'bagOpens' => $bagOpens,
            'icihTransfers' => $icihTransfers,
            'icihPayments' => $icihPayments,
            'cashOuts' => $cashOuts,
            'stockCashRequests' => $stockCashRequests,
            'dailyCashOpenings' => $dailyCashOpenings,
            'dailyStockSnapshots' => $snapshots,
            'users' => $users,
            'currentUser' => $authUser->toPublicArray(),
            'expenseCategories' => self::EXPENSE_CATEGORIES,
            'dailyRecaps' => $dailyRecaps,
        ];
    }

    public function importJsonBackup(array $data, AuthTokenService $authService): array
    {
        return DB::transaction(function () use ($data, $authService) {
            if (!empty($data['storeName'])) {
                AppSetting::setValue('store_name', (string) $data['storeName']);
            }
            if (!empty($data['authSecret']) && strlen((string) $data['authSecret']) >= 16) {
                if (!AppSetting::getValue('auth_secret')) {
                    AppSetting::setValue('auth_secret', (string) $data['authSecret']);
                }
            }

            SaleItem::query()->delete();
            Sale::query()->delete();
            Purchase::query()->delete();
            BagOpen::query()->delete();
            IcihTransfer::query()->delete();
            IcihPayment::query()->delete();
            CashOut::query()->delete();
            StockCashRequest::query()->delete();
            DailyCashOpening::query()->delete();
            DailyStockSnapshot::query()->delete();
            RiceType::query()->delete();
            RetailTier::query()->delete();

            foreach (($data['riceTypes'] ?? []) as $r) {
                $kg = max(0.1, $this->round2((float) ($r['kgPerBag'] ?? self::DEFAULT_KG_PER_BAG)));
                RiceType::create([
                    'id' => (string) ($r['id'] ?? ('r' . uniqid())),
                    'name' => trim((string) ($r['name'] ?? 'Beras')),
                    'kg_per_bag' => $kg,
                    'liters_per_kg' => self::DEFAULT_LITERS_PER_KG,
                    'liters_per_bag' => $this->round2($kg * self::DEFAULT_LITERS_PER_KG),
                    'cost_per_bag' => max(0, (int) round((float) ($r['costPerBag'] ?? 0))),
                    'sell_per_bag' => max(0, (int) round((float) ($r['sellPerBag'] ?? 0))),
                    'sell_per_liter' => max(0, (int) round((float) ($r['sellPerLiter'] ?? 0))),
                    'stock_bags' => max(0.0, $this->round2((float) ($r['stockBags'] ?? 0))),
                    'stock_bags_icih' => max(0.0, $this->round2((float) ($r['stockBagsIcih'] ?? 0))),
                ]);
            }

            foreach (($data['retailTiers'] ?? []) as $t) {
                $liters = max(0.0, $this->round2((float) ($t['stockLiters'] ?? 0)));
                $avgCost = max(0, (int) round((float) ($t['avgCostPerLiter'] ?? 0)));
                $costVal = $liters > 0
                    ? ((float) ($t['stockCostValue'] ?? 0) > 0 ? $this->round2((float) $t['stockCostValue']) : $this->round2($liters * $avgCost))
                    : 0.0;
                RetailTier::create([
                    'id' => (string) ($t['id'] ?? ('t' . uniqid())),
                    'name' => trim((string) ($t['name'] ?? 'Eceran')),
                    'price_per_liter' => max(0, (int) round((float) ($t['pricePerLiter'] ?? 0))),
                    'avg_cost_per_liter' => $avgCost,
                    'stock_liters' => $liters,
                    'stock_cost_value' => $costVal,
                    'mix_notes' => trim((string) ($t['mixNotes'] ?? '')),
                ]);
            }

            foreach (array_reverse($data['sales'] ?? []) as $s) {
                $sale = Sale::create([
                    'id' => (string) ($s['id'] ?? ('TRX-' . uniqid())),
                    'date' => (string) ($s['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($s['timestamp'] ?? '00:00'),
                    'source' => $s['source'] ?? null,
                    'linked_icih_payment_id' => $s['linkedIcihPaymentId'] ?? null,
                    'customer_name' => (string) ($s['customerName'] ?? ''),
                    'cashier_name' => (string) ($s['cashierName'] ?? ''),
                    'cashier_role' => (string) ($s['cashierRole'] ?? ''),
                    'payment_method' => ($s['paymentMethod'] ?? 'tunai') === 'transfer' ? 'transfer' : 'tunai',
                    'total' => (int) round((float) ($s['total'] ?? 0)),
                    'total_cost' => (int) round((float) ($s['totalCost'] ?? 0)),
                    'total_profit' => (int) round((float) ($s['totalProfit'] ?? 0)),
                    'received' => (int) round((float) ($s['received'] ?? $s['cashReceived'] ?? $s['total'] ?? 0)),
                    'change_amount' => (int) round((float) ($s['change'] ?? 0)),
                    'note' => $s['note'] ?? null,
                ]);
                foreach (($s['items'] ?? []) as $it) {
                    $rawItMode = strtolower((string) ($it['mode'] ?? 'liter'));
                    $itMode = in_array($rawItMode, ['karung', 'kg', 'liter'], true) ? $rawItMode : 'liter';
                    $defaultUnit = $itMode === 'karung' ? 'Karung' : ($itMode === 'kg' ? 'Kg' : 'Liter');
                    SaleItem::create([
                        'sale_id' => $sale->id,
                        'rice_id' => $it['riceId'] ?? null,
                        'tier_id' => $it['tierId'] ?? null,
                        'rice_name' => (string) ($it['riceName'] ?? 'Beras'),
                        'mode' => $itMode,
                        'qty' => $this->round2((float) ($it['qty'] ?? 1)),
                        'unit' => (string) ($it['unit'] ?? $defaultUnit),
                        'price_per_unit' => (int) round((float) ($it['pricePerUnit'] ?? 0)),
                        'cost_per_unit' => (int) round((float) ($it['costPerUnit'] ?? 0)),
                        'subtotal' => (int) round((float) ($it['subtotal'] ?? 0)),
                        'total_cost' => (int) round((float) ($it['totalCost'] ?? 0)),
                        'profit' => (int) round((float) ($it['profit'] ?? 0)),
                        'stock_before' => $it['stockBefore'] ?? null,
                        'stock_after' => $it['stockAfter'] ?? null,
                        'total_retail_before' => $it['totalRetailBefore'] ?? null,
                        'total_retail_after' => $it['totalRetailAfter'] ?? null,
                        'stock_deducted' => $it['stockDeducted'] ?? null,
                        'stock_deductions' => $it['stockDeductions'] ?? null,
                        'unfulfilled_liters' => (float) ($it['unfulfilledLiters'] ?? 0),
                    ]);
                }
            }

            foreach (array_reverse($data['purchases'] ?? []) as $p) {
                $kg = max(0.1, $this->round2((float) ($p['kgPerBag'] ?? self::DEFAULT_KG_PER_BAG)));
                Purchase::create([
                    'id' => (string) ($p['id'] ?? ('BLI-' . uniqid())),
                    'date' => (string) ($p['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($p['timestamp'] ?? '00:00'),
                    'rice_id' => $p['riceId'] ?? null,
                    'rice_name' => (string) ($p['riceName'] ?? 'Beras'),
                    'supplier_name' => (string) ($p['supplierName'] ?? ''),
                    'bags' => $this->round2((float) ($p['bags'] ?? 0)),
                    'kg_per_bag' => $kg,
                    'liters_per_kg' => self::DEFAULT_LITERS_PER_KG,
                    'liters_per_bag' => $this->round2($kg * self::DEFAULT_LITERS_PER_KG),
                    'added_liters' => $this->round2((float) ($p['addedLiters'] ?? 0)),
                    'price_per_bag' => (int) round((float) ($p['pricePerBag'] ?? 0)),
                    'cost_per_liter' => (int) round((float) ($p['costPerLiter'] ?? 0)),
                    'total_buy' => (int) round((float) ($p['totalBuy'] ?? 0)),
                    'payment_source' => (string) ($p['paymentSource'] ?? 'owner_bank'),
                    'payment_source_label' => (string) ($p['paymentSourceLabel'] ?? ''),
                    'paid_from_cash' => (bool) ($p['paidFromCash'] ?? false),
                    'linked_cash_out_id' => $p['linkedCashOutId'] ?? null,
                ]);
            }

            foreach (array_reverse($data['bagOpens'] ?? []) as $b) {
                BagOpen::create([
                    'id' => (string) ($b['id'] ?? ('BKA-' . uniqid())),
                    'date' => (string) ($b['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($b['timestamp'] ?? '00:00'),
                    'rice_id' => $b['riceId'] ?? null,
                    'rice_name' => (string) ($b['riceName'] ?? 'Beras'),
                    'tier_id' => $b['tierId'] ?? null,
                    'tier_name' => (string) ($b['tierName'] ?? ''),
                    'tier_price_per_liter' => (int) round((float) ($b['tierPricePerLiter'] ?? 0)),
                    'bags' => $this->round2((float) ($b['bags'] ?? 1)),
                    'kg_per_bag' => $this->round2((float) ($b['kgPerBag'] ?? self::DEFAULT_KG_PER_BAG)),
                    'liters_per_bag' => $this->round2((float) ($b['litersPerBag'] ?? 31.25)),
                    'added_liters' => $this->round2((float) ($b['addedLiters'] ?? 0)),
                    'added_value' => (int) round((float) ($b['addedValue'] ?? 0)),
                    'prev_avg_cost' => (int) round((float) ($b['prevAvgCost'] ?? 0)),
                    'new_avg_cost' => (int) round((float) ($b['newAvgCost'] ?? 0)),
                    'note' => (string) ($b['note'] ?? ''),
                    'cashier_name' => (string) ($b['cashierName'] ?? ''),
                    'stock_bags_after' => $this->round2((float) ($b['stockBagsAfter'] ?? 0)),
                    'stock_liters_after' => $this->round2((float) ($b['stockLitersAfter'] ?? 0)),
                    'edited_at' => $b['editedAt'] ?? null,
                    'edited_by' => $b['editedBy'] ?? null,
                ]);
            }

            foreach (array_reverse($data['icihTransfers'] ?? []) as $t) {
                IcihTransfer::create([
                    'id' => (string) ($t['id'] ?? ('TRF-' . uniqid())),
                    'date' => (string) ($t['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($t['timestamp'] ?? '00:00'),
                    'rice_id' => $t['riceId'] ?? null,
                    'rice_name' => (string) ($t['riceName'] ?? 'Beras'),
                    'bags' => $this->round2((float) ($t['bags'] ?? 1)),
                    'kg_per_bag' => $this->round2((float) ($t['kgPerBag'] ?? self::DEFAULT_KG_PER_BAG)),
                    'note' => (string) ($t['note'] ?? ''),
                    'cashier_name' => (string) ($t['cashierName'] ?? ''),
                    'stock_girang_after' => $this->round2((float) ($t['stockGirangAfter'] ?? 0)),
                    'stock_icih_after' => $this->round2((float) ($t['stockIcihAfter'] ?? 0)),
                ]);
            }

            foreach (array_reverse($data['icihPayments'] ?? []) as $p) {
                IcihPayment::create([
                    'id' => (string) ($p['id'] ?? ('ICH-' . uniqid())),
                    'date' => (string) ($p['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($p['timestamp'] ?? '00:00'),
                    'rice_id' => $p['riceId'] ?? null,
                    'rice_name' => (string) ($p['riceName'] ?? 'Beras'),
                    'bags' => $this->round2((float) ($p['bags'] ?? 1)),
                    'cost_per_bag' => (int) round((float) ($p['costPerBag'] ?? 0)),
                    'spread_per_bag' => (int) round((float) ($p['spreadPerBag'] ?? self::DEFAULT_ICIH_SPREAD)),
                    'price_per_bag' => (int) round((float) ($p['pricePerBag'] ?? 0)),
                    'total_omzet' => (int) round((float) ($p['totalOmzet'] ?? 0)),
                    'total_cost' => (int) round((float) ($p['totalCost'] ?? 0)),
                    'total_spread' => (int) round((float) ($p['totalSpread'] ?? 0)),
                    'payment_method' => ($p['paymentMethod'] ?? 'tunai') === 'transfer' ? 'transfer' : 'tunai',
                    'note' => (string) ($p['note'] ?? ''),
                    'cashier_name' => (string) ($p['cashierName'] ?? ''),
                    'linked_sale_id' => $p['linkedSaleId'] ?? null,
                    'stock_icih_after' => $this->round2((float) ($p['stockIcihAfter'] ?? 0)),
                ]);
            }

            foreach (array_reverse($data['cashOuts'] ?? []) as $c) {
                $catMeta = $this->getCategoryMeta((string) ($c['category'] ?? 'operasional'));
                CashOut::create([
                    'id' => (string) ($c['id'] ?? ('KAS-' . uniqid())),
                    'date' => (string) ($c['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($c['timestamp'] ?? '00:00'),
                    'category' => $catMeta['id'],
                    'affects_profit' => isset($c['affectsProfit']) ? (bool) $c['affectsProfit'] : $catMeta['affectsProfit'],
                    'amount' => (int) round((float) ($c['amount'] ?? 0)),
                    'note' => (string) ($c['note'] ?? '-'),
                    'cashier_name' => (string) ($c['cashierName'] ?? ''),
                    'updated_by' => $c['updatedBy'] ?? null,
                    'linked_purchase_id' => $c['linkedPurchaseId'] ?? null,
                    'approval_request_id' => $c['approvalRequestId'] ?? null,
                    'approved_by' => $c['approvedBy'] ?? null,
                ]);
            }

            foreach (array_reverse($data['stockCashRequests'] ?? []) as $r) {
                StockCashRequest::create([
                    'id' => (string) ($r['id'] ?? ('IZN-' . uniqid())),
                    'date' => (string) ($r['date'] ?? $this->localDate()),
                    'timestamp' => (string) ($r['timestamp'] ?? '00:00'),
                    'requested_by' => (string) ($r['requestedBy'] ?? ''),
                    'requested_by_id' => (string) ($r['requestedById'] ?? ''),
                    'amount' => (int) round((float) ($r['amount'] ?? 0)),
                    'note' => (string) ($r['note'] ?? ''),
                    'status' => (string) ($r['status'] ?? 'pending'),
                    'decided_by' => (string) ($r['decidedBy'] ?? ''),
                    'decided_at' => (string) ($r['decidedAt'] ?? ''),
                    'decision_note' => (string) ($r['decisionNote'] ?? ''),
                    'used_cash_out_id' => $r['usedCashOutId'] ?? null,
                    'used_at' => $r['usedAt'] ?? null,
                ]);
            }

            foreach (($data['dailyCashOpenings'] ?? []) as $d => $amt) {
                if (is_string($d) && $d !== '') {
                    DailyCashOpening::updateOrCreate(['date' => $d], ['amount' => max(0, (int) round((float) $amt))]);
                }
            }

            foreach (($data['dailyStockSnapshots'] ?? []) as $d => $snap) {
                if (is_string($d) && $d !== '' && is_array($snap)) {
                    DailyStockSnapshot::updateOrCreate(['date' => $d], ['snapshot' => $snap]);
                }
            }

            if (!empty($data['users']) && is_array($data['users'])) {
                foreach ($data['users'] as $u) {
                    $username = trim((string) ($u['username'] ?? ''));
                    if ($username === '') {
                        continue;
                    }
                    $role = ($u['role'] ?? 'kasir') === 'owner' ? 'owner' : 'kasir';
                    $hash = !empty($u['passwordHash'])
                        ? (string) $u['passwordHash']
                        : $authService->hashPassword($username, (string) ($u['password'] ?? '123456'));
                    AppUser::updateOrCreate(
                        ['id' => (string) ($u['id'] ?? ('u_' . strtolower($username)))],
                        [
                            'username' => $username,
                            'role' => $role,
                            'label' => trim((string) ($u['label'] ?? ($role === 'owner' ? 'Owner Toko' : 'Kasir'))),
                            'password_hash' => $hash,
                        ]
                    );
                }
            }

            $this->saveTodaySnapshot();

            return [
                'ok' => true,
                'riceCount' => RiceType::count(),
                'salesCount' => Sale::count(),
            ];
        });
    }
}
