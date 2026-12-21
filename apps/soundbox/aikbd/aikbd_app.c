#include "aikbd.h"
#include "app_config.h"
#include "system/includes.h"
#include "system/timer.h"
#include "asm/gpio.h"
#include "asm/adc_api.h"
#include "key_event_deal.h"
#include "app_task.h"
#include "btstack/avctp_user.h"
#include "app_main.h"
#include "task_manager/bt/bt.h"
#include "syscfg_id.h"
#include "user_cfg.h"
#include <string.h>

extern BT_CONFIG bt_cfg;

#define AI_LAYER_N   7
#define AI_CH_N      3
#define AI_VM_ID     1
#define AI_VM_MAGIC  0x5A
#define AI_FW_VM     9
#define AI_FW_STAMP  0xC8   /* 禁止开机误长按关机；ADKEY 须先空闲才允许 POWER 关机 */
#define AI_VOL_DN    0xF1
#define AI_VOL_UP    0xF2
#define AI_KEY_ENTER 0x28   /* HID 回车 */
#define AI_KEY_ESC   0x29   /* HID Esc，上一版 K3 出厂值 */
#define AI_KEY_BKSP  0x2A   /* HID Backspace */
#define AI_KEY_H     0x0B
#define AI_MOD_GUI   0x08
#define AI_BAT_PIN   IO_PORTA_04
#define AI_CH_KEY    4          /* ADKEY 上 15k，蓝牙通道 */

extern void aikbd_hid_tap(u8 mod, u8 code);
extern int aikbd_hid_set(u8 mod, u8 code, u8 down);
extern int aikbd_hid_mod_armed(void);
extern int aikbd_using_usb(void);
extern u8 ad_get_key_value(void);

#define AI_REP_MAKE    2    /* K1 点按保持 20ms，随后松开 */
extern void aikbd_lcd_init(void);
extern void aikbd_lcd_off(void);
extern void aikbd_lcd_on(void);
extern void sys_enter_soft_poweroff(void *priv);
extern void aikbd_lcd_status(u8 layer, u8 ch, u8 linked, u8 pct, u16 year, u8 mon, u8 day, u8 voice);
extern void aikbd_lcd_wave_tick(void);
extern void aikbd_lcd_link(u8 ch, u8 linked);
extern void bt_wait_phone_connect_control(u8 enable);
extern void aikbd_bt_sniff_set(u8 on);
#if TCFG_USER_BLE_ENABLE
extern void bt_ble_adv_enable(u8 enable);
extern u16 bt_ble_is_connected(void);
#endif

struct ai_bind {
    u8 mod;
    u8 code;
};

struct ai_store {
    u8 magic;
    u8 layer;
    u8 ch;
    u8 ok[AI_CH_N];
    u8 mac[AI_CH_N][6];
};

static struct ai_bind s_k1[AI_LAYER_N];
static struct ai_bind s_k2[AI_LAYER_N];
static struct ai_bind s_k3[AI_LAYER_N];
static struct ai_bind s_ccw[AI_LAYER_N];
static struct ai_bind s_cw[AI_LAYER_N];
static struct ai_store s_nv;
static u8 s_voice;
static u8 s_arm;
static u8 s_rf_miss;   /* 松开消抖：连续几次出窗才算抬起 */
static u8 s_rf_down;
static u16 s_rf_hold;
static volatile u8 s_ch_evt;
static u32 s_ch_ms;
static u8 s_wait_disc;
static u8 s_hid_try;
static u8 s_switching;
static u8 s_restarting;
static u8 s_wait_up;
static u16 s_quiet;
static u16 s_link_timer;
static u8 s_old_ch;
static u8 s_base_mac[6];
static u16 s_disc_timer;
static u16 s_hid_timer;

/* 协议栈把一台主机的配对记成 32 字节，最多 10 条，从 CFG_REMOTE_DB_00 起 */
#define AI_LINK_MAGIC  0xA6
#define AI_DB_N        10
#define AI_DB_LEN      32
struct ai_link {
    u8 magic;
    u8 rec[AI_DB_LEN];
};
static u8 s_deb_val = 0xff;
static u8 s_deb_n;
static u8 s_stable = 0xff;
static u8 s_k1_down;
static u8 s_hold_key = 0xff;
static u16 s_hold_age;
static u8 s_phase;
static u8 s_phase_tick;
static u8 s_got;
static u8 s_wheel_tick;
/* 滚轮组合松开后，修饰键还要保持的 10ms 拍数。0 表示没在等。 */
static u8 s_wheel_rel;
static struct ai_bind s_hold_bind;

/* VM 10：休眠分钟和关机分钟。0 表示这项不启用。 */
#define AI_PWR_VM     10
#define AI_PWR_MAGIC  0xBE
static u16 s_sleep_min;
static u16 s_off_min;
static u32 s_idle_sec;
static u8 s_idle_div;
static u16 s_poll_ms = 10;
static u16 s_poll_tid;
static u16 s_ch_tid;
static u8 s_asleep;
static u8 s_booted;
static u8 s_user_off;
static u8 s_off_arm;
static u8 s_off_rel;
static volatile u8 s_off_edge;
static u8 s_swallow;
/* 休眠主动断开。1：断开事件还没到，提示音先按住。 */
static u8 s_sleep_drop;
/* 唤醒时链路还没断完。断完再按地址回连。 */
static u8 s_wake_link;
static u8 s_swallow_left;
static u8 s_power_dirty;
static volatile u8 s_factory;
static u8 s_going_off;
/* 开机后忽略关机，直到 ADKEY 先回到空闲，避免误判长按 POWER 自动关机 */
static u16 s_pwr_grace;
static u8 s_pwr_idle;
/* 屏先合上。1：等 BLE 稳，2：等低功率回连过去，3：功率抬回后再画一次 */
static u8 s_panel;
static u8 s_rf_phase;
static u16 s_rf_ms;

static struct ai_quota {
    u8 pct;     /* 0～100，0xFF 表示还没有数据 */
    u16 year;
    u8 mon;
    u8 day;
} s_quota[AI_LAYER_N];

/* 主机包 7 层：Claude、Cursor、Codex、Custom…。本机只取前三项，对到层 1/3/2 */
#define AI_USAGE_MAGIC   0xB5
#define AI_USAGE_HOST_N  7
#define AI_USAGE_BODY    (3 + AI_USAGE_HOST_N + AI_USAGE_HOST_N * 3)
#define AI_QUOTA_VM      5
#define AI_KEY_VM        6
#define AI_KEY_MAGIC     0xBC
#define AI_KEY_N         5
static const u8 s_from_host[3] = { 0, 2, 1 };
static u8 s_quota_dirty;
static u8 s_key_dirty;
static u8 s_key_rd;

/* VM 11 起，每层一条。一步是修饰、键值、间隔（10ms）。一包 63 字节最多 19 步，只给 K1 K2 K3 */
#define AI_MAC_VM    11
#define AI_MAC_MAGIC 0xC1
#define AI_MAC_N     19
#define AI_MAC_SLOT  3
struct ai_step {
    u8 mod;
    u8 code;
    u8 gap;
};
struct ai_mac_layer {
    u8 magic;
    u8 n[AI_MAC_SLOT];
    struct ai_step step[AI_MAC_SLOT][AI_MAC_N];
};
static struct ai_mac_layer s_mac[AI_LAYER_N];
static u8 s_mac_dirty;
static u8 s_mac_export;
static u8 s_mac_slot;
static u8 s_run_on;
static u8 s_run_up;
static u8 s_run_key;
static u8 s_run_done;
static u8 s_run_i;
static u8 s_run_n;
static u8 s_run_phase;
static u8 s_run_tick;
static struct ai_step s_run[AI_MAC_N];

struct ai_key_nv {
    u8 magic;
    u8 mod[AI_LAYER_N][AI_KEY_N];
    u8 code[AI_LAYER_N][AI_KEY_N];
};

struct ai_quota_nv {
    u8 magic;
    u8 pct[3];
    u8 yy[3];
    u8 mo[3];
    u8 day[3];
};

