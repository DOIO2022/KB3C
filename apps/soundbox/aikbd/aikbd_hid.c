#include "app_config.h"
#include "system/includes.h"
#include "app_task.h"
#include "btstack/avctp_user.h"

/*
 * 报告 1：键盘，8 字节（修饰键、保留、6 个键码）
 * 报告 2：消费类，2 字节用法。音量、静音、播放等
 * 报告 3：鼠标，4 字节（按键、X、Y、滚轮）。滚轮是相对值
 */
const u8 aikbd_hid_report_desc[] = {
    0x05, 0x01,
    0x09, 0x06,
    0xA1, 0x01,
    0x85, 0x01,
    0x05, 0x07,
    0x19, 0xE0,
    0x29, 0xE7,
    0x15, 0x00,
    0x25, 0x01,
    0x75, 0x01,
    0x95, 0x08,
    0x81, 0x02,
    0x95, 0x01,
    0x75, 0x08,
    0x81, 0x01,
    0x95, 0x05,
    0x75, 0x01,
    0x05, 0x08,
    0x19, 0x01,
    0x29, 0x05,
    0x91, 0x02,
    0x95, 0x01,
    0x75, 0x03,
    0x91, 0x01,
    0x95, 0x06,
    0x75, 0x08,
    0x15, 0x00,
    0x26, 0xFF, 0x00,
    0x05, 0x07,
    0x19, 0x00,
    0x2A, 0xFF, 0x00,
    0x81, 0x00,
    0xC0,

    0x05, 0x0C,
    0x09, 0x01,
    0xA1, 0x01,
    0x85, 0x02,
    0x15, 0x00,
    0x26, 0xFF, 0x03,
    0x19, 0x00,
    0x2A, 0xFF, 0x03,
    0x75, 0x10,
    0x95, 0x01,
    0x81, 0x00,
    0xC0,

    0x05, 0x01,
    0x09, 0x02,
    0xA1, 0x01,
    0x85, 0x03,
    0x09, 0x01,
    0xA1, 0x00,
    0x05, 0x09,
    0x19, 0x01,
    0x29, 0x03,
    0x15, 0x00,
    0x25, 0x01,
    0x95, 0x03,
    0x75, 0x01,
    0x81, 0x02,
    0x95, 0x01,
    0x75, 0x05,
    0x81, 0x01,
    0x05, 0x01,
    0x09, 0x30,
    0x09, 0x31,
    0x09, 0x38,
    0x15, 0x81,
    0x25, 0x7F,
    0x75, 0x08,
    0x95, 0x03,
    0x81, 0x06,
    0xC0,
    0xC0,
};

const u16 aikbd_hid_report_desc_size = sizeof(aikbd_hid_report_desc);

extern int aikbd_usb_hid_write(const u8 *buf, u32 len);
extern int aikbd_usb_hid_ready(void);
extern int aikbd_usb_cable(void);
extern void edr_hid_data_send(u8 report_id, u8 *data, u16 len);
extern int edr_hid_is_connected(void);

int aikbd_using_usb(void)
{
    if (aikbd_usb_cable()) {
        return 1;
    }
    return app_check_curr_task(APP_PC_TASK);
}

#define AI_VOL_DN  0xF1
#define AI_VOL_UP  0xF2
#define AI_WHEEL_UP 0xF8
#define AI_WHEEL_DN 0xF9

static u16 media_usage(u8 code)
{
    switch (code) {
    case 0xF0:
        return 0x00E2;
    case AI_VOL_DN:
        return 0x00EA;
    case AI_VOL_UP:
        return 0x00E9;
    case 0xF3:
        return 0x00CD;
    case 0xF4:
        return 0x00B6;
    case 0xF5:
        return 0x00B5;
    case 0xF6:
        return 0x00B7;
    default:
        return 0;
    }
}

