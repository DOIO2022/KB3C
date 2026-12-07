#include "aikbd.h"
#include "system/includes.h"
#include "system/timer.h"
#include "asm/gpio.h"
#include "asm/clock.h"
#include "syscfg_id.h"
#include <string.h>

/*
 * PA0 → 灯珠0 → 灯珠1 → 灯珠2
 * 电源与屏共用 PB5→AO3401A，关电后不要再往 PA0 推波形。
 * 灯珠 0：层颜色，七层七色，固件固定
 * 灯珠 1、2：客户端灯效，两颗同一套
 */
#define AI_LED_N        3
#define AI_LED_PIN      IO_PORTA_00
#define AI_LAYER_BRI    80
#define AI_FX_TICK_MS   80
#define AI_LIGHT_VM     7
#define AI_LIGHT_MAGIC  0xBD

static const u8 s_layer_rgb[7][3] = {
    {255, 120, 40},   /* Claude  橙 */
    {80, 160, 255},   /* Codex   蓝 */
    {180, 80, 255},   /* Cursor  紫 */
    {0, 200, 120},    /* Custom1 绿 */
    {255, 60, 80},    /* Custom2 红 */
    {255, 220, 40},   /* Custom3 黄 */
    {0, 210, 220},    /* Custom4 青 */
};

struct ai_fx {
    u8 effect; /* 0 关 1 常亮 2 呼吸 3 幻彩 4 跑马 */
    u8 r;
    u8 g;
    u8 b;
    u8 bri;
    u8 speed; /* 0.1s 为单位，25 = 2.5s */
};

struct ai_light_nv {
    u8 magic;
    struct ai_fx fx[7];
};

static struct ai_fx s_fx[7];
static u8 s_layer;
static u8 s_phase;
static u8 s_off;
static u8 s_pin_ready;
static u8 s_dirty;
static u8 s_live;
static u16 s_fx_tid;
static u8 s_scale = 1;

static void fx_default(void)
{
    u8 i;

    for (i = 0; i < 7; i++) {
        s_fx[i].effect = 1;
        s_fx[i].r = 0;
        s_fx[i].g = 255;
        s_fx[i].b = 0;
        s_fx[i].bri = 100;
        s_fx[i].speed = 25;
    }
}

static void io_out(u32 pin, u32 val)
{
    gpio_set_pull_up(pin, 0);
    gpio_set_pull_down(pin, 0);
    gpio_set_die(pin, 1);
    gpio_set_hd(pin, 1);
    gpio_direction_output(pin, val);
}

static void ws_sync_scale(void)
{
    int hz = clk_get("sys");
    int s;

    if (hz < 24000000) {
        hz = 24000000;
    }
    s = (hz + 12000000) / 24000000;
    if (s < 1) {
        s = 1;
    }
    if (s > 8) {
        s = 8;
    }
    s_scale = (u8)s;
}

static void ws_nop4(void)
{
    u8 n = s_scale;

    do {
        __asm__ volatile("nop");
        __asm__ volatile("nop");
        __asm__ volatile("nop");
        __asm__ volatile("nop");
    } while (--n);
}

static void ws_send_byte(u8 b)
{
    u8 i;

    for (i = 0; i < 8; i++) {
        if (b & 0x80) {
            JL_PORTA->OUT |= BIT(0);
            ws_nop4();
            ws_nop4();
            JL_PORTA->OUT &= ~BIT(0);
        } else {
            JL_PORTA->OUT |= BIT(0);
            JL_PORTA->OUT &= ~BIT(0);
            ws_nop4();
        }
        b <<= 1;
    }
}

static void ws_reset(void)
{
    u16 n;
    u16 lim = (u16)(2000 * s_scale);

    JL_PORTA->OUT &= ~BIT(0);
    for (n = 0; n < lim; n++) {
        __asm__ volatile("nop");
    }
}

