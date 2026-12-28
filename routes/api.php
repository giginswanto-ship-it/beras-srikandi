<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\InventoryController;
use App\Http\Controllers\Api\StateController;
use App\Http\Controllers\Api\TransactionController;
use Illuminate\Support\Facades\Route;

// Public endpoints
Route::get('/health', [AuthController::class, 'health']);
Route::post('/auth/login', [AuthController::class, 'login']);

// Authenticated endpoints (Kasir & Owner)
Route::middleware('api.token')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/change-password', [AuthController::class, 'changePassword']);

    Route::get('/state', [StateController::class, 'state']);
    Route::get('/printers', [StateController::class, 'printers']);
    Route::post('/print-thermal', [StateController::class, 'printThermal']);

    // Penjualan, Buka Karung, Pindah Icih, Kas Keluar, Saldo Awal, & Permintaan Izin Belanja Stok
    Route::post('/sales', [TransactionController::class, 'createSale']);
    Route::post('/open-bag', [InventoryController::class, 'createBagOpen']);
    Route::put('/open-bag/{id}', [InventoryController::class, 'updateBagOpen']);
    Route::delete('/open-bag/{id}', [InventoryController::class, 'deleteBagOpen']);

    Route::post('/icih/transfer', [InventoryController::class, 'createIcihTransfer']);
    Route::delete('/icih/transfer/{id}', [InventoryController::class, 'deleteIcihTransfer']);

    Route::post('/cashouts', [TransactionController::class, 'createCashOut']);
    Route::put('/cashouts/{id}', [TransactionController::class, 'updateCashOut']);
    Route::post('/opening-cash', [TransactionController::class, 'saveOpeningCash']);

    Route::post('/stock-cash-requests', [TransactionController::class, 'createStockCashRequest']);
    Route::delete('/stock-cash-requests/{id}', [TransactionController::class, 'deleteStockCashRequest']);

    // Owner-only endpoints
    Route::middleware('api.owner')->group(function () {
        Route::get('/users', [AuthController::class, 'listUsers']);
        Route::post('/users', [AuthController::class, 'createUser']);
        Route::put('/users/{id}', [AuthController::class, 'updateUser']);
        Route::delete('/users/{id}', [AuthController::class, 'deleteUser']);

        Route::get('/recap', [StateController::class, 'recap']);
        Route::post('/import', [StateController::class, 'import']);

        Route::post('/rice', [InventoryController::class, 'createRice']);
        Route::put('/rice/{id}', [InventoryController::class, 'updateRice']);
        Route::delete('/rice/{id}', [InventoryController::class, 'deleteRice']);

        Route::post('/retail-tiers', [InventoryController::class, 'createRetailTier']);
        Route::put('/retail-tiers/{id}', [InventoryController::class, 'updateRetailTier']);
        Route::delete('/retail-tiers/{id}', [InventoryController::class, 'deleteRetailTier']);

        Route::delete('/sales/{id}', [TransactionController::class, 'deleteSale']);

        Route::post('/purchases', [InventoryController::class, 'createPurchase']);
        Route::delete('/purchases/{id}', [InventoryController::class, 'deletePurchase']);

        Route::post('/icih/payment', [InventoryController::class, 'createIcihPayment']);
        Route::delete('/icih/payment/{id}', [InventoryController::class, 'deleteIcihPayment']);

        Route::delete('/cashouts/{id}', [TransactionController::class, 'deleteCashOut']);
        Route::post('/stock-cash-requests/{id}/decide', [TransactionController::class, 'decideStockCashRequest']);
    });
});