static u8 s_ui_link = 0xff;
static u8 s_ui_bat = 0xff;
static u8 s_ui_phone = 0xff;
static u8 s_ui_bat_tick;
static u8 s_wave_div;

static void push_bat(void *priv)
{
    (void)priv;
    user_send_cmd_prepare(USER_CTRL_HFP_CMD_UPDATE_BATTARY, 0, NULL);
}

static u8 s_phone;
static u8 s_phone_n;

/* 只有电话协议已经连上才算蓝。回连、正在呼叫都不算。 */
static u8 phone_raw(void)
{
    u8 st = get_bt_connect_status();

    return (st == BT_STATUS_CONNECTING || st == BT_STATUS_TAKEING_PHONE ||
            st == BT_STATUS_PLAYING_MUSIC || st == BT_STATUS_A2DP_MEDIA_START ||
            st == BT_STATUS_A2DP_MEDIA_STOP) ? 1 : 0;
}

static void phone_poll(void)
{
    u8 raw = phone_raw();

    if (raw == s_phone) {
        s_phone_n = 0;
        return;
    }
    if (s_phone_n < 30) {
        s_phone_n++;
        return;
    }
    s_phone = raw;
    s_phone_n = 0;
}

static void show(void)
{
    struct ai_quota *q = &s_quota[s_nv.layer];

    if (!s_panel) {
        return;
    }
    s_ui_link = s_phone;
    aikbd_lcd_status(s_nv.layer, s_nv.ch, s_ui_link, q->pct, q->year, q->mon, q->day, s_voice);
}

/* 屏和 RGB 共电源。先让屏幕和背光稳住，再点灯，避免两股电流叠在一起。 */
static void lights_after_panel(u8 layer)
{
    extern void delay_2ms(int cnt);
    extern void clr_wdt(void);

    aikbd_led_off();
    clr_wdt();
    delay_2ms(150);
    aikbd_led_select(layer);
}

/* 整屏会先把顶栏涂黑再画三个图标。通道只换蓝牙图标。 */
static void show_ch(void)
{
    if (s_panel && !s_asleep) {
        aikbd_lcd_link(s_nv.ch, s_ui_link);
    }
}

static void save_nv(void)
{
    syscfg_write(AI_VM_ID, &s_nv, sizeof(s_nv));
}

static void load_quota(void)
{
    struct ai_quota_nv rec;
    u8 i;
    int n;

    n = syscfg_read(AI_QUOTA_VM, &rec, sizeof(rec));
    if (n != (int)sizeof(rec) || rec.magic != AI_USAGE_MAGIC) {
        return;
    }
    for (i = 0; i < 3; i++) {
        if (rec.pct[i] > 100) {
            continue;
        }
        s_quota[i].pct = rec.pct[i];
        if (rec.mo[i] >= 1 && rec.mo[i] <= 12 && rec.day[i] >= 1 && rec.day[i] <= 31) {
            s_quota[i].year = (u16)(2000 + rec.yy[i]);
            s_quota[i].mon = rec.mo[i];
            s_quota[i].day = rec.day[i];
        }
    }
}

static void save_quota(void)
{
    struct ai_quota_nv rec;
    u8 i;

    memset(&rec, 0, sizeof(rec));
    rec.magic = AI_USAGE_MAGIC;
    for (i = 0; i < 3; i++) {
        if (s_quota[i].pct > 100) {
            rec.pct[i] = 0xff;
            continue;
        }
        rec.pct[i] = s_quota[i].pct;
        if (s_quota[i].year >= 2000 && s_quota[i].year <= 2255 &&
            s_quota[i].mon >= 1 && s_quota[i].mon <= 12 &&
            s_quota[i].day >= 1 && s_quota[i].day <= 31) {
            rec.yy[i] = (u8)(s_quota[i].year - 2000);
            rec.mo[i] = s_quota[i].mon;
            rec.day[i] = s_quota[i].day;
        }
    }
    syscfg_write(AI_QUOTA_VM, &rec, sizeof(rec));
}

static void load_nv(void)
{
    struct ai_store rec;
    int n;

    memset(&s_nv, 0, sizeof(s_nv));
    s_nv.magic = AI_VM_MAGIC;
    memset(s_quota, 0xff, sizeof(s_quota));
    n = syscfg_read(AI_VM_ID, &rec, sizeof(rec));
    if (n == (int)sizeof(rec) && rec.magic == AI_VM_MAGIC &&
        rec.layer < AI_LAYER_N && rec.ch < AI_CH_N) {
        s_nv = rec;
    }
    {
        u8 stamp = 0;

        n = syscfg_read(AI_FW_VM, &stamp, 1);
        if (n != 1 || stamp != AI_FW_STAMP) {
            s_nv.layer = 0;
            save_nv();
            stamp = AI_FW_STAMP;
            syscfg_write(AI_FW_VM, &stamp, 1);
        }
    }
    load_quota();
}

int aikbd_on_usage(const u8 *buf, u16 len)
{
    u8 i;
    u8 sum = 0;
    u8 changed = 0;

    if (!buf || len < (u16)(AI_USAGE_BODY + 1) || buf[0] != AI_USAGE_MAGIC || buf[1] != 1) {
        return 0;
    }
    for (i = 0; i < AI_USAGE_BODY; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[AI_USAGE_BODY]) {
        return 0;
    }
    for (i = 0; i < 3; i++) {
        u8 layer = s_from_host[i];
        u8 pct = buf[3 + i];
        u8 at = (u8)(3 + AI_USAGE_HOST_N + i * 3);
        u8 mo = buf[at + 1];
        u8 day = buf[at + 2];
        u16 year = 0;

        /* 0xFF 表示这一层这次没有读数，保持屏幕上的原值 */
        if (pct == 0xff) {
            continue;
        }
        if (pct > 100) {
            pct = 100;
        }
        if (mo >= 1 && mo <= 12 && day >= 1 && day <= 31) {
            year = (u16)(2000 + buf[at]);
        }
        if (s_quota[layer].pct == pct && s_quota[layer].year == year &&
            s_quota[layer].mon == mo && s_quota[layer].day == day) {
            continue;
        }
        s_quota[layer].pct = pct;
        s_quota[layer].year = year;
        s_quota[layer].mon = mo;
        s_quota[layer].day = day;
        changed = 1;
    }
    if (changed) {
        s_quota_dirty = 1;
    }
    return 1;
}

static void apply_key_layer(u8 layer, const u8 *mod, const u8 *code)
{
    s_k1[layer].mod = mod[0];
    s_k1[layer].code = code[0];
    s_k2[layer].mod = mod[1];
    s_k2[layer].code = code[1];
    s_k3[layer].mod = mod[2];
    s_k3[layer].code = code[2];
    s_ccw[layer].mod = mod[3];
    s_ccw[layer].code = code[3];
    s_cw[layer].mod = mod[4];
    s_cw[layer].code = code[4];
}

static void save_keys(void)
{
    struct ai_key_nv rec;
    u8 i;

    memset(&rec, 0, sizeof(rec));
    rec.magic = AI_KEY_MAGIC;
    for (i = 0; i < AI_LAYER_N; i++) {
        rec.mod[i][0] = s_k1[i].mod;
        rec.code[i][0] = s_k1[i].code;
        rec.mod[i][1] = s_k2[i].mod;
        rec.code[i][1] = s_k2[i].code;
        rec.mod[i][2] = s_k3[i].mod;
        rec.code[i][2] = s_k3[i].code;
        rec.mod[i][3] = s_ccw[i].mod;
        rec.code[i][3] = s_ccw[i].code;
        rec.mod[i][4] = s_cw[i].mod;
        rec.code[i][4] = s_cw[i].code;
    }
    syscfg_write(AI_KEY_VM, &rec, sizeof(rec));
}

static void load_keys(void)
{
    struct ai_key_nv rec;
    u8 i;
    int n;

    n = syscfg_read(AI_KEY_VM, &rec, sizeof(rec));
    if (n != (int)sizeof(rec) || rec.magic != AI_KEY_MAGIC) {
        return;
    }
    for (i = 0; i < AI_LAYER_N; i++) {
        apply_key_layer(i, rec.mod[i], rec.code[i]);
    }
}

