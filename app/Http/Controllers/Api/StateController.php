<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AppUser;
use App\Services\AuthTokenService;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class StateController extends Controller
{
    public function __construct(
        private readonly InventoryService $inv,
        private readonly AuthTokenService $auth
    ) {
    }

    public function state(Request $request): JsonResponse
    {
        /** @var AppUser $user */
        $user = $request->attributes->get('authUser');
        return response()->json($this->inv->buildFullState($user))
            ->header('Cache-Control', 'no-store');
    }

    public function recap(Request $request): JsonResponse
    {
        $dateParam = $request->query('date');
        if ($dateParam) {
            return response()->json($this->inv->computeDailyRecap((string) $dateParam));
        }
        $dates = $this->inv->getAllActiveDates();
        $recaps = array_map(fn (string $d) => $this->inv->computeDailyRecap($d), $dates);
        return response()->json(['recaps' => $recaps]);
    }

    public function import(Request $request): JsonResponse
    {
        $data = $request->all();
        if (!is_array($data) || !isset($data['riceTypes']) || !is_array($data['riceTypes'])) {
            return response()->json(['error' => 'Format file backup tidak valid'], 400);
        }

        $result = $this->inv->importJsonBackup($data, $this->auth);
        return response()->json($result);
    }

    public function printers(): JsonResponse
    {
        return response()->json($this->detectThermalPrinters());
    }

    public function printThermal(Request $request): JsonResponse
    {
        $text = (string) $request->input('text', '');
        $requestedName = trim((string) $request->input('printerName', ''));
        if ($text === '') {
            return response()->json(['error' => 'Teks struk kosong'], 400);
        }

        $info = $this->detectThermalPrinters();
        $target = $requestedName !== '' ? $requestedName : $info['detectedPrinter'];
        if (!$target) {
            return response()->json([
                'ok' => false,
                'thermalInstalled' => false,
                'error' => 'Printer thermal belum terinstal',
            ], 404);
        }

        if (PHP_OS_FAMILY !== 'Windows') {
            return response()->json(['ok' => false, 'error' => 'Cetak langsung hanya didukung pada server Windows'], 400);
        }

        $tmpFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'struk-srikandi-' . time() . '.txt';
        file_put_contents($tmpFile, $text . "\r\n\r\n\r\n");
        $safePrinter = str_replace("'", "''", $target);
        $safeFile = str_replace("'", "''", $tmpFile);
        $cmd = 'powershell.exe -NoProfile -NonInteractive -Command ' . escapeshellarg("Get-Content -Raw -Encoding UTF8 -Path '{$safeFile}' | Out-Printer -Name '{$safePrinter}'");
        @exec($cmd, $out, $code);
        @unlink($tmpFile);

        if ($code !== 0) {
            return response()->json(['ok' => false, 'error' => 'Gagal mencetak ke printer Windows'], 500);
        }

        return response()->json(['ok' => true, 'printedTo' => $target]);
    }

    private function detectThermalPrinters(): array
    {
        if (PHP_OS_FAMILY !== 'Windows') {
            return ['thermalInstalled' => false, 'detectedPrinter' => null, 'printers' => []];
        }

        $cmd = 'powershell.exe -NoProfile -NonInteractive -Command ' . escapeshellarg('Get-Printer | Select-Object Name,DriverName,PortName | ConvertTo-Json -Compress');
        $stdout = @shell_exec($cmd);
        if (!$stdout || trim($stdout) === '') {
            return ['thermalInstalled' => false, 'detectedPrinter' => null, 'printers' => []];
        }

        $parsed = json_decode(trim($stdout), true);
        if (!is_array($parsed)) {
            return ['thermalInstalled' => false, 'detectedPrinter' => null, 'printers' => []];
        }
        $list = isset($parsed['Name']) ? [$parsed] : $parsed;
        $virtualRe = '/(microsoft print to pdf|xps document|onenote|fax|root print queue|pdfcreator|foxit|cutepdf|adobe pdf)/i';
        $thermalRe = '/(thermal|pos|58|80|110|xp-|xprinter|epson|tm-|eppos|panda|iware|vsc|kassen|blueprint|rpp|mpt|zjiang|bluetooth|receipt|bixolon|star|rongta|gprinter|sunmi)/i';

        $physical = array_values(array_filter($list, function ($p) use ($virtualRe) {
            if (!is_array($p) || empty($p['Name'])) {
                return false;
            }
            return !preg_match($virtualRe, (string) $p['Name']) && !preg_match($virtualRe, (string) ($p['DriverName'] ?? ''));
        }));

        $chosen = null;
        foreach ($physical as $p) {
            if (preg_match($thermalRe, (string) $p['Name']) || preg_match($thermalRe, (string) ($p['DriverName'] ?? '')) || preg_match($thermalRe, (string) ($p['PortName'] ?? ''))) {
                $chosen = $p;
                break;
            }
        }
        if (!$chosen && count($physical) > 0) {
            $chosen = $physical[0];
        }

        return [
            'thermalInstalled' => (bool) $chosen,
            'detectedPrinter' => $chosen ? (string) $chosen['Name'] : null,
            'printers' => array_map(fn ($p) => [
                'name' => (string) $p['Name'],
                'driver' => (string) ($p['DriverName'] ?? ''),
                'port' => (string) ($p['PortName'] ?? ''),
            ], $physical),
        ];
    }
}