static void ws_show(u8 r1, u8 g1, u8 b1, u8 r2, u8 g2, u8 b2)
{
    u8 grb[AI_LED_N][3];
    u8 i;
    u8 lbri = AI_LAYER_BRI;
    const u8 *c;

    if (s_layer > 6) {
        s_layer = 0;
    }
    c = s_layer_rgb[s_layer];
    grb[0][0] = (u8)((u16)c[1] * lbri / 100);
    grb[0][1] = (u8)((u16)c[0] * lbri / 100);
    grb[0][2] = (u8)((u16)c[2] * lbri / 100);
    grb[1][0] = g1;
    grb[1][1] = r1;
    grb[1][2] = b1;
    grb[2][0] = g2;
    grb[2][1] = r2;
    grb[2][2] = b2;

    if (!s_pin_ready) {
        io_out(AI_LED_PIN, 0);
        s_pin_ready = 1;
    }
    ws_sync_scale();
    local_irq_disable();
    for (i = 0; i < AI_LED_N; i++) {
        ws_send_byte(grb[i][0]);
        ws_send_byte(grb[i][1]);
        ws_send_byte(grb[i][2]);
    }
    ws_reset();
    local_irq_enable();
}

static void scale_rgb(u8 r, u8 g, u8 b, u8 bri, u8 *or, u8 *og, u8 *ob)
{
    *or = (u8)((u16)r * bri / 100);
    *og = (u8)((u16)g * bri / 100);
    *ob = (u8)((u16)b * bri / 100);
}

static void paint_both(u8 r, u8 g, u8 b, u8 bri)
{
    u8 rr, gg, bb;

    scale_rgb(r, g, b, bri, &rr, &gg, &bb);
    ws_show(rr, gg, bb, rr, gg, bb);
}

static void paint_one(u8 which, u8 r, u8 g, u8 b, u8 bri)
{
    u8 rr, gg, bb;

    scale_rgb(r, g, b, bri, &rr, &gg, &bb);
    if (which) {
        ws_show(0, 0, 0, rr, gg, bb);
    } else {
        ws_show(rr, gg, bb, 0, 0, 0);
    }
}

static void wheel(u8 hue, u8 *r, u8 *g, u8 *b)
{
    u8 region = (u8)(hue / 43);
    u8 rem = (u8)((hue - region * 43) * 6);
    u8 q = (u8)(255 - rem);

    switch (region) {
    case 0: *r = 255; *g = rem; *b = 0; break;
    case 1: *r = q; *g = 255; *b = 0; break;
    case 2: *r = 0; *g = 255; *b = rem; break;
    case 3: *r = 0; *g = q; *b = 255; break;
    case 4: *r = rem; *g = 0; *b = 255; break;
    default: *r = 255; *g = 0; *b = q; break;
    }
}

static u16 speed_period_ms(u8 tenths)
{
    if (tenths < 1) {
        tenths = 1;
    }
    if (tenths > 50) {
        tenths = 50;
    }
    return (u16)tenths * 100;
}

static u8 speed_step(u8 tenths, u16 full)
{
    u16 period = speed_period_ms(tenths);
    u32 step;

    if (period < AI_FX_TICK_MS) {
        period = AI_FX_TICK_MS;
    }
    step = ((u32)full * AI_FX_TICK_MS + period / 2) / period;
    if (step < 1) {
        step = 1;
    }
    if (step > 64) {
        step = 64;
    }
    return (u8)step;
}

static void fx_stop(void)
{
    if (s_fx_tid) {
        sys_timer_del(s_fx_tid);
        s_fx_tid = 0;
    }
}

