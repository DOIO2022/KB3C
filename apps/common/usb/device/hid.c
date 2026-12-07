#include "os/os_api.h"
#include "usb/device/usb_stack.h"
#include "usb/device/hid.h"
#include "usb_config.h"
#include "aikbd.h"

#include "app_config.h"

#ifdef TCFG_USB_SLAVE_USER_HID
#undef TCFG_USB_SLAVE_HID_ENABLE
#define TCFG_USB_SLAVE_HID_ENABLE           0
#endif

#if TCFG_USB_SLAVE_HID_ENABLE

#define LOG_TAG_CONST       USB
#define LOG_TAG             "[USB]"
#define LOG_ERROR_ENABLE
#define LOG_DEBUG_ENABLE
#define LOG_INFO_ENABLE
/* #define LOG_DUMP_ENABLE */
#define LOG_CLI_ENABLE
#include "debug.h"
static const u8 sHIDDescriptor[] = {
//HID
    //InterfaceDeszcriptor:
    USB_DT_INTERFACE_SIZE,     // Length
    USB_DT_INTERFACE,          // DescriptorType
    /* 0x04,                      // bInterface number */
    0x00,                       // bInterface number
    0x00,                      // AlternateSetting
    0x01,                      // NumEndpoint
    /* 0x02,                        // NumEndpoint */
    USB_CLASS_HID,             // Class = Human Interface Device
    0x00,                      // Subclass, 0 No subclass, 1 Boot Interface subclass
    0x00,                      // Procotol, 0 None, 1 Keyboard, 2 Mouse
    0x00,                      // Interface Name

    //HIDDescriptor:
    0x09,                      // bLength
    USB_HID_DT_HID,            // bDescriptorType, HID Descriptor
    0x00, 0x01,                // bcdHID, HID Class Specification release NO.
    0x00,                      // bCuntryCode, Country localization (=none)
    0x01,                       // bNumDescriptors, Number of descriptors to follow
    0x22,                       // bDescriptorType, Report Desc. 0x22, Physical Desc. 0x23
    0,//LOW(ReportLength)
    0, //HIGH(ReportLength)

    //EndpointDescriptor:
    USB_DT_ENDPOINT_SIZE,       // bLength
    USB_DT_ENDPOINT,            // bDescriptorType, Type
    USB_DIR_IN | HID_EP_IN,     // bEndpointAddress
    USB_ENDPOINT_XFER_INT,      // Interrupt
    LOBYTE(MAXP_SIZE_HIDIN), HIBYTE(MAXP_SIZE_HIDIN),// Maximum packet size
    1,     // Poll every 10msec seconds

//@Endpoint Descriptor:
    /* USB_DT_ENDPOINT_SIZE,       // bLength
    USB_DT_ENDPOINT,            // bDescriptorType, Type
    USB_DIR_OUT | HID_EP_OUT,   // bEndpointAddress
    USB_ENDPOINT_XFER_INT,      // Interrupt
    LOBYTE(MAXP_SIZE_HIDOUT), HIBYTE(MAXP_SIZE_HIDOUT),// Maximum packet size
    0x01,                       // bInterval, for high speed 2^(n-1) * 125us, for full/low speed n * 1ms */
};

extern const u8 aikbd_hid_report_desc[];
extern const u16 aikbd_hid_report_desc_size;

static u32 get_hid_report_desc_len(u32 index)
{
    (void)index;
    return aikbd_hid_report_desc_size;
}
static void *get_hid_report_desc(u32 index)
{
    (void)index;
    return (void *)aikbd_hid_report_desc;
}


static u8 *hid_ep_in_dma;
static u8 hid_ep_ready;
/* static u8 *hid_ep_out_dma; */

static u32 hid_tx_data(struct usb_device_t *usb_device, const u8 *buffer, u32 len)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    return usb_g_intr_write(usb_id, HID_EP_IN, buffer, len);
}
static void hid_rx_data(struct usb_device_t *usb_device, u32 ep)
{
    /* const usb_dev usb_id = usb_device2id(usb_device); */
    /* u32 rx_len = usb_g_intr_read(usb_id, ep, NULL, 64, 0); */
    /* hid_tx_data(usb_device, hid_ep_out_dma, rx_len); */
}

