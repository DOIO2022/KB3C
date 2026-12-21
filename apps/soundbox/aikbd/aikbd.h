#ifndef AIKBD_H
#define AIKBD_H

#include "typedef.h"

void aikbd_init(void);
/* 协议栈已起来、经典回连还没开始时调用。先等一会再低功率回连。 */
void aikbd_radio_up(void);
/* 已处理返回 1。POWER 长按关机后休眠，下次按键合背光开机 */
int aikbd_on_key(int key_event);
void aikbd_bt_linked(u8 *addr);
/* 主机 0xB5 短包。只收前三层，层序从 Claude/Cursor/Codex 对到本机 Claude/Codex/Cursor */
int aikbd_on_usage(const u8 *buf, u16 len);
/* 主机 0xBC。一层五个键：K1、K2、K3、拨轮下、拨轮上。版本 0 只选定要读的层 */
int aikbd_on_keys(const u8 *buf, u16 len);
/* 把上次选定的那一层填成 0xBC 包，给 USB 读取。若刚选定了宏，则填 0xC1 */
void aikbd_keys_export(u8 *dst, u16 cap);
/* 主机 0xC1。K1、K2、K3 的多步宏。版本 0 只选定要读的层和键，版本 1 写入。拨轮没有宏 */
int aikbd_on_macro(const u8 *buf, u16 len);
/* 主机 0xBD。一层的灯效，写到三颗灯珠 */
int aikbd_on_light(const u8 *buf, u16 len);
/* 主机 0xB9。Custom1–4 的 128×95 屏幕图，走 USB */
int aikbd_on_image(const u8 *buf, u16 len);
/* 把收齐的图写入闪存，开机后再读回。返回 1 时要重画当前层 */
int aikbd_image_poll(u8 layer);
/* 正在收图或写图时不要按空闲计时 */
int aikbd_image_busy(void);
/* 主机 0xBE。休眠分钟、关机分钟，0 表示关。只记下来，闪存在轮询里写 */
int aikbd_on_power(const u8 *buf, u16 len);
/* 主机 0xBF。回到第一层，键位、灯光、屏幕图和休眠时间恢复默认。只记下来 */
int aikbd_on_factory(const u8 *buf, u16 len);
void aikbd_led_factory(void);
void aikbd_image_factory(void);
const u8 *aikbd_image_cached(u8 layer);
int aikbd_image_row(u8 layer, u16 row, u8 *dst);
u8 aikbd_image_seq(void);
void aikbd_led_init(void);
void aikbd_led_select(u8 layer);
void aikbd_led_off(void);
void aikbd_led_flush(void);

/* PB5 控 AO3401A：屏和 RGB 共电源。on=供电，off=切断 */
void aikbd_rail_hold_off(void);
void aikbd_rail_on(void);
void aikbd_rail_off(void);
u8 aikbd_rail_is_on(void);
/* 1：键盘处于休眠，允许蓝牙 sniff / 芯片 powerdown */
u8 aikbd_lp_want(void);
/* 1：用户已经关机。按键要复位开机，不要只把屏唤醒 */
u8 aikbd_user_off(void);
/* 1：键盘初始化已完成。在此之前不要动 PB5 */
u8 aikbd_booted(void);
/* 上电一开始就清掉上次关机留下的标志，避免复位循环 */
void aikbd_boot_guard(void);
/* 关机后 PB1 又来了下降沿，且 POWER 已经松开过 */
void aikbd_user_off_edge(void);
/* 休眠且没有链路时，关掉扫描并让协议栈进 idle sleep */
void aikbd_lp_quiet(void);
/* 1：正在切换蓝牙通道，断开后不要立刻重新打开扫描 */
u8 aikbd_ch_switching(void);

#endif