static int send_keyboard(u8 mod, u8 key, u8 down)
{
    u8 raw[8];
    u8 usb[9];

    memset(raw, 0, sizeof(raw));
    if (down) {
        raw[0] = mod;
        raw[2] = key;
    }
    if (aikbd_usb_hid_ready()) {
        usb[0] = 0x01;
        memcpy(usb + 1, raw, 8);
        return aikbd_usb_hid_write(usb, sizeof(usb));
    }
    if (aikbd_using_usb() || !edr_hid_is_connected()) {
        return 0;
    }
    edr_hid_data_send(1, raw, sizeof(raw));
    return 1;
}

static int send_mouse(s8 wheel)
{
    u8 raw[4];
    u8 usb[5];

    raw[0] = 0;
    raw[1] = 0;
    raw[2] = 0;
    raw[3] = (u8)wheel;
    if (aikbd_usb_hid_ready()) {
        usb[0] = 0x03;
        memcpy(usb + 1, raw, 4);
        return aikbd_usb_hid_write(usb, sizeof(usb));
    }
    if (aikbd_using_usb() || !edr_hid_is_connected()) {
        return 0;
    }
    edr_hid_data_send(3, raw, sizeof(raw));
    return 1;
}

static int send_consumer(u16 usage)
{
    u8 raw[2];
    u8 usb[3];

    raw[0] = (u8)usage;
    raw[1] = (u8)(usage >> 8);
    if (aikbd_usb_hid_ready()) {
        usb[0] = 0x02;
        usb[1] = raw[0];
        usb[2] = raw[1];
        return aikbd_usb_hid_write(usb, sizeof(usb));
    }
    if (aikbd_using_usb() || !edr_hid_is_connected()) {
        return 0;
    }
    edr_hid_data_send(2, raw, sizeof(raw));
    return 1;
}

static u8 s_mod_down;
static u8 s_consumer_on;

int aikbd_hid_mod_armed(void)
{
    return s_mod_down ? 1 : 0;
}

int aikbd_hid_set(u8 mod, u8 code, u8 down)
{
    u16 usage;

    if (!down || !code || code == 0xF7) {
        /*
         * USB 同一中断端点一次只能成功一包。音量松开必须先清消费类；
         * 若先发空键盘再清音量，清零失败时主机会一直连发音量。
         */
        if (s_consumer_on) {
            if (!send_consumer(0)) {
                return 0;
            }
            s_consumer_on = 0;
            if (aikbd_usb_hid_ready() && s_mod_down) {
                return 0;
            }
        }
        if (s_mod_down) {
            if (!send_keyboard(0, 0, 0)) {
                return 0;
            }
            s_mod_down = 0;
            return 1;
        }
        return send_keyboard(0, 0, 0) ? 1 : 0;
    }
    if (code == AI_WHEEL_UP || code == AI_WHEEL_DN) {
        /* 同一条 USB 中断端点一次只能发一包，修饰键和滚轮要分开送 */
        mod &= 0x0f;
        if (mod) {
            if (s_mod_down != mod) {
                if (!send_keyboard(mod, 0, 1)) {
                    return 0;
                }
                s_mod_down = mod;
                if (aikbd_usb_hid_ready()) {
                    return 0;
                }
            }
        } else if (s_mod_down) {
            if (!send_keyboard(0, 0, 0)) {
                return 0;
            }
            s_mod_down = 0;
            if (aikbd_usb_hid_ready()) {
                return 0;
            }
        }
        return send_mouse(code == AI_WHEEL_UP ? 1 : -1);
    }
    usage = media_usage(code);
    if (usage) {
        if (!send_consumer(usage)) {
            return 0;
        }
        s_consumer_on = 1;
        return 1;
    }
    return send_keyboard(mod, code, 1);
}

void aikbd_hid_tap(u8 mod, u8 code)
{
    u8 n;

    if (!code) {
        return;
    }
    for (n = 0; n < 6; n++) {
        if (aikbd_hid_set(mod, code, 1)) {
            break;
        }
        os_time_dly(1);
    }
    os_time_dly(2);
    for (n = 0; n < 10; n++) {
        if (aikbd_hid_set(0, 0, 0)) {
            break;
        }
        os_time_dly(1);
    }
}