static void hid_endpoint_init(struct usb_device_t *usb_device, u32 itf)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    usb_g_ep_config(usb_id, HID_EP_IN | USB_DIR_IN, USB_ENDPOINT_XFER_INT, 0, hid_ep_in_dma, MAXP_SIZE_HIDIN);
    usb_enable_ep(usb_id, HID_EP_IN);
    hid_ep_ready = 1;

    /* usb_g_set_intr_hander(usb_id, HID_EP_OUT, hid_rx_data); */
    /* usb_g_ep_config(usb_id, HID_EP_OUT, USB_ENDPOINT_XFER_INT, 1, ep_buffer, MAXP_SIZE_HIDOUT); */
}
u32 hid_register(const usb_dev usb_id)
{
    hid_ep_in_dma = usb_alloc_ep_dmabuffer(usb_id, HID_EP_IN | USB_DIR_IN, MAXP_SIZE_HIDIN);

    /* hid_ep_out_dma = usb_alloc_ep_dmabuffer(usb_id, HID_EP_OUT,MAXP_SIZE_HIDOUT); */
    return 0;
}

void hid_release(const usb_dev usb_id)
{
    (void)usb_id;
    hid_ep_ready = 0;
}

static void hid_reset(struct usb_device_t *usb_device, u32 itf)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    log_debug("%s", __func__);
    hid_ep_ready = 0;
#if USB_ROOT2
    usb_disable_ep(usb_id, HID_EP_IN);
#else
    hid_endpoint_init(usb_device, itf);
#endif
}
static u32 hid_recv_output_report(struct usb_device_t *usb_device, struct usb_ctrlrequest *setup)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    u32 ret = 0;
    u8 read_ep[8];
    u8 mute;
    u16 volume = 0;
    usb_read_ep0(usb_id, read_ep, MIN(sizeof(read_ep), setup->wLength));
    ret = USB_EP0_STAGE_SETUP;
    put_buf(read_ep, 8);


    return ret;
}

static u32 hid_itf_hander(struct usb_device_t *usb_device, struct usb_ctrlrequest *req)
{
    if (req == -1) {
        return 0;
    }
    const usb_dev usb_id = usb_device2id(usb_device);
    u32 tx_len;
    u8 *tx_payload = usb_get_setup_buffer(usb_device);
    u32 bRequestType = req->bRequestType & USB_TYPE_MASK;
    switch (bRequestType) {
    case USB_TYPE_STANDARD:
        switch (req->bRequest) {
        case USB_REQ_GET_DESCRIPTOR:
            switch (HIBYTE(req->wValue)) {
            case USB_HID_DT_HID:
                tx_payload = (u8 *)sHIDDescriptor + USB_DT_INTERFACE_SIZE;
                tx_len = 9;
                tx_payload = usb_set_data_payload(usb_device, req, tx_payload, tx_len);
                tx_payload[7] = LOBYTE(get_hid_report_desc_len(req->wIndex));
                tx_payload[8] = HIBYTE(get_hid_report_desc_len(req->wIndex));
                break;
            case USB_HID_DT_REPORT:
                hid_endpoint_init(usb_device, req->wIndex);
                tx_len = get_hid_report_desc_len(req->wIndex);
                tx_payload = get_hid_report_desc(req->wIndex);
                usb_set_data_payload(usb_device, req, tx_payload, tx_len);
                break;
            }// USB_REQ_GET_DESCRIPTOR
            break;
        case USB_REQ_SET_DESCRIPTOR:
            usb_set_setup_phase(usb_device, USB_EP0_STAGE_SETUP);
            break;
        case USB_REQ_SET_INTERFACE:
            if (usb_device->bDeviceStates == USB_DEFAULT) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_ADDRESS) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_CONFIGURED) {
                //只有一个interface 没有Alternate
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            }
            break;
        case USB_REQ_GET_INTERFACE:
            if (req->wLength) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_DEFAULT) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_ADDRESS) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_CONFIGURED) {
                tx_len = 1;
                tx_payload[0] = 0x00;
                usb_set_data_payload(usb_device, req, tx_payload, tx_len);
            }
            break;
        case USB_REQ_GET_STATUS:
            if (usb_device->bDeviceStates == USB_DEFAULT) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else if (usb_device->bDeviceStates == USB_ADDRESS) {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            } else {
                usb_set_setup_phase(usb_device, USB_EP0_SET_STALL);
            }
            break;
        }//bRequest @ USB_TYPE_STANDARD
        break;

    case USB_TYPE_CLASS: {
        switch (req->bRequest) {
        case USB_REQ_SET_IDLE:
            usb_set_setup_phase(usb_device, USB_EP0_STAGE_SETUP);
            break;
        case USB_REQ_GET_IDLE:
            tx_len = 1;
            tx_payload[0] = 0;
            usb_set_data_payload(usb_device, req, tx_payload, tx_len);
            break;
        case USB_REQ_SET_REPORT:
            usb_set_setup_recv(usb_device, hid_recv_output_report);
            break;
        }//bRequest @ USB_TYPE_CLASS
    }
    break;
    }
    return 0;
}

