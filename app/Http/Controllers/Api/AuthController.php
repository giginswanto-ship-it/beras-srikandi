<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppUser;
use App\Services\AuthTokenService;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuthController extends Controller
{
    public function __construct(
        private readonly AuthTokenService $auth,
        private readonly InventoryService $inv
    ) {
    }

    public function health(): JsonResponse
    {
        return response()->json([
            'ok' => true,
            'framework' => 'Laravel ' . app()->version(),
            'database' => config('database.default'),
            'serverTime' => now()->toIso8601String(),
            'localDate' => $this->inv->localDate(),
        ]);
    }

    public function login(Request $request): JsonResponse
    {
        $username = trim((string) $request->input('username', ''));
        $password = (string) $request->input('password', '');
        if ($username === '' || $password === '') {
            return response()->json(['error' => 'Username dan password wajib diisi'], 400);
        }

        $user = AppUser::whereRaw('LOWER(username) = ?', [strtolower($username)])->first();
        $expectedHash = $this->auth->hashPassword($user ? $user->username : $username, $password);
        if (!$user || !hash_equals($user->password_hash, $expectedHash)) {
            return response()->json(['error' => 'Username atau password salah!'], 401);
        }

        $token = $this->auth->createToken($user);
        return response()->json([
            'token' => $token,
            'user' => $user->toPublicArray(),
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        /** @var AppUser $user */
        $user = $request->attributes->get('authUser');
        return response()->json([
            'authenticated' => true,
            'user' => $user->toPublicArray(),
        ]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        /** @var AppUser $user */
        $user = $request->attributes->get('authUser');
        $oldPassword = (string) $request->input('oldPassword', '');
        $newPassword = (string) $request->input('newPassword', '');
        if ($oldPassword === '' || strlen($newPassword) < 4) {
            return response()->json(['error' => 'Password baru minimal 4 karakter'], 400);
        }
        if (!hash_equals($user->password_hash, $this->auth->hashPassword($user->username, $oldPassword))) {
            return response()->json(['error' => 'Password lama tidak sesuai'], 400);
        }

        $user->password_hash = $this->auth->hashPassword($user->username, $newPassword);
        $user->save();
        return response()->json(['ok' => true]);
    }

    public function listUsers(): JsonResponse
    {
        $users = AppUser::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (AppUser $u) => $u->toPublicArray())->values()->all();
        return response()->json(['users' => $users]);
    }

    public function createUser(Request $request): JsonResponse
    {
        $username = trim((string) $request->input('username', ''));
        $password = (string) $request->input('password', '');
        $role = $request->input('role') === 'owner' ? 'owner' : 'kasir';
        $label = trim((string) $request->input('label', '')) ?: ($role === 'owner' ? 'Owner Toko' : 'Kasir');

        if (strlen($username) < 2) {
            return response()->json(['error' => 'Username minimal 2 karakter'], 400);
        }
        if (strlen($password) < 4) {
            return response()->json(['error' => 'Password minimal 4 karakter'], 400);
        }
        if (AppUser::whereRaw('LOWER(username) = ?', [strtolower($username)])->exists()) {
            return response()->json(['error' => "Username \"{$username}\" sudah digunakan"], 400);
        }

        $newUser = AppUser::create([
            'id' => 'u_' . (int) round(microtime(true) * 1000),
            'username' => $username,
            'role' => $role,
            'label' => $label,
            'password_hash' => $this->auth->hashPassword($username, $password),
        ]);

        $users = AppUser::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (AppUser $u) => $u->toPublicArray())->values()->all();

        return response()->json([
            'user' => $newUser->toPublicArray(),
            'users' => $users,
        ], 201);
    }

    public function updateUser(Request $request, string $id): JsonResponse
    {
        $target = AppUser::find($id);
        if (!$target) {
            return response()->json(['error' => 'Akun tidak ditemukan'], 404);
        }

        if ($request->has('label')) {
            $lbl = trim((string) $request->input('label', ''));
            if ($lbl !== '') {
                $target->label = $lbl;
            }
        }
        if ($request->has('role')) {
            $nextRole = $request->input('role') === 'owner' ? 'owner' : 'kasir';
            if ($target->role === 'owner' && $nextRole !== 'owner') {
                if (AppUser::where('role', 'owner')->count() <= 1) {
                    return response()->json(['error' => 'Minimal harus ada 1 akun Owner Toko'], 400);
                }
            }
            $target->role = $nextRole;
        }
        if ($request->has('password')) {
            $pw = (string) $request->input('password', '');
            if ($pw !== '' && strlen($pw) < 4) {
                return response()->json(['error' => 'Password baru minimal 4 karakter'], 400);
            }
            if (strlen($pw) >= 4) {
                $target->password_hash = $this->auth->hashPassword($target->username, $pw);
            }
        }
        $target->save();

        $users = AppUser::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (AppUser $u) => $u->toPublicArray())->values()->all();

        return response()->json([
            'user' => $target->toPublicArray(),
            'users' => $users,
        ]);
    }

    public function deleteUser(Request $request, string $id): JsonResponse
    {
        /** @var AppUser $authUser */
        $authUser = $request->attributes->get('authUser');
        if ($id === $authUser->id) {
            return response()->json(['error' => 'Tidak dapat menghapus akun yang sedang dipakai login'], 400);
        }
        $target = AppUser::find($id);
        if (!$target) {
            return response()->json(['error' => 'Akun tidak ditemukan'], 404);
        }
        if ($target->role === 'owner' && AppUser::where('role', 'owner')->count() <= 1) {
            return response()->json(['error' => 'Minimal harus ada 1 akun Owner Toko'], 400);
        }
        $target->delete();

        $users = AppUser::orderBy('created_at')->orderBy('id')->get()
            ->map(fn (AppUser $u) => $u->toPublicArray())->values()->all();

        return response()->json(['ok' => true, 'users' => $users]);
    }
}
