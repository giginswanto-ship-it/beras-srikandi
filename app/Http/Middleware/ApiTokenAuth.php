<?php

namespace App\Http\Middleware;

use App\Services\AuthTokenService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ApiTokenAuth
{
    public function __construct(private readonly AuthTokenService $authService)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $this->authService->verifyBearerHeader($request->header('Authorization'));
        if (!$user) {
            return response()->json(['error' => 'Silakan login terlebih dahulu'], 401);
        }

        $request->attributes->set('authUser', $user);
        $request->attributes->set('isOwner', $user->role === 'owner');
        return $next($request);
    }
}