static void fx_tick(void *priv)
{
    struct ai_fx *f;
    u8 step;
    u8 tri;
    u8 level;
    u8 r, g, b;

    (void)priv;
    if (s_off || !aikbd_rail_is_on() || s_layer > 6) {
        return;
    }
    f = &s_fx[s_layer];
    if (f->effect == 2) {
        step = speed_step(f->speed, 256);
        s_phase = (u8)(s_phase + step);
        tri = (s_phase < 128) ? (u8)(s_phase * 2) : (u8)((255 - s_phase) * 2);
        level = (u8)(((u16)tri * f->bri) / 255);
        paint_both(f->r, f->g, f->b, level);
    } else if (f->effect == 3) {
        step = speed_step(f->speed, 256);
        s_phase = (u8)(s_phase + step);
        wheel(s_phase, &r, &g, &b);
        paint_both(r, g, b, f->bri);
    } else if (f->effect == 4) {
        step = speed_step(f->speed, 32);
        s_phase = (u8)(s_phase + step);
        paint_one((u8)((s_phase / 16) & 1), f->r, f->g, f->b, f->bri);
    }
}

static void refresh(void)
{
    struct ai_fx *f;

    if (s_off || !aikbd_rail_is_on()) {
        return;
    }
    fx_stop();
    s_phase = 0;
    f = &s_fx[s_layer];
    if (f->effect == 2 || f->effect == 3 || f->effect == 4) {
        s_fx_tid = sys_timer_add(NULL, fx_tick, AI_FX_TICK_MS);
        fx_tick(NULL);
    } else if (f->effect == 0) {
        paint_both(0, 0, 0, 0);
    } else {
        paint_both(f->r, f->g, f->b, f->bri);
    }
}

static void load_nv(void)
{
    struct ai_light_nv rec;
    int n;

    n = syscfg_read(AI_LIGHT_VM, &rec, sizeof(rec));
    if (n != (int)sizeof(rec) || rec.magic != AI_LIGHT_MAGIC) {
        return;
    }
    memcpy(s_fx, rec.fx, sizeof(s_fx));
}

void aikbd_led_factory(void)
{
    fx_default();
    s_dirty = 1;
    s_layer = 0;
}

void aikbd_led_flush(void)
{
    struct ai_light_nv rec;

    if (s_dirty) {
        s_dirty = 0;
        rec.magic = AI_LIGHT_MAGIC;
        memcpy(rec.fx, s_fx, sizeof(s_fx));
        syscfg_write(AI_LIGHT_VM, &rec, sizeof(rec));
    }
    if (s_live) {
        s_live = 0;
        refresh();
    }
}

void aikbd_led_select(u8 layer)
{
    if (layer > 6) {
        layer = 0;
    }
    s_off = 0;
    s_layer = layer;
    refresh();
}

void aikbd_led_off(void)
{
    s_off = 1;
    fx_stop();
    if (!s_pin_ready) {
        io_out(AI_LED_PIN, 0);
        s_pin_ready = 1;
    }
    ws_sync_scale();
    local_irq_disable();
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_send_byte(0);
    ws_reset();
    local_irq_enable();
    JL_PORTA->OUT &= ~BIT(0);
}

void aikbd_led_init(void)
{
    fx_default();
    load_nv();
    io_out(AI_LED_PIN, 0);
    s_pin_ready = 1;
    s_off = 0;
    s_layer = 0;
}

int aikbd_on_light(const u8 *buf, u16 len)
{
    u8 i;
    u8 sum = 0;
    u8 layer;
    struct ai_fx *f;

    if (!buf || len < 10 || buf[0] != AI_LIGHT_MAGIC || buf[1] != 1) {
        return 0;
    }
    for (i = 0; i < 9; i++) {
        sum ^= buf[i];
    }
    if (sum != buf[9]) {
        return 0;
    }
    layer = buf[2];
    if (layer > 6 || buf[3] > 4 || buf[7] > 100) {
        return 0;
    }
    f = &s_fx[layer];
    f->effect = buf[3];
    f->r = buf[4];
    f->g = buf[5];
    f->b = buf[6];
    f->bri = buf[7];
    f->speed = buf[8] > 50 ? 50 : buf[8];
    s_dirty = 1;
    if (!s_off && layer == s_layer) {
        s_live = 1;
    }
    return 1;
}
