<?php

namespace App\Services;

use App\Models\AppSetting;
use App\Models\AppUser;

class AuthTokenService
{
    public function hashPassword(string $username, string $password): string
    {
        $norm = strtolower(trim($username));
        return hash('sha256', "DBS_AUTH_V1:{$norm}:{$password}");
    }

    public function getAuthSecret(): string
    {
        $secret = AppSetting::getValue('auth_secret');
        if (!$secret || strlen($secret) < 16) {
            $secret = bin2hex(random_bytes(24));
            AppSetting::setValue('auth_secret', $secret);
        }
        return $secret;
    }

    public function createToken(AppUser $user): string
    {
        $json = json_encode([
            'uid' => $user->id,
            'username' => $user->username,
            'role' => $user->role,
            'iat' => (int) round(microtime(true) * 1000),
        ]);
        $payload = rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
        $sig = hash_hmac('sha256', $payload, $this->getAuthSecret());
        return "{$payload}.{$sig}";
    }

    public function verifyBearerHeader(?string $header): ?AppUser
    {
        $hdr = (string) ($header ?? '');
        if (!str_starts_with($hdr, 'Bearer ')) {
            return null;
        }
        $token = trim(substr($hdr, 7));
        $dotIdx = strpos($token, '.');
        if ($dotIdx === false || $dotIdx <= 0) {
            return null;
        }
        $payload = substr($token, 0, $dotIdx);
        $sig = substr($token, $dotIdx + 1);
        $expected = hash_hmac('sha256', $payload, $this->getAuthSecret());
        if (!hash_equals($expected, $sig)) {
            return null;
        }

        $b64 = strtr($payload, '-_', '+/');
        $padLen = strlen($b64) % 4;
        if ($padLen > 0) {
            $b64 .= str_repeat('=', 4 - $padLen);
        }
        $decoded = json_decode(base64_decode($b64) ?: '', true);
        if (!is_array($decoded) || empty($decoded['uid'])) {
            return null;
        }

        return AppUser::find($decoded['uid']);
    }
}
