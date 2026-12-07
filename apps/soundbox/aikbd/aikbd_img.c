#include "aikbd.h"
#include "app_config.h"
#include "system/includes.h"
#include "system/device/ioctl_cmds.h"
#include "app_main.h"
#include <string.h>

/* 擦除走库入口。读写走 SPI 槽，不经过 sfc_read / sfc_write。
   sfc_read 在高地址会改走 CPU 映射，上电会卡死。
   sfc_write 在容量判断失败时直接丢掉数据，返回值还是成功。 */
extern int norflash_erase(u32 cmd, u32 addr);
extern u32 ai_norflash_read_slot;
extern u32 ai_norflash_write_slot;

static u32 flash_read(u8 *buf, u32 addr, u32 len)
{
    u32 (*fn)(u8 *, u32, u32);

    fn = (u32 (*)(u8 *, u32, u32))ai_norflash_read_slot;
    if (!fn || !buf || !len) {
        return 0;
    }
    return fn(buf, addr, len);
}

/* 槽函数参数是缓冲区、地址、长度。每次最多写一页，调用处已经按 256 对齐。 */
static void flash_prog(const u8 *buf, u32 addr, u32 len)
{
    void (*fn)(const u8 *, u32, u32);

    fn = (void (*)(const u8 *, u32, u32))ai_norflash_write_slot;
    if (!fn || !buf || !len) {
        return;
    }
    fn(buf, addr, len);
}

/* Custom1–4 的 128×95 图。USB 收进内存，再按扇区写入闪存末尾，避开程序和 VM。 */
#define AI_IMG_W      128
#define AI_IMG_H      95
#define AI_IMG_BYTES  (AI_IMG_W * AI_IMG_H * 2)
#define AI_IMG_CHUNK  55
#define AI_IMG_CHUNKS ((AI_IMG_BYTES + AI_IMG_CHUNK - 1) / AI_IMG_CHUNK)
#define AI_IMG_SLOT   0x6000
#define AI_IMG_N      4
#define AI_IMG_MAGIC  0xB9A1C001

static u8 s_asm[AI_IMG_BYTES];
static u16 s_next;
static u8 s_layer;
static u8 s_open;
static u8 s_hold;
static u8 s_valid;
static volatile u8 s_ready;
static u8 s_seq;
static u8 s_busy;
static u8 s_phase;
static u8 s_sec;
static u8 s_page;
static u8 s_save_layer;
static u8 s_secbuf[4096];
static u8 s_flash_ok[AI_IMG_N];
static u8 s_wipe;
static u8 s_try;
static u16 s_wait;
static u8 s_loaded = 0xff;
static u8 s_load_layer = 0xff;
static u16 s_off;
static u8 s_fail;

/* 程序大约 572KB。四张图从 768KB 起，每张 24KB，不占用 VM。 */
#define AI_IMG_BASE 0x000C0000

static u32 img_base(void)
{
    return AI_IMG_BASE;
}

static u32 slot_addr(u8 layer)
{
    u32 base;

    if (layer < 3 || layer > 6) {
        return 0;
    }
    base = img_base();
    if (!base) {
        return 0;
    }
    return base + (u32)(layer - 3) * AI_IMG_SLOT;
}

/* 按配置读写的方式访问闪存。不要用 CPU 地址直接读，上电后会卡住。 */
static int img_copy(u32 addr, u8 *dst, u32 len)
{
    if (!dst || !len || addr < AI_IMG_BASE) {
        return 0;
    }
    if (addr + len < addr || addr + len > AI_IMG_BASE + AI_IMG_N * AI_IMG_SLOT) {
        return 0;
    }
    flash_read(dst, addr, len);
    return 1;
}

static int read_hdr(u8 layer, u8 *hdr)
{
    u32 addr = slot_addr(layer);
    u32 magic;

    if (!addr) {
        return 0;
    }
    memset(hdr, 0, 16);
    if (!img_copy(addr, hdr, 16)) {
        return 0;
    }
    memcpy(&magic, hdr, 4);
    return magic == AI_IMG_MAGIC && hdr[4] == layer;
}

const u8 *aikbd_image_cached(u8 layer)
{
    if (s_valid && layer == s_hold) {
        return s_asm;
    }
    return NULL;
}