/* 第二个接口没有端点，只收主机的余量短包。键盘接口保持原样。 */
#define AI_VENDOR_REPORT_LEN 63
static const u8 sVendorIface[] = {
    USB_DT_INTERFACE_SIZE,
    USB_DT_INTERFACE,
    0x00,
    0x00,
    0x00,
    USB_CLASS_HID,
    0x00,
    0x00,
    0x00,

    0x09,
    USB_HID_DT_HID,
    0x00, 0x01,
    0x00,
    0x01,
    0x22,
    0,
    0,
};

static const u8 sVendorReport[] = {
    0x06, 0x00, 0xFF,
    0x09, 0x01,
    0xA1, 0x01,
    0x85, 0x01,
    0x09, 0x02,
    0x15, 0x00,
    0x26, 0xFF, 0x00,
    0x75, 0x08,
    0x95, AI_VENDOR_REPORT_LEN,
    0xB1, 0x02,
    0xC0,
};

static void ai_vendor_reset(struct usb_device_t *usb_device, u32 itf)
{
    (void)usb_device;
    (void)itf;
}

static u32 ai_vendor_recv(struct usb_device_t *usb_device, struct usb_ctrlrequest *setup)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    u8 buf[64];
    u16 n = setup->wLength;
    const u8 *p;
    u16 len;

    if (n > sizeof(buf)) {
        n = sizeof(buf);
    }
    usb_read_ep0(usb_id, buf, n);
    p = buf;
    len = n;
    if (n >= 2 && buf[0] == 0x01) {
        p = buf + 1;
        len = (u16)(n - 1);
    }
    if (p && len >= 1 && p[0] == 0xB5) {
        aikbd_on_usage(p, len);
    } else if (p && len >= 1 && p[0] == 0xBC) {
        aikbd_on_keys(p, len);
    } else if (p && len >= 1 && p[0] == 0xC1) {
        aikbd_on_macro(p, len);
    } else if (p && len >= 1 && p[0] == 0xBD) {
        aikbd_on_light(p, len);
    } else if (p && len >= 1 && p[0] == 0xB9) {
        aikbd_on_image(p, len);
    } else if (p && len >= 1 && p[0] == 0xBE) {
        aikbd_on_power(p, len);
    } else if (p && len >= 1 && p[0] == 0xBF) {
        aikbd_on_factory(p, len);
    }
    return USB_EP0_STAGE_SETUP;
}

static u32 ai_vendor_setup(struct usb_device_t *usb_device, struct usb_ctrlrequest *req)
{
    const usb_dev usb_id = usb_device2id(usb_device);
    u32 tx_len;
    u8 *tx_payload = usb_get_setup_buffer(usb_device);
    u32 bRequestType = req->bRequestType & USB_TYPE_MASK;

    (void)usb_id;
    if (req == (void *)-1) {
        return 0;
    }
    switch (bRequestType) {
    case USB_TYPE_STANDARD:
        switch (req->bRequest) {
        case USB_REQ_GET_DESCRIPTOR:
            switch (HIBYTE(req->wValue)) {
            case USB_HID_DT_HID:
                tx_payload = (u8 *)sVendorIface + USB_DT_INTERFACE_SIZE;
                tx_len = 9;
                tx_payload = usb_set_data_payload(usb_device, req, tx_payload, tx_len);
                tx_payload[7] = LOBYTE(sizeof(sVendorReport));
                tx_payload[8] = HIBYTE(sizeof(sVendorReport));
                break;
            case USB_HID_DT_REPORT:
                usb_set_data_payload(usb_device, req, (u8 *)sVendorReport, sizeof(sVendorReport));
                break;
            }
            break;
        case USB_REQ_SET_INTERFACE:
            usb_set_setup_phase(usb_device, USB_EP0_STAGE_SETUP);
            break;
        case USB_REQ_GET_INTERFACE:
            tx_payload[0] = 0x00;
            usb_set_data_payload(usb_device, req, tx_payload, 1);
            break;
        default:
            break;
        }
        break;
    case USB_TYPE_CLASS:
        switch (req->bRequest) {
        case USB_REQ_SET_IDLE:
            usb_set_setup_phase(usb_device, USB_EP0_STAGE_SETUP);
            break;
        case USB_REQ_GET_IDLE:
            tx_payload[0] = 0;
            usb_set_data_payload(usb_device, req, tx_payload, 1);
            break;
        case USB_REQ_GET_REPORT: {
            static u8 tx[1 + AI_VENDOR_REPORT_LEN];

            memset(tx, 0, sizeof(tx));
            tx[0] = 0x01;
            aikbd_keys_export(tx + 1, AI_VENDOR_REPORT_LEN);
            tx_len = req->wLength;
            if (tx_len > sizeof(tx)) {
                tx_len = sizeof(tx);
            }
            usb_set_data_payload(usb_device, req, tx, tx_len);
            break;
        }
        case USB_REQ_SET_REPORT:
            usb_set_setup_recv(usb_device, ai_vendor_recv);
            break;
        default:
            usb_set_setup_phase(usb_device, USB_EP0_STAGE_SETUP);
            break;
        }
        break;
    default:
        break;
    }
    return 0;
}

