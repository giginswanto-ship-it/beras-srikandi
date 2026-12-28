<?php

namespace Tests\Feature;

use Database\Seeders\DutaBerasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DutaBerasApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DutaBerasSeeder::class);
    }

    private function loginAs(string $username, string $password): string
    {
        $res = $this->postJson('/api/auth/login', [
            'username' => $username,
            'password' => $password,
        ]);
        $res->assertStatus(200);
        return (string) $res->json('token');
    }

    public function test_home_view_and_health_endpoint(): void
    {
        $this->get('/')->assertStatus(200)->assertSee('DUTA BERAS SRIKANDI');
        $this->getJson('/api/health')
            ->assertStatus(200)
            ->assertJsonPath('ok', true);
    }

    public function test_retail_sale_deducts_stock_for_all_accounts_and_handles_zero_tier(): void
    {
        $kTok = $this->loginAs('encum', '123123');
        $oTok = $this->loginAs('Tika', '220717');

        // Buka 1 karung (25 kg = 31,25 L) ke t1 -> total literan jadi 156,25 L (t5 & t6 masih 0 L)
        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/open-bag', ['riceId' => 'r1', 'tierId' => 't1', 'bags' => 1])
            ->assertStatus(201);

        // Jual 25 L dari kotak yang stoknya 0 L (t5: 10L + t6: 15L)
        $sale = $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/sales', [
                'paymentMethod' => 'tunai',
                'items' => [
                    ['mode' => 'liter', 'tierId' => 't5', 'qty' => 10, 'pricePerUnit' => 14000],
                    ['mode' => 'liter', 'tierId' => 't6', 'qty' => 15, 'pricePerUnit' => 15000],
                ],
            ]);
        $sale->assertStatus(201);
        $saleId = $sale->json('sale.id');

        // Cek stok eceran berkurang tepat menjadi 131,25 L di akun Kasir DAN Owner
        $kState = $this->withHeader('Authorization', 'Bearer ' . $kTok)->getJson('/api/state')->assertStatus(200);
        $oState = $this->withHeader('Authorization', 'Bearer ' . $oTok)->getJson('/api/state')->assertStatus(200);

        $kTotal = round(collect($kState->json('retailTiers'))->sum('stockLiters'), 2);
        $oTotal = round(collect($oState->json('retailTiers'))->sum('stockLiters'), 2);
        $this->assertEquals(131.25, $kTotal);
        $this->assertEquals(131.25, $oTotal);
        $this->assertEquals(131.25, $oState->json('dailyRecaps.0.stockSnapshot.totalLiters'));

        // Hapus transaksi -> stok kembali tepat ke 156,25 L
        $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->deleteJson("/api/sales/{$saleId}?restoreStock=true")
            ->assertStatus(200);

        $oRestored = $this->withHeader('Authorization', 'Bearer ' . $oTok)->getJson('/api/state')->assertStatus(200);
        $this->assertEquals(156.25, round(collect($oRestored->json('retailTiers'))->sum('stockLiters'), 2));
    }

    public function test_mix_cost_calculation_1kg_1_25L_and_exact_11413(): void
    {
        $oTok = $this->loginAs('Tika', '220717');
        $kTok = $this->loginAs('encum', '123123');

        $riceA = $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/rice', [
                'name' => 'Beras Mix A',
                'kgPerBag' => 25,
                'costPerBag' => 350000,
                'sellPerBag' => 380000,
                'stockBags' => 2,
            ])->assertStatus(201)->json('rice');

        $riceB = $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/rice', [
                'name' => 'Beras Mix B',
                'kgPerBag' => 25,
                'costPerBag' => 370000,
                'sellPerBag' => 400000,
                'stockBags' => 1,
            ])->assertStatus(201)->json('rice');

        $this->assertEquals(31.25, $riceA['litersPerBag']);
        $this->assertEquals(31.25, $riceB['litersPerBag']);

        // Mix 2 karung A (Rp 700.000) + 1 karung B (Rp 370.000) ke kotak kosong t5
        $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/open-bag', ['riceId' => $riceA['id'], 'tierId' => 't5', 'bags' => 2])
            ->assertStatus(201);

        $m2 = $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/open-bag', ['riceId' => $riceB['id'], 'tierId' => 't5', 'bags' => 1])
            ->assertStatus(201);

        $this->assertEquals(93.75, $m2->json('tier.stockLiters'));
        $this->assertEquals(1070000, $m2->json('tier.stockCostValue'));
        $this->assertEquals(11413, $m2->json('tier.avgCostPerLiter'));

        // Modal tetap tersembunyi dari akun Kasir
        $kState = $this->withHeader('Authorization', 'Bearer ' . $kTok)->getJson('/api/state')->assertStatus(200);
        $kT5 = collect($kState->json('retailTiers'))->firstWhere('id', 't5');
        $this->assertEquals(0, $kT5['avgCostPerLiter']);
        $this->assertEquals(0, $kT5['stockCostValue']);
    }

    public function test_bu_kartika_approval_workflow_for_belanja_stok_tunai(): void
    {
        $kTok = $this->loginAs('encum', '123123');
        $oTok = $this->loginAs('Tika', '220717');

        // Tanpa izin -> 403
        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/cashouts', ['category' => 'belanja_stok', 'amount' => 350000, 'note' => 'Beli beras'])
            ->assertStatus(403);

        // Kirim permintaan -> ditolak -> tetap 403
        $req1 = $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/stock-cash-requests', ['amount' => 350000, 'note' => 'Beli 1 karung'])
            ->assertStatus(201)->json('request');

        $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson("/api/stock-cash-requests/{$req1['id']}/decide", ['decision' => 'rejected'])
            ->assertStatus(200)
            ->assertJsonPath('request.status', 'rejected');

        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/cashouts', ['category' => 'belanja_stok', 'amount' => 350000, 'note' => 'Beli beras'])
            ->assertStatus(403);

        // Kirim ulang -> Ya Diizinkan -> berhasil 201 -> tidak bisa dipakai 2 kali
        $req2 = $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/stock-cash-requests', ['amount' => 350000, 'note' => 'Beli 1 karung'])
            ->assertStatus(201)->json('request');

        $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson("/api/stock-cash-requests/{$req2['id']}/decide", ['decision' => 'approved'])
            ->assertStatus(200)
            ->assertJsonPath('request.status', 'approved');

        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/cashouts', [
                'category' => 'belanja_stok',
                'amount' => 350000,
                'note' => 'Beli 1 karung',
                'approvalRequestId' => $req2['id'],
            ])
            ->assertStatus(201);

        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/cashouts', ['category' => 'belanja_stok', 'amount' => 350000, 'note' => 'Beli lagi'])
            ->assertStatus(403);
    }

    public function test_purchase_and_icih_transfer_payment_flow(): void
    {
        $kTok = $this->loginAs('encum', '123123');
        $oTok = $this->loginAs('Tika', '220717');

        // Belanja supplier 2 karung r1 (owner)
        $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/purchases', [
                'riceId' => 'r1',
                'bags' => 2,
                'kgPerBag' => 25,
                'pricePerBag' => 360000,
                'sellPerBag' => 390000,
                'paymentSource' => 'owner_bank',
            ])->assertStatus(201);

        // Pindah 2 karung r1 ke Warung Icih (kasir)
        $this->withHeader('Authorization', 'Bearer ' . $kTok)
            ->postJson('/api/icih/transfer', ['riceId' => 'r1', 'bags' => 2])
            ->assertStatus(201)
            ->assertJsonPath('rice.stockBagsIcih', 2);

        // Terima pembayaran 1 karung dari Warung Icih dengan spread Rp 5.000 (owner)
        $pay = $this->withHeader('Authorization', 'Bearer ' . $oTok)
            ->postJson('/api/icih/payment', ['riceId' => 'r1', 'bags' => 1, 'spreadPerBag' => 5000])
            ->assertStatus(201);

        $this->assertEquals(365000, $pay->json('payment.totalOmzet'));
        $this->assertEquals(5000, $pay->json('payment.totalSpread'));
        $this->assertEquals(1, $pay->json('rice.stockBagsIcih'));
    }
}