/* 上一版出厂 K3 是 Esc。K3 仍是单独的 Esc、没有宏时，换成 Backspace。 */
static void lift_esc_factory(void)
{
    u8 i;
    u8 changed = 0;

    for (i = 0; i < AI_LAYER_N; i++) {
        if (s_k3[i].mod || s_k3[i].code != AI_KEY_ESC) {
            continue;
        }
        if (s_mac[i].n[2] >= 2) {
            continue;
        }
        s_k3[i].code = AI_KEY_BKSP;
        changed = 1;
    }
    if (changed) {
        save_keys();
    }
}

int aikbd_on_keys(const u8 *buf, u16 len)
{
    u8 i;
    u8 sum = 0;
    u8 layer;

    if (!buf || len < 14 || buf[0] != AI_KEY_MAGIC || (buf[1] != 1 && buf[1] != 0)) {
        return 0;
    }
    for (i = 0; i < 13; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[13]) {
        return 0;
    }
    layer = buf[2];
    if (layer >= AI_LAYER_N) {
        return 0;
    }
    /* 版本 0：电脑要读这一层，不改键盘里的键 */
    if (buf[1] == 0) {
        s_key_rd = layer;
        s_mac_export = 0;
        return 1;
    }
    {
        u8 mod[AI_KEY_N];
        u8 code[AI_KEY_N];

        for (i = 0; i < AI_KEY_N; i++) {
            mod[i] = buf[3 + i * 2];
            code[i] = buf[4 + i * 2];
        }
        apply_key_layer(layer, mod, code);
    }
    s_key_dirty = 1;
    return 1;
}

static void export_macro(u8 *dst, u16 cap)
{
    u8 b[5 + AI_MAC_N * 3 + 1];
    u8 layer = s_key_rd;
    u8 slot = s_mac_slot;
    u8 n;
    u8 i;
    u8 sum = 0;
    u8 end;

    if (layer >= AI_LAYER_N) {
        layer = 0;
    }
    if (slot >= AI_MAC_SLOT) {
        slot = 0;
    }
    n = s_mac[layer].n[slot];
    if (n > AI_MAC_N) {
        n = AI_MAC_N;
    }
    memset(b, 0, sizeof(b));
    b[0] = AI_MAC_MAGIC;
    b[1] = 1;
    b[2] = layer;
    b[3] = slot;
    b[4] = n;
    for (i = 0; i < n; i++) {
        b[5 + i * 3] = s_mac[layer].step[slot][i].mod;
        b[6 + i * 3] = s_mac[layer].step[slot][i].code;
        b[7 + i * 3] = s_mac[layer].step[slot][i].gap;
    }
    end = (u8)(5 + n * 3);
    for (i = 0; i < end; i++) {
        sum ^= b[i];
    }
    b[end] = sum;
    end++;
    if (cap > end) {
        cap = end;
    }
    memcpy(dst, b, cap);
}

void aikbd_keys_export(u8 *dst, u16 cap)
{
    u8 b[14];
    u8 i;
    u8 sum = 0;
    u8 layer = s_key_rd;
    const struct ai_bind *row[AI_KEY_N];

    if (!dst || !cap) {
        return;
    }
    memset(dst, 0, cap);
    if (s_mac_export) {
        s_mac_export = 0;
        export_macro(dst, cap);
        return;
    }
    if (layer >= AI_LAYER_N) {
        layer = 0;
    }
    row[0] = &s_k1[layer];
    row[1] = &s_k2[layer];
    row[2] = &s_k3[layer];
    row[3] = &s_ccw[layer];
    row[4] = &s_cw[layer];
    b[0] = AI_KEY_MAGIC;
    b[1] = 1;
    b[2] = layer;
    for (i = 0; i < AI_KEY_N; i++) {
        b[3 + i * 2] = row[i]->mod;
        b[4 + i * 2] = row[i]->code;
    }
    for (i = 0; i < 13; i++) {
        sum ^= b[i];
    }
    b[13] = sum;
    if (cap > sizeof(b)) {
        cap = sizeof(b);
    }
    memcpy(dst, b, cap);
}

static void default_keys(void)
{
    u8 i;

    memset(s_mac, 0, sizeof(s_mac));
    for (i = 0; i < AI_LAYER_N; i++) {
        s_k1[i].mod = 0;
        s_k1[i].code = 0;
        s_k2[i].mod = 0;
        s_k2[i].code = AI_KEY_ENTER;
        s_k3[i].mod = 0;
        s_k3[i].code = AI_KEY_BKSP;
        s_ccw[i].mod = 0;
        s_ccw[i].code = AI_VOL_UP;
        s_cw[i].mod = 0;
        s_cw[i].code = AI_VOL_DN;
    }
}

static void save_macros(u8 bits)
{
    u8 i;

    for (i = 0; i < AI_LAYER_N; i++) {
        if (!(bits & (u8)(1u << i))) {
            continue;
        }
        s_mac[i].magic = AI_MAC_MAGIC;
        syscfg_write((u16)(AI_MAC_VM + i), &s_mac[i], sizeof(s_mac[i]));
    }
}

static void load_macros(void)
{
    u8 i;
    struct ai_mac_layer rec;

    for (i = 0; i < AI_LAYER_N; i++) {
        int n = syscfg_read((u16)(AI_MAC_VM + i), &rec, sizeof(rec));

        if (n == (int)sizeof(rec) && rec.magic == AI_MAC_MAGIC) {
            s_mac[i] = rec;
        }
    }
}

int aikbd_on_macro(const u8 *buf, u16 len)
{
    u8 i;
    u8 sum = 0;
    u8 layer;
    u8 slot;
    u8 n;
    u8 end;

    if (!buf || len < 5 || buf[0] != AI_MAC_MAGIC || (buf[1] != 0 && buf[1] != 1)) {
        return 0;
    }
    layer = buf[2];
    slot = buf[3];
    if (layer >= AI_LAYER_N || slot >= AI_MAC_SLOT) {
        return 0;
    }
    if (buf[1] == 0) {
        for (i = 0; i < 4; i++) {
            sum ^= buf[i];
        }
        if (sum != buf[4]) {
            return 0;
        }
        s_key_rd = layer;
        s_mac_slot = slot;
        s_mac_export = 1;
        return 1;
    }
    n = buf[4];
    if (n > AI_MAC_N) {
        return 0;
    }
    end = (u8)(5 + n * 3);
    if (len < (u16)(end + 1)) {
        return 0;
    }
    for (i = 0; i < end; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[end]) {
        return 0;
    }
    if (n < 2) {
        n = 0;
    }
    s_mac[layer].n[slot] = n;
    memset(s_mac[layer].step[slot], 0, sizeof(s_mac[layer].step[slot]));
    for (i = 0; i < n; i++) {
        u8 gap = buf[7 + i * 3];

        s_mac[layer].step[slot][i].mod = buf[5 + i * 3] & 0x0f;
        s_mac[layer].step[slot][i].code = buf[6 + i * 3];
        if (gap < 3) {
            gap = 3;
        }
        if (gap > 250) {
            gap = 250;
        }
        s_mac[layer].step[slot][i].gap = gap;
    }
    s_mac_dirty |= (u8)(1u << layer);
    return 1;
}

static u8 macro_len(u8 slot)
{
    if (slot >= AI_MAC_SLOT || s_nv.layer >= AI_LAYER_N) {
        return 0;
    }
    return s_mac[s_nv.layer].n[slot];
}

static int macro_begin(u8 slot)
{
    u8 i;
    u8 n;
    u8 w = 0;
    const struct ai_mac_layer *m;

    if (slot >= AI_MAC_SLOT || s_nv.layer >= AI_LAYER_N) {
        return 0;
    }
    m = &s_mac[s_nv.layer];
    n = m->n[slot];
    if (n > AI_MAC_N) {
        n = AI_MAC_N;
    }
    for (i = 0; i < n; i++) {
        u8 code = m->step[slot][i].code;

        if (!code || code == 0xF7) {
            continue;
        }
        s_run[w] = m->step[slot][i];
        if (s_run[w].gap < 3) {
            s_run[w].gap = 3;
        }
        w++;
    }
    if (w < 2) {
        return 0;
    }
    s_run_n = w;
    s_run_i = 0;
    s_run_phase = 0;
    s_run_tick = 0;
    s_run_key = slot;
    s_run_done = 0;
    s_run_on = 1;
    return 1;
}