u32 hid_desc_config(const usb_dev usb_id, u8 *ptr, u32 *cur_itf_num)
{
    log_debug("hid interface num:%d\n", *cur_itf_num);
    u8 *_ptr = ptr;
    memcpy(ptr, sHIDDescriptor, sizeof(sHIDDescriptor));
    ptr[2] = *cur_itf_num;
    if (usb_set_interface_hander(usb_id, *cur_itf_num, hid_itf_hander) != *cur_itf_num) {
        ASSERT(0, "hid set interface_hander fail");
    }
    if (usb_set_reset_hander(usb_id, *cur_itf_num, hid_reset) != *cur_itf_num) {
        ASSERT(0, "hid set interface_reset_hander fail");
    }

    ptr[USB_DT_INTERFACE_SIZE + 7] = LOBYTE(get_hid_report_desc_len(0));
    ptr[USB_DT_INTERFACE_SIZE + 8] = HIBYTE(get_hid_report_desc_len(0));
    *cur_itf_num = *cur_itf_num + 1;

    ptr = _ptr + sizeof(sHIDDescriptor);
    memcpy(ptr, sVendorIface, sizeof(sVendorIface));
    ptr[2] = *cur_itf_num;
    if (usb_set_interface_hander(usb_id, *cur_itf_num, ai_vendor_setup) != *cur_itf_num) {
        ASSERT(0, "vendor hid set interface_hander fail");
    }
    if (usb_set_reset_hander(usb_id, *cur_itf_num, ai_vendor_reset) != *cur_itf_num) {
        ASSERT(0, "vendor hid set reset_hander fail");
    }
    ptr[USB_DT_INTERFACE_SIZE + 7] = LOBYTE(sizeof(sVendorReport));
    ptr[USB_DT_INTERFACE_SIZE + 8] = HIBYTE(sizeof(sVendorReport));
    *cur_itf_num = *cur_itf_num + 1;
    return sizeof(sHIDDescriptor) + sizeof(sVendorIface);
}

void hid_key_handler(struct usb_device_t *usb_device, u32 hid_key)
{
    const usb_dev usb_id = usb_device2id(usb_device);

    u16 key_buf = hid_key;
    hid_tx_data(usb_device, (const u8 *)&key_buf, 2);
    os_time_dly(2);
    key_buf = 0;
    hid_tx_data(usb_device, (const u8 *)&key_buf, 2);
}

int aikbd_usb_hid_ready(void)
{
    struct usb_device_t *usb_device;

    usb_device = usb_id2device(0);
    if (!usb_device || !hid_ep_ready || !hid_ep_in_dma) {
        return 0;
    }
    if (usb_device->bDeviceStates != USB_CONFIGURED) {
        return 0;
    }
    return 1;
}

int aikbd_usb_hid_write(const u8 *buf, u32 len)
{
    struct usb_device_t *usb_device;

    if (!buf || !len || !aikbd_usb_hid_ready()) {
        return 0;
    }
    /* 上一包主机还没取走就再写，库函数会空等，枚举期间表现为死机 */
    if (usb_read_txcsr(0, HID_EP_IN) & TXCSRP_TxPktRdy) {
        return 0;
    }
    usb_device = usb_id2device(0);
    hid_tx_data(usb_device, buf, len);
    return 1;
}


struct hid_button {
    u8 report_id;
    u8 button1: 1;
    u8 button2: 1;
    u8 button3: 1;
    u8 no_button: 5;
    u8 X_axis;
    u8 Y_axis;
};
struct hid_button hid_key;
void hid_test(struct usb_device_t *usb_device)
{
    static u32 tx_count = 0;

    hid_key_handler(usb_device, BIT(tx_count));
    tx_count ++;
    if (BIT(tx_count) > USB_AUDIO_PAUSE) {
        tx_count = 0;
    }
}
#else
void hid_key_handler(struct usb_device_t *usb_device, u32 hid_key)
{

}
int aikbd_usb_hid_ready(void)
{
    return 0;
}

int aikbd_usb_hid_write(const u8 *buf, u32 len)
{
    (void)buf;
    (void)len;
    return 0;
}
#endif