u8 aikbd_image_seq(void)
{
    return s_seq;
}

int aikbd_image_row(u8 layer, u16 row, u8 *dst)
{
    u8 slot;
    u32 addr;

    if (!dst || row >= AI_IMG_H || layer < 3 || layer > 6) {
        return 0;
    }
    slot = (u8)(layer - 3);
    if (!s_flash_ok[slot]) {
        u8 hdr[16];

        if (!read_hdr(layer, hdr)) {
            return 0;
        }
        s_flash_ok[slot] = 1;
    }
    addr = slot_addr(layer);
    if (!addr) {
        return 0;
    }
    return img_copy(addr + 16 + (u32)row * AI_IMG_W * 2, dst, AI_IMG_W * 2);
}

int aikbd_on_image(const u8 *buf, u16 len)
{
    u8 sum;
    u8 i;
    u8 layer;
    u8 n;
    u16 idx;
    u16 total;
    u16 off;

    if (s_busy || !buf || len < 8 || buf[0] != 0xB9 || buf[1] != 1) {
        return 0;
    }
    sum = 0;
    for (i = 0; i < 7; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[7]) {
        return 0;
    }
    layer = buf[6];
    if (layer < 3 || layer > 6) {
        return 0;
    }
    idx = (u16)(buf[2] | ((u16)buf[3] << 8));
    total = (u16)(buf[4] | ((u16)buf[5] << 8));
    if (total != AI_IMG_CHUNKS || idx >= total) {
        return 0;
    }
    if (idx == 0) {
        s_next = 0;
        s_layer = layer;
        s_open = 1;
        s_ready = 0;
        s_valid = 0;
    }
    if (!s_open || layer != s_layer || idx != s_next) {
        return 0;
    }
    off = (u16)(idx * AI_IMG_CHUNK);
    n = AI_IMG_CHUNK;
    if ((u32)off + n > AI_IMG_BYTES) {
        n = (u8)(AI_IMG_BYTES - off);
    }
    if (len < (u16)(8 + n)) {
        return 0;
    }
    memcpy(s_asm + off, buf + 8, n);
    s_next++;
    if (s_next == total) {
        /* 先占住保存，下一张图要等这一张写完。否则会把还没落盘的图冲掉。 */
        s_open = 0;
        s_hold = layer;
        s_valid = 1;
        s_busy = 1;
        s_ready = 1;
        s_off = 0;
        s_loaded = 0xff;
        s_seq++;
        if (!s_seq) {
            s_seq = 1;
        }
    }
    return 1;
}

static void fill_sector(u8 sec)
{
    u32 off;
    u32 n;

    memset(s_secbuf, 0xFF, sizeof(s_secbuf));
    if (sec == 0) {
        u32 magic = AI_IMG_MAGIC;

        memcpy(s_secbuf, &magic, 4);
        s_secbuf[4] = s_save_layer;
        memcpy(s_secbuf + 16, s_asm, 4080);
        return;
    }
    off = 4080 + (u32)(sec - 1) * 4096;
    if (off >= AI_IMG_BYTES) {
        return;
    }
    n = 4096;
    if (off + n > AI_IMG_BYTES) {
        n = AI_IMG_BYTES - off;
    }
    memcpy(s_secbuf, s_asm + off, n);
}

