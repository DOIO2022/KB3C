@echo off

cd %~dp0

copy ..\..\script.ver .
copy ..\..\uboot.boot .
copy ..\..\ota.bin .
copy ..\..\eq_cfg_hw.bin .

echo.
echo Unplug USB and battery now.
echo Press a key, then plug in USB only.
echo A real download prints: SPI nor flash online
echo FLASH_REAL_SIZE UNLIMITED means the chip was not connected.
echo.
pause

..\..\isd_download.exe -tonorflash -dev br25 -boot 0x12000 -div8 -wait 600 -uboot uboot.boot -app app.bin -res tone.cfg cfg_tool.bin eq_cfg_hw.bin -uboot_compress

if exist *.mp3 del *.mp3
if exist *.PIX del *.PIX
if exist *.TAB del *.TAB
if exist *.res del *.res
if exist *.sty del *.sty

..\..\ufw_maker.exe -fw_to_ufw jl_isd.fw
copy jl_isd.ufw update.ufw
del jl_isd.ufw

echo.
echo If SPI nor flash online was not printed, nothing was written.
echo.
pause