static void macro_abort(void)
{
    s_run_on = 0;
    s_run_done = 0;
    s_run_up = 1;
}

static void macro_poll(void)
{
    struct ai_step *st;

    if (s_run_up) {
        if (!aikbd_hid_set(0, 0, 0)) {
            return;
        }
        s_run_up = 0;
        return;
    }
    if (!s_run_on) {
        return;
    }
    st = &s_run[s_run_i];
    if (s_run_phase == 0) {
        if (!aikbd_hid_set(st->mod, st->code, 1)) {
            return;
        }
        s_run_phase = 1;
        s_run_tick = 0;
        return;
    }
    if (s_run_phase == 1) {
        s_run_tick++;
        if (s_run_tick < 2) {
            return;
        }
        if (!aikbd_hid_set(0, 0, 0)) {
            return;
        }
        if ((u8)(s_run_i + 1) >= s_run_n) {
            s_run_on = 0;
            s_run_done = (u8)(s_run_key + 1);
            /* 按住不放时，隔开最后一步的间隔再播下一遍。 */
            s_run_tick = st->gap;
            return;
        }
        s_run_phase = 2;
        s_run_tick = 0;
        return;
    }
    s_idle_sec = 0;
    s_run_tick++;
    if (s_run_tick < st->gap) {
        return;
    }
    s_run_i++;
    s_run_phase = 0;
    s_run_tick = 0;
    st = &s_run[s_run_i];
    if (!aikbd_hid_set(st->mod, st->code, 1)) {
        return;
    }
    s_run_phase = 1;
}

static void tap_bind(const struct ai_bind *b)
{
    if (b && b->code) {
        aikbd_hid_tap(b->mod, b->code);
    }
}

static int mac_used(const u8 *mac)
{
    u8 i;

    for (i = 0; i < 6; i++) {
        if (mac[i]) {
            return 1;
        }
    }
    return 0;
}

static void stop_page(void)
{
    if (bt_user_priv_var.auto_connection_timer) {
        sys_timeout_del(bt_user_priv_var.auto_connection_timer);
        bt_user_priv_var.auto_connection_timer = 0;
    }
    bt_user_priv_var.auto_connection_counter = 0;
    user_send_cmd_prepare(USER_CTRL_PAGE_CANCEL, 0, NULL);
    user_send_cmd_prepare(USER_CTRL_CONNECTION_CANCEL, 0, NULL);
}

extern int edr_hid_is_connected(void);
extern int bt_app_exit(void);
extern void bt_task_start(void);
extern u8 bt_get_exit_flag(void);
extern void sys_key_event_enable(void);

static u16 link_vm_id(u8 ch)
{
    return (u16)(2 + ch);
}

static void db_wipe(void)
{
    u8 blank[AI_DB_LEN];
    u8 i;

    memset(blank, 0xff, sizeof(blank));
    for (i = 0; i < AI_DB_N; i++) {
        syscfg_write((u16)(CFG_REMOTE_DB_00 + i), blank, AI_DB_LEN);
    }
}

static int db_pick(u8 *out)
{
    u8 rec[AI_DB_LEN];
    u8 i;
    int found = 0;
    u16 best = 0;

    for (i = 0; i < AI_DB_N; i++) {
        u16 ts;
        int n = syscfg_read((u16)(CFG_REMOTE_DB_00 + i), rec, AI_DB_LEN);

        if (n != AI_DB_LEN) {
            continue;
        }
        memcpy(&ts, rec + 2, 2);
        if (ts == 0xffff) {
            continue;
        }
        if (!found || ts >= best) {
            memcpy(out, rec, AI_DB_LEN);
            best = ts;
            found = 1;
        }
    }
    return found;
}

static void link_save(u8 ch)
{
    struct ai_link lk;

    if (ch >= AI_CH_N) {
        return;
    }
    memset(&lk, 0, sizeof(lk));
    lk.magic = AI_LINK_MAGIC;
    if (!db_pick(lk.rec)) {
        return;
    }
    syscfg_write(link_vm_id(ch), &lk, sizeof(lk));
}

static void link_load(u8 ch, u8 clear_if_empty)
{
    struct ai_link lk;
    u8 i;
    int n;

    if (ch >= AI_CH_N) {
        return;
    }
    n = syscfg_read(link_vm_id(ch), &lk, sizeof(lk));
    if (n != (int)sizeof(lk) || lk.magic != AI_LINK_MAGIC) {
        if (clear_if_empty) {
            db_wipe();
        }
        return;
    }
    if (s_nv.ok[ch] && mac_used(s_nv.mac[ch]) &&
        memcmp(lk.rec + 10, s_nv.mac[ch], 6) != 0) {
        return;
    }
    syscfg_write(CFG_REMOTE_DB_00, lk.rec, AI_DB_LEN);
    for (i = 1; i < AI_DB_N; i++) {
        u8 blank[AI_DB_LEN];

        memset(blank, 0xff, sizeof(blank));
        syscfg_write((u16)(CFG_REMOTE_DB_00 + i), blank, AI_DB_LEN);
    }
}

static void apply_identity(u8 ch)
{
    static const char *const names[AI_CH_N] = {
        "KB3C 1",
        "KB3C 2",
        "KB3C 3",
    };
    u8 mac[6];
    u8 name[LOCAL_NAME_LEN];

    if (ch >= AI_CH_N) {
        ch = 0;
    }
    memset(name, 0, sizeof(name));
    memcpy(name, names[ch], strlen(names[ch]));
    if (memcmp(bt_cfg.edr_name, name, LOCAL_NAME_LEN) != 0) {
        memcpy(bt_cfg.edr_name, name, LOCAL_NAME_LEN);
        syscfg_write(CFG_BT_NAME, bt_cfg.edr_name, LOCAL_NAME_LEN);
    }
    memcpy(mac, s_base_mac, 6);
    mac[2] = (u8)(s_base_mac[2] + ch);
    memcpy(bt_cfg.mac_addr, mac, 6);
}

static void arm_hid(void);

static void link_save_now(void *priv)
{
    (void)priv;
    s_link_timer = 0;
    if (!get_total_connect_dev()) {
        return;
    }
    link_save(s_nv.ch);
}

static void link_commit(void *priv)
{
    (void)priv;
    s_link_timer = 0;
    if (!get_total_connect_dev()) {
        return;
    }
    save_nv();
    link_save(s_nv.ch);
    show();
    arm_hid();
    s_link_timer = sys_timeout_add(NULL, link_save_now, 1000);
}

void aikbd_bt_poweron(void)
{
    if (s_nv.ch >= AI_CH_N || !s_nv.ok[s_nv.ch] || !mac_used(s_nv.mac[s_nv.ch])) {
        return;
    }
    memcpy(bt_user_priv_var.auto_connection_addr, s_nv.mac[s_nv.ch], 6);
    bt_user_priv_var.auto_connection_counter = 12 * 1000;
}

static void bt_go(void *priv)
{
    (void)priv;
    s_wait_disc = 0;
    if (!s_switching || s_restarting) {
        return;
    }
    s_restarting = 1;
    if (s_voice) {
        s_voice = 0;
        user_send_cmd_prepare(USER_CTRL_DISCONN_SCO, 0, NULL);
        show();
    }
    link_save(s_old_ch);
    apply_identity(s_nv.ch);
    bt_app_exit();
    s_wait_up = 1;
}

static void hid_kick(void *priv)
{
    (void)priv;
    s_hid_timer = 0;
    if (!get_total_connect_dev() || edr_hid_is_connected()) {
        s_hid_try = 0;
        return;
    }
    user_send_cmd_prepare(USER_CTRL_HID_CONN, 0, NULL);
    if (s_hid_try < 2) {
        s_hid_try++;
        s_hid_timer = sys_timeout_add(NULL, hid_kick, 1000);
    }
}