/* 上电先等大约两秒再读。换层会重新读这一层，读空不会把这一层永久判死。 */
static int load_saved(u8 layer)
{
    u8 hdr[16];
    u32 magic = 0;
    u32 addr;
    u32 pos;
    u32 n;

    if (s_open || s_ready || s_busy || s_phase) {
        return 0;
    }
    if (layer < 3 || layer > 6) {
        return 0;
    }
    if (s_valid && s_hold == layer) {
        s_loaded = layer;
        s_load_layer = layer;
        s_off = 0;
        s_fail = 0;
        return 0;
    }
    if (s_load_layer != layer) {
        s_load_layer = layer;
        s_off = 0;
        s_fail = 0;
        s_loaded = 0xff;
    }
    if (s_loaded == layer && !s_off) {
        return 0;
    }
    if (s_wait < 200) {
        s_wait++;
        return 0;
    }
    addr = slot_addr(layer);
    if (!addr) {
        return 0;
    }
    if (!s_off) {
        memset(hdr, 0, sizeof(hdr));
        flash_read(hdr, addr, 16);
        memcpy(&magic, hdr, 4);
        if (magic != AI_IMG_MAGIC || hdr[4] != layer) {
            s_fail++;
            if (s_fail >= 3) {
                s_loaded = layer;
            }
            return 0;
        }
        s_fail = 0;
        s_off = 16;
        return 0;
    }
    pos = (u32)s_off - 16;
    if (pos >= AI_IMG_BYTES) {
        s_hold = layer;
        s_valid = 1;
        s_loaded = layer;
        s_off = 0;
        s_seq++;
        if (!s_seq) {
            s_seq = 1;
        }
        return 1;
    }
    n = 256;
    if (pos + n > AI_IMG_BYTES) {
        n = AI_IMG_BYTES - pos;
    }
    flash_read(s_asm + pos, addr + 16 + pos, n);
    s_off = (u16)(s_off + n);
    return 0;
}

int aikbd_image_busy(void)
{
    return (s_open || s_ready || s_phase || s_busy || s_wipe) ? 1 : 0;
}

void aikbd_image_factory(void)
{
    s_open = 0;
    s_ready = 0;
    s_phase = 0;
    s_busy = 0;
    s_valid = 0;
    s_hold = 0;
    s_loaded = 0xff;
    s_off = 0;
    s_fail = 0;
    s_try = 0;
    memset(s_flash_ok, 0, sizeof(s_flash_ok));
    s_wipe = 1;
}

int aikbd_image_poll(u8 layer)
{
    u32 addr;
    int drew = 0;

    if (s_wipe) {
        u8 slot = (u8)(s_wipe - 1);

        if (slot < AI_IMG_N) {
            addr = slot_addr((u8)(slot + 3));
            if (addr) {
                norflash_erase(IOCTL_ERASE_SECTOR, addr);
            }
            s_flash_ok[slot] = 0;
        }
        s_wipe++;
        if (s_wipe > AI_IMG_N) {
            s_wipe = 0;
            return 1;
        }
        return 0;
    }
    if (s_phase == 0) {
        if (s_open) {
            return 0;
        }
        if (!s_ready) {
            return load_saved(layer);
        }
        s_ready = 0;
        s_save_layer = s_hold;
        s_sec = 0;
        s_page = 0;
        s_phase = 1;
        s_busy = 1;
        s_off = 0;
        return 1;
    }
    addr = slot_addr(s_save_layer);
    if (!addr) {
        s_phase = 0;
        s_busy = 0;
        return 0;
    }
    if (s_phase == 1) {
        norflash_erase(IOCTL_ERASE_SECTOR, addr + (u32)s_sec * 4096);
        s_sec++;
        if (s_sec >= 6) {
            s_sec = 1;
            s_page = 0;
            s_phase = 2;
        }
        return 0;
    }
    if (s_page == 0) {
        fill_sector(s_sec);
    }
    flash_prog(s_secbuf + (u32)s_page * 256,
               addr + (u32)s_sec * 4096 + (u32)s_page * 256, 256);
    s_page++;
    if (s_page < 16) {
        return 0;
    }
    s_page = 0;
    if (s_sec == 0) {
        u8 hdr[16];
        u32 magic = 0;

        memset(hdr, 0, sizeof(hdr));
        img_copy(addr, hdr, 16);
        memcpy(&magic, hdr, 4);
        if (magic == AI_IMG_MAGIC && hdr[4] == s_save_layer) {
            s_flash_ok[s_save_layer - 3] = 1;
            s_phase = 0;
            s_busy = 0;
            s_try = 0;
            s_fail = 0;
            s_loaded = 0xff;
            return drew;
        }
        /* 头没写上就再擦再写。这一张还在内存里，先不接收下一张。 */
        if (s_try < 2) {
            s_try++;
            s_sec = 0;
            s_page = 0;
            s_phase = 1;
            return 0;
        }
        s_phase = 0;
        s_busy = 0;
        s_try = 0;
        return drew;
    }
    s_sec++;
    if (s_sec >= 6) {
        s_sec = 0;
    }
    return 0;
}
