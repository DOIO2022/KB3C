#include "key_driver.h"
#include "gpio.h"
#include "system/event.h"
#include "app_config.h"
#include "audio_config.h"
#include "rdec_key.h"

#if TCFG_RDEC_KEY_ENABLE

static const struct rdec_platform_data *__this = NULL;

u8 rdec_get_key_value(void);

struct key_driver_para rdec_key_scan_para = {
    .scan_time 	  	  = 10,				//按键扫描频率, 单位: ms
    .last_key 		  = NO_KEY,  		//上一次get_value按键值, 初始化为NO_KEY;
    .filter_time  	  = 0,				//按键消抖延时;
    .long_time 		  = 75,  			//按键判定长按数量
    .hold_time 		  = (75 + 15),  	//按键判定HOLD数量
    .click_delay_time = 0,				//按键被抬起后等待连击延时数量
    .key_type		  = KEY_DRIVER_TYPE_RDEC,
    .get_value 		  = rdec_get_key_value,
};
extern s8 get_rdec_rdat(int i);

extern u32 timer_get_ms(void);

/*
 * 换向消抖：反向 80ms 内丢掉。
 * 同向至少隔 40ms：轻晃产生的连脉冲不再刷新窗口，否则会一直挡住反向。
 * 被丢掉的脉冲不改时间戳。
 */
#define RDEC_DIR_GUARD_MS 80
#define RDEC_SAME_GAP_MS  40
static s8 s_rdec_dir;
static u32 s_rdec_ms;

u8 rdec_get_key_value(void)
{
    int i;
    s8 rdec_data;
    s8 dir;
    u8 key_value = 0;
    u32 now;
    u32 dt;

    if (!__this->enable) {
        return NO_KEY;
    }
    for (i = 0; i < __this->num; i++) {
        rdec_data = get_rdec_rdat(__this->rdec[i].index);
        if (rdec_data < 0) {
            key_value = __this->rdec[i].key_value0;
            dir = -1;
        } else if (rdec_data > 0) {
            key_value = __this->rdec[i].key_value1;
            dir = 1;
        } else {
            continue;
        }
        now = timer_get_ms();
        dt = now - s_rdec_ms;
        if (s_rdec_dir) {
            if (dir != s_rdec_dir && dt < RDEC_DIR_GUARD_MS) {
                return NO_KEY;
            }
            if (dir == s_rdec_dir && dt < RDEC_SAME_GAP_MS) {
                return NO_KEY;
            }
        }
        s_rdec_dir = dir;
        s_rdec_ms = now;
        return key_value;
    }
    return NO_KEY;
}
int rdec_key_init(const struct rdec_platform_data *rdec_key_data)
{
    __this = rdec_key_data;
    if (!__this) {
        return -EINVAL;
    }
    if (!__this->enable) {
        return KEY_NOT_SUPPORT;
    }
    printf("rdec_key_init >>>> ");
    return rdec_init(rdec_key_data);
}

#endif  /* #if TCFG_RDEC_KEY_ENABLE */

