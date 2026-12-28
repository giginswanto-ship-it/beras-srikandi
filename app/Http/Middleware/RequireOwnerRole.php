<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireOwnerRole
{
    public function handle(Request $request, Closure $next): Response
    {
        if (!$request->attributes->get('isOwner', false)) {
            return response()->json(['error' => 'Akses ditolak: fitur ini khusus Owner Toko'], 403);
        }
        return $next($request);
    }
}
