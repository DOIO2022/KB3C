#include "aikbd.h"
#include "system/includes.h"
#include "asm/gpio.h"

/*
 * PB5 → AO3401A Gate，高边开关屏和三颗 RGB 的电源。
 * 低电平导通，高电平关断。关断前先把信号脚拉低，避免 IO 倒灌。
 */
#define AI_RAIL_PIN     IO_PORTB_05
#define AI_LED_PIN      IO_PORTA_00
#define LCD_SCK         IO_PORTB_07
#define LCD_MOSI        IO_PORTB_06
#define LCD_CS          IO_PORTB_04
#define LCD_DC          IO_PORTC_05
#define LCD_RST         IO_PORTC_04

extern void delay_2ms(int cnt);

static u8 s_on;

static void pin_out(u32 pin, int val)
{
    gpio_set_die(pin, 1);
    gpio_set_pull_up(pin, 0);
    gpio_set_pull_down(pin, 0);
    gpio_direction_output(pin, val);
}

void aikbd_rail_hold_off(void)
{
    /* 开机和唤醒时先把栅极拉高，屏和灯保持断电。 */
    pin_out(AI_LED_PIN, 0);
    pin_out(AI_RAIL_PIN, 1);
}

void aikbd_rail_on(void)
{
    if (s_on) {
        return;
    }
    /* 先保证信号脚为低，PB5 保持高电平。电源稳定后再拉低合上。 */
    pin_out(LCD_SCK, 0);
    pin_out(LCD_MOSI, 0);
    pin_out(LCD_CS, 0);
    pin_out(LCD_DC, 0);
    pin_out(LCD_RST, 0);
    pin_out(AI_LED_PIN, 0);
    pin_out(AI_RAIL_PIN, 1);
    delay_2ms(50);
    pin_out(AI_RAIL_PIN, 0);
    s_on = 1;
    delay_2ms(25);
}

void aikbd_rail_off(void)
{
    pin_out(LCD_SCK, 0);
    pin_out(LCD_MOSI, 0);
    pin_out(LCD_CS, 0);
    pin_out(LCD_DC, 0);
    pin_out(LCD_RST, 0);
    pin_out(AI_LED_PIN, 0);
    pin_out(AI_RAIL_PIN, 1);
    s_on = 0;
}

u8 aikbd_rail_is_on(void)
{
    return s_on;
}
