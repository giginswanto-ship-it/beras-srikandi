@echo off
title DUTA BERAS SRIKANDI - Laravel SQL Server
cd /d "%~dp0"

echo ====================================================
echo   DUTA BERAS SRIKANDI - Laravel + Database SQL
echo ====================================================

if not exist ".env" (
  copy ".env.example" ".env" >nul
  php artisan key:generate --force
)

if not exist "database\database.sqlite" (
  type nul > "database\database.sqlite"
)

echo Menyiapkan database SQL (migrate & seed)...
php artisan migrate --force --seed

echo.
echo Membuka aplikasi di browser: http://localhost:8000
start "" http://localhost:8000
php artisan serve --host=0.0.0.0 --port=8000
pause
