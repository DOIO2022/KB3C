



##!/bin/sh
cd "$(dirname "$0")"
RTZ="./remove_tailing_zeros"
if [ -x /opt/utils/remove_tailing_zeros ]; then
RTZ=/opt/utils/remove_tailing_zeros
fi
${OBJDUMP} -D -address-mask=0x1ffffff -print-dbg $1.elf > $1.lst
${OBJCOPY} -O binary -j .text $1.elf text.bin
${OBJCOPY} -O binary -j .data $1.elf data.bin
${OBJCOPY} -O binary -j .data_code $1.elf data_code.bin

${OBJCOPY} -O binary -j .overlay_aec $1.elf aeco.bin
${OBJCOPY} -O binary -j .overlay_wav $1.elf wavo.bin
${OBJCOPY} -O binary -j .overlay_ape $1.elf apeo.bin
${OBJCOPY} -O binary -j .overlay_flac $1.elf flaco.bin
${OBJCOPY} -O binary -j .overlay_m4a $1.elf m4ao.bin
${OBJCOPY} -O binary -j .overlay_amr $1.elf amro.bin
${OBJCOPY} -O binary -j .overlay_dts $1.elf dtso.bin
${OBJCOPY} -O binary -j .overlay_fm $1.elf fmo.bin
${OBJCOPY} -O binary -j .overlay_mp3 $1.elf mp3o.bin
${OBJCOPY} -O binary -j .overlay_wma $1.elf wmao.bin



$RTZ -i aeco.bin -o aec.bin -mark ff
$RTZ -i wavo.bin -o wav.bin -mark ff
$RTZ -i apeo.bin -o ape.bin -mark ff
$RTZ -i flaco.bin -o flac.bin -mark ff
$RTZ -i m4ao.bin -o m4a.bin -mark ff
$RTZ -i amro.bin -o amr.bin -mark ff
$RTZ -i dtso.bin -o dts.bin -mark ff
$RTZ -i fmo.bin -o fm.bin -mark ff
$RTZ -i mp3o.bin -o mp3.bin -mark ff
$RTZ -i wmao.bin -o wma.bin -mark ff
touch bank.bin


bank_files=
for i in $(seq 0 20)
do
    ${OBJCOPY} -O binary -j .overlay_bank$i $1.elf bank$i.bin
    if [ ! -s bank$i.bin ]
    then
        break
    fi
    bank_files=$bank_files"bank$i.bin 0x0 "
done
echo $bank_files


${OBJDUMP} -section-headers -address-mask=0x1ffffff $1.elf
${OBJSIZEDUMP} -lite -skip-zero -enable-dbg-info $1.elf | sort -k 1 > symbol_tbl.txt

cat text.bin data.bin data_code.bin aec.bin wav.bin ape.bin flac.bin m4a.bin amr.bin dts.bin fm.bin mp3.bin wma.bin bank.bin > app.bin
files="app.bin br25loader.bin br25loader.uart uboot.boot uboot.boot_debug uboot_no_ota.boot uboot_no_ota.boot_debug uboot_lrc.boot uboot_lrc.boot_debug ota_lrc.bin ota.bin isd_config.ini isd_download.exe fw_add.exe ufw_maker.exe"
cp ./effect_file/music_base.bin eq_cfg_hw.bin
NICKNAME="br25_standard"
cp soundbox/standard/isd_config.ini ./






cp app.bin soundbox/standard/app.bin
cp br25loader.bin soundbox/standard/br25loader.bin 2>/dev/null || true

if command -v host-client >/dev/null 2>&1; then
host-client -project ${NICKNAME}$2 -f ${files} $1.elf
else
echo "host-client not found; app.bin is ready in cpu/br25/tools"
ls -lh app.bin
fi