static void arm_hid(void)
{
    s_hid_try = 0;
    if (s_hid_timer) {
        sys_timeout_del(s_hid_timer);
    }
    s_hid_timer = sys_timeout_add(NULL, hid_kick, 800);
}

static void disc_fallback(void *priv)
{
    (void)priv;
    s_disc_timer = 0;
    if (!s_wait_disc) {
        return;
    }
    bt_go(NULL);
}

static void bt_next(void)
{
    u32 now;

    if (s_switching || s_wait_up || s_quiet) {
        return;
    }
    /* 松开时轮询会切一次，约 200ms 后按键扫描还会再送一次单击。 */
    now = timer_get_ms();
    if (s_ch_ms && (now - s_ch_ms) < 300) {
        return;
    }
    s_ch_ms = now;
    /* 有线时协议栈已经关掉。只改下次拔线要用的通道，不再退出或启动协议栈。 */
    if (aikbd_using_usb()) {
        if (!bt_get_exit_flag()) {
            return;
        }
        s_old_ch = s_nv.ch;
        s_nv.ch = (u8)((s_nv.ch + 1) % AI_CH_N);
        save_nv();
        link_save(s_old_ch);
        apply_identity(s_nv.ch);
        link_load(s_nv.ch, 1);
        show_ch();
        return;
    }
    s_old_ch = s_nv.ch;
    s_switching = 1;
    s_nv.ch = (u8)((s_nv.ch + 1) % AI_CH_N);
    save_nv();
    show_ch();
    stop_page();
    if (s_hid_timer) {
        sys_timeout_del(s_hid_timer);
        s_hid_timer = 0;
    }
    if (s_disc_timer) {
        sys_timeout_del(s_disc_timer);
        s_disc_timer = 0;
    }
    if (s_phone) {
        s_wait_disc = 1;
        user_send_cmd_prepare(USER_CTRL_DISCONNECTION_HCI, 0, NULL);
        s_disc_timer = sys_timeout_add(NULL, disc_fallback, 1200);
    } else {
        bt_go(NULL);
    }
}

static void hid_make(const struct ai_bind *b)
{
    if (!b || !b->code) {
        return;
    }
    if (s_phase) {
        aikbd_hid_set(0, 0, 0);
    }
    if (!aikbd_hid_set(b->mod, b->code, 1)) {
        return;
    }
    s_got = 1;
    s_phase = 1;
    s_phase_tick = 0;
}

static void make_service(void)
{
    if (!s_phase) {
        return;
    }
    if (++s_phase_tick >= AI_REP_MAKE) {
        if (!aikbd_hid_set(0, 0, 0)) {
            return;
        }
        s_phase = 0;
        s_phase_tick = 0;
        s_got = 0;
    }
}

static int hid_release(void)
{
    if (!aikbd_hid_set(0, 0, 0)) {
        return 0;
    }
    s_phase = 0;
    s_phase_tick = 0;
    s_got = 0;
    return 1;
}

static int wheel_code(u8 code)
{
    return code == 0xF8 || code == 0xF9;
}

/* 修饰键含 Ctrl、Shift、Alt、Win，以及它们的组合。 */
static int wheel_mod_hold(void)
{
    return wheel_code(s_hold_bind.code) && s_hold_bind.mod;
}

/*
 * 滚轮和修饰键是两包。松开后先不再发滚轮，修饰键再留 15 拍（150ms），
 * 让主机把最后一格滚轮处理完，再发键盘全零。
 * 返回 1 表示这次已经松开。
 */
#define AI_WHEEL_REL 15

static int finish_hold(void)
{
    if (wheel_mod_hold() && (s_got || aikbd_hid_mod_armed() || s_wheel_rel)) {
        if (!s_wheel_rel) {
            s_wheel_rel = AI_WHEEL_REL;
            return 0;
        }
        if (s_wheel_rel > 1) {
            s_wheel_rel--;
            return 0;
        }
    }
    if (s_got || s_phase || aikbd_hid_mod_armed()) {
        if (!hid_release()) {
            return 0;
        }
    }
    s_wheel_rel = 0;
    s_hold_key = 0xff;
    s_hold_age = 0;
    s_got = 0;
    s_wheel_tick = 0;
    return 1;
}

static void hold_stop(void)
{
    finish_hold();
}

static void hold_down(void)
{
    if (!s_hold_bind.code || s_hold_bind.code == 0xF7) {
        s_got = 1;
        return;
    }
    if (!aikbd_hid_set(s_hold_bind.mod, s_hold_bind.code, 1)) {
        return;
    }
    s_got = 1;
    s_phase = 0;
}

static int voice_bind(const struct ai_bind *b)
{
    return !b || !b->code || b->code == 0xF7;
}

static void hold_start(u8 key)
{
    const struct ai_bind *b;

    if (key == 0) {
        b = &s_k1[s_nv.layer];
    } else if (key == 1) {
        b = &s_k2[s_nv.layer];
    } else {
        b = &s_k3[s_nv.layer];
    }
    if (s_phase || s_got || s_wheel_rel || aikbd_hid_mod_armed()) {
        if (!finish_hold()) {
            return;
        }
    }
    s_hold_key = key;
    s_hold_bind = *b;
    s_hold_age = 0;
    s_wheel_tick = 0;
    hold_down();
}

static void hold_run(void)
{
    if (s_hold_key == 0xff) {
        return;
    }
    /* 滚轮是相对值，按住时隔一段时间再送一格。有修饰键时放慢到 100ms，免得主机积压。 */
    if (wheel_code(s_hold_bind.code)) {
        u8 gap = s_hold_bind.mod ? 10 : 4;

        if (!s_got) {
            hold_down();
            return;
        }
        if (++s_wheel_tick < gap) {
            return;
        }
        s_wheel_tick = 0;
        aikbd_hid_set(s_hold_bind.mod, s_hold_bind.code, 1);
        return;
    }
    if (s_got) {
        return;
    }
    hold_down();
}

int aikbd_voice_on(void)
{
    return s_voice;
}

static void voice_set(u8 on)
{
    /* 只打开采样。SCO 由 Win11 在程序打开麦克风时建立，键盘先拉起会被拆掉并卡住录音机。 */
    s_voice = on ? 1 : 0;
    show();
}

static void ch_scan(void *priv);

#if TCFG_USER_BLE_ENABLE
extern void ble_module_enable(u8 en);
#endif

u8 aikbd_lp_want(void)
{
    return s_asleep;
}

u8 aikbd_user_off(void)
{
    return s_user_off;
}

u8 aikbd_booted(void)
{
    return s_booted;
}

void aikbd_boot_guard(void)
{
    s_booted = 0;
    s_user_off = 0;
    s_off_arm = 0;
    s_off_rel = 0;
    s_off_edge = 0;
}

static void lp_exit(void);
static void lp_radio_busy(void);

/* 屏是关着的。先停掉 powerdown，再合背光。不要复位，也不要重开蓝牙控制器。 */
static void user_on(void)
{
    if (!(s_off_edge && s_booted && s_user_off && s_off_arm)) {
        return;
    }
    lp_radio_busy();
    s_off_edge = 0;
    s_user_off = 0;
    s_off_arm = 0;
    s_off_rel = 0;
    s_asleep = 0;
    s_idle_sec = 0;
    s_pwr_idle = 0;
    s_pwr_grace = 300;
    s_swallow = 1;
    s_swallow_left = 40;
    aikbd_lcd_on();
    show();
    lights_after_panel(s_nv.layer);
    lp_exit();
}

void aikbd_user_off_edge(void)
{
    /* 只记标志。在按键中断里直接复位，上电会卡在背光闪。 */
    if (s_booted && s_user_off && s_off_arm) {
        s_off_edge = 1;
    }
}

/* 关屏关灯后进 powerdown，不进软关机。
 * 软关机把状态锁在电源管理里，电池一直供电就等不到重新上电。
 * 蓝牙控制器保持原样。拆掉再装回来，会在背光刚亮时反复复位。
 */
