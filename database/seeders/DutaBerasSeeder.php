<?php

namespace Database\Seeders;

use App\Models\AppSetting;
use App\Models\AppUser;
use App\Models\RetailTier;
use App\Models\RiceType;
use App\Services\AuthTokenService;
use App\Services\InventoryService;
use Illuminate\Database\Seeder;

class DutaBerasSeeder extends Seeder
{
    public function run(): void
    {
        $auth = app(AuthTokenService::class);
        $inv = app(InventoryService::class);

        $jsonPath = base_path('data/database.json');
        if (file_exists($jsonPath) && RiceType::count() === 0 && AppUser::count() === 0) {
            $parsed = json_decode((string) file_get_contents($jsonPath), true);
            if (is_array($parsed) && !empty($parsed['riceTypes'])) {
                $inv->importJsonBackup($parsed, $auth);
            }
        }

        AppSetting::firstOrCreate(['key' => 'store_name'], ['value' => 'DUTA BERAS SRIKANDI']);
        $auth->getAuthSecret();

        if (AppUser::count() === 0) {
            AppUser::create([
                'id' => 'u_owner',
                'username' => 'Tika',
                'role' => 'owner',
                'label' => 'Owner Toko',
                'password_hash' => $auth->hashPassword('Tika', '220717'),
            ]);
            AppUser::create([
                'id' => 'u_kasir',
                'username' => 'encum',
                'role' => 'kasir',
                'label' => 'Kasir',
                'password_hash' => $auth->hashPassword('encum', '123123'),
            ]);
        }

        if (RiceType::count() === 0) {
            $defaults = [
                ['id' => 'r1', 'name' => 'Pandan Wangi', 'cost' => 360000, 'sell' => 390000, 'bags' => 3],
                ['id' => 'r2', 'name' => 'Setra Ramos / IR64', 'cost' => 315000, 'sell' => 340000, 'bags' => 5],
                ['id' => 'r3', 'name' => 'Rojo Lele', 'cost' => 335000, 'sell' => 365000, 'bags' => 2],
                ['id' => 'r4', 'name' => 'Beras Pulen Super', 'cost' => 325000, 'sell' => 350000, 'bags' => 4],
            ];
            foreach ($defaults as $r) {
                RiceType::create([
                    'id' => $r['id'],
                    'name' => $r['name'],
                    'kg_per_bag' => 25,
                    'liters_per_kg' => 1.25,
                    'liters_per_bag' => 31.25,
                    'cost_per_bag' => $r['cost'],
                    'sell_per_bag' => $r['sell'],
                    'sell_per_liter' => 0,
                    'stock_bags' => $r['bags'],
                    'stock_bags_icih' => 0,
                ]);
            }
        }

        if (RetailTier::count() === 0) {
            $tiers = [
                ['id' => 't1', 'name' => 'Eceran Rp 12.000', 'price' => 12000, 'cost' => 10080, 'liters' => 31.25, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't2', 'name' => 'Eceran Rp 12.500', 'price' => 12500, 'cost' => 10560, 'liters' => 31.25, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't3', 'name' => 'Eceran Rp 13.000', 'price' => 13000, 'cost' => 10880, 'liters' => 31.25, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't4', 'name' => 'Eceran Rp 13.500', 'price' => 13500, 'cost' => 11120, 'liters' => 31.25, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't5', 'name' => 'Eceran Rp 14.000', 'price' => 14000, 'cost' => 11520, 'liters' => 0, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't6', 'name' => 'Eceran Rp 15.000', 'price' => 15000, 'cost' => 12500, 'liters' => 0, 'note' => 'Siap diisi / mix karung'],
                ['id' => 't7', 'name' => 'Eceran Rp 22.000', 'price' => 22000, 'cost' => 18500, 'liters' => 0, 'note' => 'Beras Khusus / Ketan / Merah'],
            ];
            foreach ($tiers as $t) {
                RetailTier::create([
                    'id' => $t['id'],
                    'name' => $t['name'],
                    'price_per_liter' => $t['price'],
                    'avg_cost_per_liter' => $t['cost'],
                    'stock_liters' => $t['liters'],
                    'stock_cost_value' => round($t['liters'] * $t['cost'], 2),
                    'mix_notes' => $t['note'],
                ]);
            }
        }

        $inv->saveTodaySnapshot();
    }
}
