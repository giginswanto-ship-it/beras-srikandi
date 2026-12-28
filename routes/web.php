<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return response()->view('app')
        ->header('Cache-Control', 'no-store, no-cache, must-revalidate');
});