static void user_poweroff(void)
{
    if (!s_booted || s_user_off) {
        return;
    }
    if (s_voice) {
        voice_set(0);
        if (!aikbd_using_usb()) {
            user_send_cmd_prepare(USER_CTRL_DISCONN_SCO, 0, NULL);
        }
    }
    s_user_off = 1;
    s_off_arm = 0;
    s_off_rel = 0;
    s_asleep = 1;
    s_idle_sec = 0;
    aikbd_led_off();
    aikbd_lcd_off();
}

/* 没连接、扫描也关了，协议栈仍停在 24MHz，整机就停在 5mA。
 * 空闲 160 slot（100ms）后进 idle sleep，芯片才能 powerdown。
 */
void aikbd_lp_quiet(void)
{
    extern void bredr_close_all_scan(void);
    extern void set_idle_period_slot(u16 slot);
    extern void link_task_idle_enable(void);

    if (!s_asleep || s_going_off || aikbd_using_usb() || bt_get_exit_flag()) {
        return;
    }
    stop_page();
    bt_wait_phone_connect_control(0);
    bredr_close_all_scan();
    if (get_total_connect_dev()) {
        return;
    }
    set_idle_period_slot(160);
    link_task_idle_enable();
}

static void lp_radio_busy(void)
{
    extern void set_idle_period_slot(u16 slot);
    extern void link_task_idle_disable(void);

    link_task_idle_disable();
    /* 约 40 秒才考虑 idle sleep，打字间隔远小于这个 */
    set_idle_period_slot(0xFFFF);
}

u8 aikbd_ch_switching(void)
{
    return (u8)(s_switching || s_wait_disc || s_restarting || s_wait_up);
}

/* 唤醒后按休眠前那台主机回连。没有配对记录就只打开可连接。 */
static void lp_reconnect(void)
{
    if (aikbd_using_usb() || bt_get_exit_flag()) {
        return;
    }
    if (s_switching || s_restarting || s_wait_up || s_going_off) {
        return;
    }
    if (get_total_connect_dev()) {
        return;
    }
    if (s_nv.ch >= AI_CH_N || !s_nv.ok[s_nv.ch] || !mac_used(s_nv.mac[s_nv.ch])) {
        bt_wait_phone_connect_control(1);
        return;
    }
    stop_page();
    memcpy(bt_user_priv_var.auto_connection_addr, s_nv.mac[s_nv.ch], 6);
    bt_user_priv_var.auto_connection_counter = 12 * 1000;
    bt_wait_connect_and_phone_connect_switch(0);
}

static void lp_enter(void)
{
    /* 连着主机时 ACL 和可连接扫描停不下来，电流就在 4～6mA。
     * 断开并关掉扫描，射频空闲后芯片才能 powerdown。配对记录留着，唤醒再回连。
     */
    if (s_ch_tid) {
        sys_s_hi_timer_del(s_ch_tid);
        s_ch_tid = 0;
    }
    s_poll_ms = 500;
    if (s_poll_tid) {
        sys_timer_modify(s_poll_tid, s_poll_ms);
    }
#if TCFG_USER_BLE_ENABLE
    ble_module_enable(0);
#endif
    if (aikbd_using_usb() || bt_get_exit_flag()) {
        return;
    }
    aikbd_bt_sniff_set(0);
    stop_page();
    bt_wait_phone_connect_control(0);
    if (get_total_connect_dev()) {
        s_sleep_drop = 1;
        app_bt_hdl.ignore_discon_tone = 1;
        user_send_cmd_prepare(USER_CTRL_DISCONNECTION_HCI, 0, NULL);
    }
    {
        extern void dac_power_off(void);

        dac_power_off();
    }
    aikbd_lp_quiet();
}

static void lp_exit(void)
{
    s_poll_ms = 10;
    if (s_poll_tid) {
        sys_timer_modify(s_poll_tid, s_poll_ms);
    }
    if (!s_ch_tid) {
        s_ch_tid = sys_s_hi_timer_add(NULL, ch_scan, 10);
    }
#if TCFG_USER_BLE_ENABLE
    ble_module_enable(1);
#endif
    lp_radio_busy();
    if (aikbd_using_usb() || bt_get_exit_flag()) {
        s_sleep_drop = 0;
        s_wake_link = 0;
        app_bt_hdl.ignore_discon_tone = 0;
        return;
    }
    if (get_total_connect_dev()) {
        /* 断开事件还在路上。先别回连，也别把断开提示音放出来。 */
        s_wake_link = 1;
        return;
    }
    s_sleep_drop = 0;
    app_bt_hdl.ignore_discon_tone = 0;
    lp_reconnect();
}

static void wake_screen(void)
{
    s_idle_sec = 0;
    if (!s_asleep) {
        return;
    }
    if (!s_panel) {
        s_asleep = 0;
        return;
    }
    s_asleep = 0;
    s_swallow = 1;
    s_swallow_left = 40;
    lp_exit();
    aikbd_lcd_on();
    show();
    lights_after_panel(s_nv.layer);
}

static void load_power(void)
{
    u8 rec[6];
    int n;
    u16 sleep;
    u16 off;

    n = syscfg_read(AI_PWR_VM, rec, 6);
    if (n != 6 || rec[0] != AI_PWR_MAGIC || rec[1] != 1) {
        return;
    }
    sleep = (u16)(rec[2] | ((u16)rec[3] << 8));
    off = (u16)(rec[4] | ((u16)rec[5] << 8));
    if (sleep > 999) {
        sleep = 999;
    }
    if (off > 999) {
        off = 999;
    }
    s_sleep_min = sleep;
    s_off_min = off;
}

static void save_power(void)
{
    u8 rec[6];

    rec[0] = AI_PWR_MAGIC;
    rec[1] = 1;
    rec[2] = (u8)(s_sleep_min & 0xff);
    rec[3] = (u8)(s_sleep_min >> 8);
    rec[4] = (u8)(s_off_min & 0xff);
    rec[5] = (u8)(s_off_min >> 8);
    syscfg_write(AI_PWR_VM, rec, 6);
}

int aikbd_on_power(const u8 *buf, u16 len)
{
    u8 sum = 0;
    u8 i;
    u16 sleep;
    u16 off;

    if (!buf || len < 7 || buf[0] != 0xBE || buf[1] != 1) {
        return 0;
    }
    for (i = 0; i < 6; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[6]) {
        return 0;
    }
    sleep = (u16)(buf[2] | ((u16)buf[3] << 8));
    off = (u16)(buf[4] | ((u16)buf[5] << 8));
    if (sleep > 999) {
        sleep = 999;
    }
    if (off > 999) {
        off = 999;
    }
    s_sleep_min = sleep;
    s_off_min = off;
    s_idle_sec = 0;
    s_power_dirty = 1;
    return 1;
}

/* 主机 0xBF。只记一个标志，键位、灯、图和层都在轮询里改。 */
int aikbd_on_factory(const u8 *buf, u16 len)
{
    if (!buf || len < 3 || buf[0] != 0xBF || buf[1] != 1) {
        return 0;
    }
    if ((u8)(buf[0] ^ buf[1]) != buf[2]) {
        return 0;
    }
    s_factory = 1;
    return 1;
}

static void apply_factory(void)
{
    s_key_dirty = 0;
    s_power_dirty = 0;
    if (s_voice) {
        s_voice = 0;
        if (!aikbd_using_usb()) {
            user_send_cmd_prepare(USER_CTRL_DISCONN_SCO, 0, NULL);
        }
    }
    s_nv.layer = 0;
    save_nv();
    default_keys();
    save_keys();
    s_mac_dirty = 0;
    save_macros(0x7f);
    s_run_on = 0;
    s_run_done = 0;
    s_run_up = 1;
    s_sleep_min = 0;
    s_off_min = 0;
    s_idle_sec = 0;
    save_power();
    aikbd_led_factory();
    aikbd_image_factory();
    if (s_going_off) {
        return;
    }
    if (s_asleep) {
        s_asleep = 0;
        lp_exit();
        aikbd_lcd_on();
        show();
        lights_after_panel(0);
        return;
    }
    show();
    aikbd_led_select(0);
}

