@echo off
title DUTA BERAS SRIKANDI - Kasir & Rekap Harian
echo ====================================================
echo   DUTA BERAS SRIKANDI - APLIKASI KASIR ^& REKAP LABA
echo ====================================================
echo.
echo Menjalankan server lokal...
start "" http://localhost:3000
node "%~dp0server.js"
pause