static void idle_shutdown(void)
{
    user_poweroff();
}

static void idle_second(void)
{
    u32 need;

    if (s_user_off || s_going_off) {
        return;
    }
    if (s_voice || s_switching || s_restarting || aikbd_image_busy()) {
        s_idle_sec = 0;
        return;
    }
    if (!s_sleep_min && !s_off_min) {
        s_idle_sec = 0;
        if (s_asleep) {
            wake_screen();
        }
        return;
    }
    if (s_idle_sec < 1000000) {
        s_idle_sec++;
    }
    if (s_off_min) {
        need = (u32)s_off_min * 60u;
        if (s_idle_sec >= need) {
            idle_shutdown();
            return;
        }
    }
    if (s_sleep_min && !s_asleep) {
        need = (u32)s_sleep_min * 60u;
        if (s_idle_sec >= need) {
            s_asleep = 1;
            aikbd_led_off();
            aikbd_lcd_off();
            lp_enter();
        }
    }
}

static void bat_pin_init(void)
{
    /* PA4 接电芯分压，100k/100k。数字输入关掉，避免和采样抢这只脚。 */
    gpio_set_die(AI_BAT_PIN, 0);
    gpio_set_direction(AI_BAT_PIN, 1);
    gpio_set_pull_up(AI_BAT_PIN, 0);
    gpio_set_pull_down(AI_BAT_PIN, 0);
    adc_add_sample_ch(AD_CH_PA4);
    /* 电芯不用每 2ms 采一次。采太勤，PB1 通道键会读到电芯电压。 */
    adc_set_sample_freq(AD_CH_PA4, 500);
}

static void keys_poll(void)
{
    u8 raw;
    u8 stable;

    raw = ad_get_key_value();
    if (raw == s_deb_val) {
        if (s_deb_n < 2) {
            s_deb_n++;
        }
    } else {
        s_deb_val = raw;
        s_deb_n = 1;
    }
    if (s_deb_n >= 2) {
        s_stable = s_deb_val;
    }
    stable = s_stable;

    if (stable != 0xff) {
        if (s_user_off) {
            aikbd_user_off_edge();
        } else if (s_asleep) {
            wake_screen();
        } else if (!s_swallow) {
            s_idle_sec = 0;
        }
    }
    if (s_swallow) {
        if (stable != 0xff) {
            s_swallow_left = 40;
            if (stable == 0) {
                s_k1_down = 1;
            }
            return;
        }
        if (s_swallow_left) {
            s_swallow_left--;
            return;
        }
        s_swallow = 0;
        s_k1_down = 0;
        if (s_hold_key != 0xff) {
            hold_stop();
        }
    }

    if (s_arm && stable <= 2) {
        if (s_run_up) {
            return;
        }
        if (s_run_on && s_run_key == stable) {
            return;
        }
        if (s_run_done && s_run_done == (u8)(stable + 1)) {
            /* 手指还按着就再播一遍。松开后这一拍会把 s_run_done 清掉。 */
            if (s_run_tick) {
                s_run_tick--;
            }
            if (s_run_tick) {
                return;
            }
            if (macro_begin(stable)) {
                return;
            }
            return;
        }
        if (macro_len(stable) >= 2) {
            s_k1_down = 0;
            if (s_hold_key != 0xff) {
                hold_stop();
                return;
            }
            if (s_run_on) {
                macro_abort();
                return;
            }
            if (macro_begin(stable)) {
                return;
            }
        }
        if (s_run_on) {
            macro_abort();
            return;
        }
        if (stable == 0 && voice_bind(&s_k1[s_nv.layer])) {
            if (s_hold_key != 0xff) {
                hold_stop();
            } else if (!s_k1_down) {
                s_k1_down = 1;
                voice_set(!s_voice);
            }
        } else if (s_hold_key != stable) {
            s_k1_down = 0;
            hold_start(stable);
        } else if (raw != s_hold_key && wheel_mod_hold()) {
            /* 手指已经离开，消抖确认前不再补一格滚轮 */
        } else {
            if (s_wheel_rel) {
                s_wheel_rel = 0;
            }
            hold_run();
        }
    } else {
        s_run_done = 0;
        if (s_k1_down) {
            s_k1_down = 0;
        }
        if (s_hold_key != 0xff) {
            hold_stop();
        }
    }
}

/*
 * 硬件定时器里只记按下/松开。切通道放到应用线程。
 * 蓝牙射频会让 PB1 采样发飘：短按经常凑不齐连续两次进窗，
 * 旧逻辑一出窗就把未完成的消抖清掉，单次短按就丢了。
 * 改成：一次进窗就算按下；按住期间允许短暂出窗；连续两次出窗才松开。
 */
static void ch_scan(void *priv)
{
    u16 ad;

    (void)priv;
    ad = adc_get_value(AD_CH_PB1);
    if (ad > TCFG_ADKEY_VOLTAGE3 && ad < 960) {
        s_rf_miss = 0;
        if (!s_rf_down) {
            s_rf_down = 1;
            s_rf_hold = 0;
        } else if (s_rf_hold < 60000) {
            s_rf_hold++;
        }
    } else if (s_rf_down) {
        if (s_rf_miss < 2) {
            s_rf_miss++;
            return;
        }
        /* hold>=1 滤掉单点噪声；满 2 秒当误触不切。这次松开就决定。 */
        if (s_rf_hold >= 1 && s_rf_hold < 200 && !s_asleep && !s_swallow) {
            s_ch_evt = 1;
        }
        s_rf_down = 0;
        s_rf_hold = 0;
        s_rf_miss = 0;
    }
}

static void rf_power(u8 page, u8 inq)
{
    extern void bt_max_pwr_set(u8 pwr, u8 pg_pwr, u8 iq_pwr, u8 ble_pwr);

    bt_max_pwr_set(app_var.rf_power, page, inq, app_var.ble_rf_power);
}

static void rf_step(void)
{
    extern int bt_wait_connect_and_phone_connect_switch(void *p);

    if (s_rf_phase == 1) {
        /* 回连先用低功率，电流台阶小一些。屏保持开机时那一帧，不复位、不重画。 */
        rf_power(2, 4);
        bt_wait_connect_and_phone_connect_switch(0);
        s_rf_phase = 2;
        s_rf_ms = 600;
        return;
    }
    rf_power(5, 8);
    s_rf_phase = 0;
}

void aikbd_radio_up(void)
{
    if (s_rf_phase) {
        return;
    }
    s_rf_phase = 1;
    s_rf_ms = 400;
}

static void poll(void *priv)
{
    u8 linked;
    u8 bars;
    extern u8 aikbd_bat_bars(void);

    (void)priv;
    if (s_rf_phase && !s_going_off) {
        if (s_rf_ms > s_poll_ms) {
            s_rf_ms = (u16)(s_rf_ms - s_poll_ms);
        } else {
            s_rf_ms = 0;
            rf_step();
        }
    }
    if (s_factory) {
        s_factory = 0;
        apply_factory();
    }
    if (s_quota_dirty) {
        s_quota_dirty = 0;
        if (!s_asleep) {
            show();
        }
        save_quota();
    }
    if (s_key_dirty) {
        s_key_dirty = 0;
        save_keys();
    }
    if (s_mac_dirty) {
        u8 bits = s_mac_dirty;

        save_macros(bits);
        s_mac_dirty &= (u8)~bits;
    }
    if (s_power_dirty) {
        s_power_dirty = 0;
        save_power();
        s_idle_sec = 0;
        if (!s_user_off && !s_sleep_min && !s_off_min && s_asleep) {
            wake_screen();
        }
    }
    aikbd_led_flush();
    user_on();
    if (adc_get_value(AD_CH_PB1) > TCFG_ADKEY_VOLTAGE3) {
        s_arm = 1;
        s_pwr_idle = 1;
    }
    /* 先认语音键，再碰图片。否则整幅图还在画的时候，这一下按键会被吃掉。 */
    if (s_going_off) {
        return;
    }
    make_service();
    keys_poll();
    user_on();
    /* 关机那一下松开后要稳定 300ms，松手弹跳不能当成开机。 */
    if (s_user_off && !s_off_arm) {
        if (adc_get_value(AD_CH_PB1) > TCFG_ADKEY_VOLTAGE3 && s_stable == 0xff) {
            if (s_off_rel < 30) {
                s_off_rel++;
            } else {
                s_off_arm = 1;
                lp_enter();
            }
        } else {
            s_off_rel = 0;
        }
    }
    if (s_ch_evt) {
        s_ch_evt = 0;
        if (!s_asleep && !s_swallow) {
            bt_next();
        }
    }
    macro_poll();
    if (aikbd_image_poll(s_nv.layer)) {
        if (!s_asleep && !s_voice) {
            show();
        }
    }
    phone_poll();
    linked = s_phone;
    if (linked != s_ui_link) {
        s_ui_link = linked;
        if (s_panel && !s_asleep) {
            aikbd_lcd_link(s_nv.ch, linked);
        }
    }
    if (s_pwr_grace) {
        if (s_pwr_grace > (s_poll_ms / 10)) {
            s_pwr_grace = (u16)(s_pwr_grace - (s_poll_ms / 10));
        } else {
            s_pwr_grace = 0;
        }
    }
    /* 开机后若 AD 一直落在 POWER 档，清掉长按计数，防止“自动关机” */
    if (!s_pwr_idle) {
        extern struct key_driver_para adkey_scan_para;
        adkey_scan_para.press_cnt = 0;
        adkey_scan_para.filter_cnt = 0;
        adkey_scan_para.last_key = NO_KEY;
    }
    if (++s_ui_bat_tick >= 50) {
        extern int aikbd_bat_poll(void);
        extern u8 aikbd_bat_percent(void);
        extern void aikbd_lcd_battery(u8 bars);
        u8 p;
        u8 level;

        s_ui_bat_tick = 0;
        if (aikbd_bat_poll()) {
            bars = aikbd_bat_bars();
            s_ui_bat = bars;
            if (s_panel && !s_asleep) {
                aikbd_lcd_battery(bars);
            }
        }
        p = aikbd_bat_percent();
        level = (p < 5) ? 0 : (u8)((p - 5) / 10);
        if (level != s_ui_phone) {
            s_ui_phone = level;
            push_bat(NULL);
        }
    }
    if (s_quiet) {
        s_quiet--;
    }
    if (s_wait_up && bt_get_exit_flag()) {
        s_wait_up = 0;
        s_switching = 0;
        s_restarting = 0;
        link_load(s_nv.ch, 1);
        bt_task_start();
        sys_key_event_enable();
        s_quiet = 30;   /* 约 300ms，避免切完后短按仍被吃掉 */
        show_ch();
    }
    if (adc_get_value(AD_CH_PB1) > TCFG_ADKEY_VOLTAGE3) {
        s_arm = 1;
    }
    s_idle_div = (u8)(s_idle_div + (s_poll_ms / 10));
    if (s_idle_div >= 100) {
        s_idle_div = 0;
        idle_second();
    }
    if (s_going_off) {
        return;
    }
    if (s_panel && s_voice && !s_asleep) {
        if (++s_wave_div >= 8) {
            s_wave_div = 0;
            aikbd_lcd_wave_tick();
        }
    } else {
        s_wave_div = 0;
    }

}

void aikbd_bt_linked(u8 *addr)
{
    if (!addr || !mac_used(addr) || s_nv.ch >= AI_CH_N) {
        return;
    }
    memcpy(s_nv.mac[s_nv.ch], addr, 6);
    s_nv.ok[s_nv.ch] = 1;
    /* 配对还没完成，这里不刷整屏、不写闪存 */
    if (s_link_timer) {
        sys_timeout_del(s_link_timer);
    }
    s_link_timer = sys_timeout_add(NULL, link_commit, 2000);
    sys_timeout_add(NULL, push_bat, 2000);
}

void aikbd_bt_unlinked(void)
{
    u8 wake = s_wake_link;

    if (s_link_timer) {
        sys_timeout_del(s_link_timer);
        s_link_timer = 0;
    }
    if (s_sleep_drop) {
        s_sleep_drop = 0;
    }
    s_wake_link = 0;
    if (s_asleep && !s_going_off) {
        aikbd_lp_quiet();
    }
    if (wake && !s_asleep && !s_going_off) {
        lp_reconnect();
    }
    if (!s_wait_disc) {
        return;
    }
    s_wait_disc = 0;
    if (s_disc_timer) {
        sys_timeout_del(s_disc_timer);
        s_disc_timer = 0;
    }
    sys_timeout_add(NULL, bt_go, 200);
}

int aikbd_on_key(int key_event)
{
    if (s_user_off) {
        aikbd_user_off_edge();
        return 1;
    }
    if (s_asleep || s_swallow) {
        if (s_asleep) {
            wake_screen();
        }
        return 1;
    }
    s_idle_sec = 0;
    if (key_event == KEY_AI_CH) {
        s_arm = 1;
        bt_next();
        return 1;
    }
    if (!s_arm) {
        switch (key_event) {
        case KEY_AI_K1:
        case KEY_AI_K2:
        case KEY_AI_K3:
        case KEY_AI_LAYER:
        case KEY_AI_ENC0:
        case KEY_AI_ENC1:
        case KEY_POWEROFF:
        case KEY_POWEROFF_HOLD:
            return 1;
        default:
            return 0;
        }
    }

    switch (key_event) {
    case KEY_AI_K1:
    case KEY_AI_K2:
    case KEY_AI_K3:
        return 1;
    case KEY_AI_LAYER:
        s_nv.layer = (u8)((s_nv.layer + 1) % AI_LAYER_N);
        save_nv();
        show();
        aikbd_led_select(s_nv.layer);
        return 1;
    case KEY_AI_ENC0:
        tap_bind(&s_ccw[s_nv.layer]);
        return 1;
    case KEY_AI_ENC1:
        tap_bind(&s_cw[s_nv.layer]);
        return 1;
    case KEY_POWEROFF:
    case KEY_POWEROFF_HOLD:
        /* 必须先见过空闲，再按住 POWER，才是用户关机 */
        if (s_pwr_grace || !s_pwr_idle) {
            return 1;
        }
        user_poweroff();
        return 1;
    default:
        return 0;
    }
}

void aikbd_init(void)
{
    int n;

    aikbd_boot_guard();
    n = syscfg_read(CFG_BT_MAC_ADDR, s_base_mac, 6);
    if (n != 6) {
        memcpy(s_base_mac, bt_cfg.mac_addr, 6);
    }
    load_nv();
    default_keys();
    load_keys();
    load_macros();
    lift_esc_factory();
    load_power();
    bat_pin_init();
    s_pwr_grace = 800; /* 约 8 秒保护窗 */
    s_pwr_idle = 0;
    {
        extern struct key_driver_para adkey_scan_para;
        extern u8 goto_poweroff_first_flag;

        adkey_scan_para.press_cnt = 0;
        adkey_scan_para.filter_cnt = 0;
        adkey_scan_para.click_cnt = 0;
        adkey_scan_para.click_delay_cnt = 0;
        adkey_scan_para.last_key = NO_KEY;
        goto_poweroff_first_flag = 0;
    }
    /*
     * Q3 在射频发射之前合上。20µF 先充完，后面的回连不再叠一次合闸电流。
     */
    s_panel = 1;
    s_rf_phase = 0;
    s_rf_ms = 0;
    aikbd_rail_on();
    aikbd_led_init();
    aikbd_led_off();
    aikbd_lcd_init();
    show();
    lights_after_panel(s_nv.layer);
    apply_identity(s_nv.ch);
    {
        u8 rec[AI_DB_LEN];

        if (!db_pick(rec)) {
            link_load(s_nv.ch, 0);
        }
    }
    s_poll_ms = 10;
    s_booted = 1;
    s_poll_tid = sys_timer_add(NULL, poll, s_poll_ms);
    s_ch_tid = sys_s_hi_timer_add(NULL, ch_scan, 10);
}
