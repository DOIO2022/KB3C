(function () {
  var UI_LAYERS = ["Claude", "Codex", "Cursor", "Custom1", "Custom2", "Custom3", "Custom4"];
  var HOST_ORDER = ["Claude", "Cursor", "Codex", "Custom1", "Custom2", "Custom3", "Custom4"];
  var AUTO = { Claude: true, Codex: true, Cursor: true };
  var KEY_SLOTS = ["K1", "K2", "K3", "down", "up"];
  var MACRO_SLOTS = ["K1", "K2", "K3"];
  var HID_REPORT_LEN = 63;
  var MACRO_N = Math.floor((HID_REPORT_LEN - 6) / 3);
  var HID_TIMEOUT_MS = 800;
  var BLE_SERVICE = 0xae30;
  var BLE_WRITE = 0xae01;
  var BLE_PREFIX = "KB3C";
  var TABS = ["single", "combo", "macro", "other"];
  var LIGHT_FX = ["solid", "breathe", "marquee", "rainbow"];
  var LIGHT_EVENTS = ["idle", "busy", "done"];
  var TASK_LAYERS = ["Claude", "Codex", "Cursor"];
  var EVENT_DEFAULTS = {
    idle: { effect: "solid", r: 0, g: 255, b: 0, brightness: 4, speed: 25 },
    busy: { effect: "solid", r: 255, g: 200, b: 0, brightness: 4, speed: 25 },
    done: { effect: "solid", r: 0, g: 0, b: 255, brightness: 4, speed: 25 }
  };
  var SELECT_SLOT = { "select-up": "up", "select-down": "down", "select-1": "K1", "select-2": "K2", "select-3": "K3" };
  var CODE_NAME = {
    0x1E: "1", 0x1F: "2", 0x20: "3", 0x21: "4", 0x22: "5", 0x23: "6", 0x24: "7", 0x25: "8", 0x26: "9", 0x27: "0",
    0x04: "A", 0x05: "B", 0x06: "C", 0x07: "D", 0x08: "E", 0x09: "F", 0x0A: "G", 0x0B: "H", 0x0C: "I", 0x0D: "J",
    0x0E: "K", 0x0F: "L", 0x10: "M", 0x11: "N", 0x12: "O", 0x13: "P", 0x14: "Q", 0x15: "R", 0x16: "S", 0x17: "T",
    0x18: "U", 0x19: "V", 0x1A: "W", 0x1B: "X", 0x1C: "Y", 0x1D: "Z",
    0x28: "Enter", 0x29: "Esc", 0x2A: "Bksp", 0x2B: "Tab", 0x2C: "Space",
    0x2D: "-", 0x2E: "=", 0x2F: "[", 0x30: "]", 0x31: "\\", 0x33: ";", 0x34: "'", 0x35: "`",
    0x36: ",", 0x37: ".", 0x38: "/", 0x39: "Caps",
    0x3A: "F1", 0x3B: "F2", 0x3C: "F3", 0x3D: "F4", 0x3E: "F5", 0x3F: "F6",
    0x40: "F7", 0x41: "F8", 0x42: "F9", 0x43: "F10", 0x44: "F11", 0x45: "F12",
    0x49: "Ins", 0x4A: "Home", 0x4B: "PgUp", 0x4C: "Del", 0x4D: "End", 0x4E: "PgDn"
  };
  var CODE_I18N = {
    zh: { 0x4F: "右", 0x50: "左", 0x51: "下", 0x52: "上", 0xF0: "静音", 0xF1: "音量-", 0xF2: "音量+", 0xF3: "播放", 0xF4: "上一曲", 0xF5: "下一曲", 0xF6: "停止", 0xF7: "语音", 0xF8: "滚轮上", 0xF9: "滚轮下" },
    en: { 0x4F: "Right", 0x50: "Left", 0x51: "Down", 0x52: "Up", 0xF0: "Mute", 0xF1: "Vol-", 0xF2: "Vol+", 0xF3: "Play", 0xF4: "Prev", 0xF5: "Next", 0xF6: "Stop", 0xF7: "Voice", 0xF8: "Wheel up", 0xF9: "Wheel down" }
  };
  var TEXT = {
    zh: {
      usage: "刷新用量", used: "已刷新", link: "连接键盘", linked: "已连接", boot: "开机启动", lang: "语言", home: "主页",
      yes: "是", no: "否", ok: "确定",
      tabSingle: "单键", tabCombo: "组合键", tabMacro: "宏编程", tabLight: "灯光", tabScreen: "其他",
      powerTitle: "节能设置", screenTitle: "屏幕设置",
      powerSleep: "分钟后休眠，", powerOff: "分钟后关机，0为不休眠不关机",
      sleepAria: "休眠分钟", offAria: "关机分钟",
      upload: "选择图片", sendImage: "上传",
      hintScreen: "自定义层可上传128*95分辨率的PNG图片作为屏幕图",
      uploadOnly: "只能在自定义层上传屏幕图片",
      screenPlain: "这一层屏幕只显示蓝牙图标、层名称和电量。",
      modeRegular: "常规灯效", modeEvent: "事件灯效", modeOff: "关闭",
      evIdle: "无任务", evBusy: "任务中", evDone: "任务结束",
      fxSolid: "单色常亮", fxBreathe: "单色呼吸", fxMarquee: "单色跑马", fxRainbow: "幻彩",
      bright: "亮度", time: "时间", gap: "间隔", add: "增加", del: "删除", clear: "清空", media: "媒体", mouse: "鼠标",
      unset: "未设置", empty: "空", none: "无",
      hintSingle: "点左侧 K1、K2、K3 或拨轮，再点下面的单键。",
      hintCombo: "点左侧按键或拨轮，再点修饰键，然后点普通键或滚轮。",
      hintMacro: "点左侧 K1、K2、K3，再在宏框里增删按键。",
      hintMacroDial: "拨轮不能设宏。",
      hintPick: "先点左边的 K1、K2、K3 或拨轮。",
      hintNoMod: "单键不用修饰键，请切到组合键。",
      macroFull: "一步宏最多 19 个键。",
      lightFollow: "跟随本机 {name} 的任务。无任务、任务中、任务结束可以分开设置。默认是常亮绿、黄、蓝。",
      lightCustom: "事件灯效跟随 Claude、Codex、Cursor。这一层显示你正在看的这一组。",
      finding: "正在查找 KB3C。", linkedMsg: "键盘已连接。", unplugged: "键盘已拔出。",
      noLink: "没有连上键盘。请连上键盘。",
      usageNeedApp: "用量要在 KB3C 客户端里刷新。", reading: "正在读取用量。", usageWritten: "余量已写到键盘。",
      keysWritten: "键值已写到键盘。", keysFail: "键值没有写到键盘。确认已经插上 USB。",
      keysRead: "已从键盘读入键值。", keysReadFail: "没有从键盘读到键值。",
      lightFail: "灯效没有写到键盘。确认已经插上 USB。",
      factoryNeed: "请先连接键盘，再恢复出厂设置。", factoryFail: "没写上，请确认已刷最新固件后再试。",
      factoryDone: "已恢复出厂设置，键盘回到第一层。",
      factoryAsk: "恢复出厂设置会清空键位、灯光、屏幕图和休眠时间，并回到第一层。",
      pngOnly: "只接受 PNG。", pngSize: "图片必须是 128×95 像素。",
      imageSaved: "屏幕图已保存在本机。", imageSent: "屏幕图已发到键盘。", imageFail: "屏幕图没有写到键盘。",
      imageLocal: "图片在本机。插上 USB 并连接键盘后再发。",
      powerLocal: "已保存在本机，连接键盘后按这个时间休眠和关机。",
      powerWritten: "休眠和关机时间已写入键盘。",
      powerFail: "时间没写上，请确认已刷最新固件后再试。",
      screenAuto: "这一层不能换屏幕图，请先转到自定义层。",
      stepN: "第{n}键 {name}", slotDial: "正在设置拨轮。",
      slotUp: "正在设置拨轮下转", slotDown: "正在设置拨轮上转",
      slotK1: "正在设置Key1", slotK2: "正在设置Key2", slotK3: "正在设置Key3",
      tabOtherLight: "灯光", tabOtherScreen: "屏幕",
      homeHint: "点击左侧图标切换层，点击按键旁边的选框进行设置。",
      verCheck: "检查版本", verCurrent: "现有版本：", verNext: "可升级版本：", verNone: "无",
      verUpgrade: "升级", verCancel: "取消", verChecking: "正在检查",
      verNeedApp: "检查版本要在桌面客户端里进行。", verDownloading: "正在下载升级包，完成后会重新打开。",
      verFail: "没有升级。"
    },
    en: {
      usage: "Refresh", used: "Refreshed", link: "Connect", linked: "Connected", boot: "Startup", lang: "Language", home: "Home",
      yes: "Yes", no: "No", ok: "OK",
      tabSingle: "Key", tabCombo: "Combo", tabMacro: "Macro", tabLight: "Light", tabScreen: "Other",
      powerTitle: "Power saving", screenTitle: "Screen",
      powerSleep: "min to sleep,", powerOff: "min to shut down. 0 means neither.",
      sleepAria: "Sleep minutes", offAria: "Shutdown minutes",
      upload: "Choose image", sendImage: "Upload",
      hintScreen: "Custom layers can upload a 128×95 PNG as the screen image.",
      uploadOnly: "Screen images can only be uploaded on a custom layer.",
      screenPlain: "This layer's screen only shows the Bluetooth icon, the layer name, and the battery.",
      modeRegular: "Regular", modeEvent: "Event", modeOff: "Off",
      evIdle: "Idle", evBusy: "Busy", evDone: "Done",
      fxSolid: "Solid", fxBreathe: "Breathe", fxMarquee: "Marquee", fxRainbow: "Rainbow",
      bright: "Bright", time: "Time", gap: "Gap", add: "Add", del: "Delete", clear: "Clear", media: "Media", mouse: "Mouse",
      unset: "Unset", empty: "Empty", none: "None",
      hintSingle: "Choose K1, K2, K3 or the dial, then a key.",
      hintCombo: "Choose a key or the dial, then modifiers, then a key.",
      hintMacro: "Choose K1, K2 or K3, then add or remove macro steps.",
      hintMacroDial: "The dial cannot hold a macro.",
      hintPick: "Choose K1, K2, K3 or the dial first.",
      hintNoMod: "Single keys do not use modifiers.",
      macroFull: "A macro holds at most 19 keys.",
      lightFollow: "Follows {name} on this computer. Idle, busy and done can differ. Defaults are solid green, yellow and blue.",
      lightCustom: "Event lights follow Claude, Codex and Cursor. This layer shows the group you are viewing.",
      finding: "Looking for KB3C.", linkedMsg: "Keyboard connected.", unplugged: "Keyboard unplugged.",
      noLink: "Not connected.Please connect a keyboard.",
      usageNeedApp: "Refresh usage from the KB3C app.", reading: "Reading usage.", usageWritten: "Usage written to the keyboard.",
      keysWritten: "Keys written to the keyboard.", keysFail: "Keys were not written. Check the USB connection.",
      keysRead: "Keys read from the keyboard.", keysReadFail: "Could not read keys from the keyboard.",
      lightFail: "Lights were not written. Check the USB connection.",
      factoryNeed: "Connect the keyboard before restoring factory settings.",
      factoryFail: "Nothing was written. Flash the latest firmware and try again.",
      factoryDone: "Factory settings restored. The keyboard is on the first layer.",
      factoryAsk: "Factory reset clears keys, lights, the screen image and sleep time, and returns to the first layer.",
      pngOnly: "PNG only.", pngSize: "The image must be 128×95.",
      imageSaved: "Screen image saved on this computer.", imageSent: "Screen image sent to the keyboard.",
      imageFail: "The screen image was not written.",       imageLocal: "Saved locally. Connect USB to send it.",
      powerLocal: "Saved on this computer. The keyboard will use these times after it connects.",
      powerWritten: "Sleep and shutdown times written to the keyboard.",
      powerFail: "The times were not written. Flash the latest firmware and try again.",
      screenAuto: "This layer cannot take a screen image. Switch to a custom layer.",
      stepN: "Step {n} {name}", slotDial: "Editing the dial.",
      slotUp: "Setting dial up", slotDown: "Setting dial down",
      slotK1: "Setting Key1", slotK2: "Setting Key2", slotK3: "Setting Key3",
      tabOtherLight: "Light", tabOtherScreen: "Screen",
      homeHint: "Click a layer on the left. Click a key callout to set it.",
      verCheck: "Check version", verCurrent: "Current version: ", verNext: "Available version: ", verNone: "None",
      verUpgrade: "Upgrade", verCancel: "Cancel", verChecking: "Checking",
      verNeedApp: "Check the version in the desktop client.", verDownloading: "Downloading the update. The client will reopen.",
      verFail: "The update did not finish."
    }
  };

  var lang = localStorage.getItem("aikbd-lang") === "en" ? "en" : "zh";
  var view = "Claude";
  var editTab = "single";
  var keySlot = "";
  var keyMod = 0;
  var macroPick = 0;
  var hidDev = null;
  var bleDev = null;
  var bleChar = null;
  var hidChain = Promise.resolve();
  var readings = {};
  var keymap = {};
  var lights = {};
  var screens = {};
  var taskPhase = { Claude: 0, Codex: 0, Cursor: 0 };
  var sentLightSig = {};
  var lightSentAt = {};
  var lightTimer = 0;
  var statusKey = "";
  var started = false;
  var autostart = localStorage.getItem("aikbd-autostart") === "1";

  function t(key, vars) {
    var s = (TEXT[lang] && TEXT[lang][key]) || key;
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] == null ? "" : vars[k]; });
  }
  function codeName(code) {
    var table = CODE_I18N[lang] || CODE_I18N.zh;
    if (table[code]) return table[code];
    return CODE_NAME[code] || "";
  }
  function setStatus(key) {
    statusKey = key || "";
    var el = document.getElementById("statusHint");
    if (el && key) el.textContent = t(key);
  }
  var SLOT_STATUS = { up: "slotUp", down: "slotDown", K1: "slotK1", K2: "slotK2", K3: "slotK3" };
  function showSlotStatus(slot) {
    if (SLOT_STATUS[slot]) setStatus(SLOT_STATUS[slot]);
  }
  function clearSlotStatus() {
    var on = false;
    Object.keys(SLOT_STATUS).forEach(function (slot) {
      if (statusKey === SLOT_STATUS[slot]) on = true;
    });
    if (!on) return;
    statusKey = "";
    var el = document.getElementById("statusHint");
    if (el) el.textContent = t("homeHint");
  }
  function slotBtn(kind) {
    return document.querySelector('.mini-slot[data-kind="' + kind + '"]');
  }
  function setSlot(kind, on) {
    var el = slotBtn(kind);
    if (!el) return;
    el.classList.toggle("is-on", !!on);
    el.setAttribute("aria-pressed", on ? "true" : "false");
  }
  function blankKeys() {
    return {
      K1: { mod: 0, code: 0 },
      K2: { mod: 0, code: 0x28 },
      K3: { mod: 0, code: 0x2A },
      down: { mod: 0, code: 0xF2 },
      up: { mod: 0, code: 0xF1 }
    };
  }
  /* 旧出厂是 K2=2、K3=3，且 K1 仍为空。没改过修饰和宏的层换成回车、退格。 */
  function plainFactory(k, code) {
    var steps = k && Array.isArray(k.steps) ? k.steps.filter(function (s) { return s && s.code; }) : [];
    return !!(k && !(k.mod & 255) && (k.code & 255) === code && steps.length < 2);
  }
  function liftOldFactory(row) {
    if (!row || !plainFactory(row.K1, 0) || !plainFactory(row.K2, 0x1F) || !plainFactory(row.K3, 0x20)) return false;
    row.K2 = { mod: 0, code: 0x28 };
    row.K3 = { mod: 0, code: 0x2A };
    return true;
  }
  /* 上一版出厂 K3 是 Esc。K3 仍是单独的 Esc、没有宏时，换成退格。 */
  function liftEscFactory(row) {
    if (!row || !plainFactory(row.K3, 0x29)) return false;
    row.K3 = { mod: 0, code: 0x2A };
    return true;
  }
  function loadKeymap() {
    var out = {};
    UI_LAYERS.forEach(function (name) { out[name] = blankKeys(); });
    try {
      var saved = JSON.parse(localStorage.getItem("aikbd-keys") || "{}");
      UI_LAYERS.forEach(function (name) {
        var row = saved[name];
        if (!row) return;
        KEY_SLOTS.forEach(function (slot) {
          if (!row[slot]) return;
          out[name][slot] = {
            mod: row[slot].mod & 255,
            code: row[slot].code & 255,
            steps: Array.isArray(row[slot].steps) ? row[slot].steps.map(function (step) {
              return { mod: step.mod & 255, code: step.code & 255, delay: step.delay || 100 };
            }) : undefined
          };
        });
      });
    } catch (err) {}
    if (!localStorage.getItem("aikbd-dial-dir")) {
      UI_LAYERS.forEach(function (name) {
        var row = out[name];
        if (!row.down.mod && row.down.code === 0xF1 && !row.up.mod && row.up.code === 0xF2 && !row.down.steps && !row.up.steps) {
          row.down.code = 0xF2;
          row.up.code = 0xF1;
        }
      });
      localStorage.setItem("aikbd-keys", JSON.stringify(out));
      localStorage.setItem("aikbd-dial-dir", "1");
    }
    var lifted = false;
    UI_LAYERS.forEach(function (name) {
      if (liftOldFactory(out[name]) || liftEscFactory(out[name])) lifted = true;
    });
    if (lifted) localStorage.setItem("aikbd-keys", JSON.stringify(out));
    return out;
  }
  function saveKeymap() {
    localStorage.setItem("aikbd-keys", JSON.stringify(keymap));
  }
  function lightLeaf(src) {
    var out = { effect: "solid", r: 0, g: 255, b: 0, brightness: 4, speed: 25 };
    if (src && LIGHT_FX.indexOf(src.effect) >= 0) out.effect = src.effect;
    if (src) {
      if (typeof src.r === "number") out.r = Math.max(0, Math.min(255, Math.round(src.r)));
      if (typeof src.g === "number") out.g = Math.max(0, Math.min(255, Math.round(src.g)));
      if (typeof src.b === "number") out.b = Math.max(0, Math.min(255, Math.round(src.b)));
      if (typeof src.brightness === "number") out.brightness = Math.max(0, Math.min(100, Math.round(src.brightness)));
      if (typeof src.speed === "number") out.speed = Math.max(0, Math.min(50, Math.round(src.speed)));
    }
    return out;
  }
  function blankLight(src) {
    var base = lightLeaf(src && src.regular ? src.regular : src);
    var events = {};
    LIGHT_EVENTS.forEach(function (ev) {
      events[ev] = lightLeaf((src && src.events && src.events[ev]) || EVENT_DEFAULTS[ev]);
    });
    var mode = "regular";
    if (src && (src.mode === "event" || src.mode === "off")) mode = src.mode;
    var event = src && LIGHT_EVENTS.indexOf(src.event) >= 0 ? src.event : "idle";
    return { mode: mode, event: event, regular: base, events: events };
  }
  function loadLights() {
    var out = {};
    try {
      var saved = JSON.parse(localStorage.getItem("aikbd-light") || "{}");
      UI_LAYERS.forEach(function (name) { out[name] = blankLight(saved[name]); });
    } catch (err) {
      UI_LAYERS.forEach(function (name) { out[name] = blankLight(); });
    }
    return out;
  }
  function saveLights() {
    localStorage.setItem("aikbd-light", JSON.stringify(lights));
  }
  function loadReadings() {
    try {
      var data = JSON.parse(localStorage.getItem("aikbd-usage") || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (err) {
      return {};
    }
  }
  function loadScreens() {
    try {
      var data = JSON.parse(localStorage.getItem("aikbd-screen") || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (err) {
      return {};
    }
  }
  function loadPower() {
    try {
      var data = JSON.parse(localStorage.getItem("aikbd-power") || "{}");
      var n = function (v) {
        var x = Math.round(Number(v));
        if (!Number.isFinite(x) || x < 0) return 0;
        return Math.min(999, x);
      };
      return { sleep: n(data && data.sleep), off: n(data && data.off) };
    } catch (err) {
      return { sleep: 0, off: 0 };
    }
  }
  keymap = loadKeymap();
  lights = loadLights();
  screens = loadScreens();
  readings = loadReadings();

  function withTimeout(promise, ms, label) {
    var timer = 0;
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        timer = setTimeout(function () { reject(new Error(label || "timeout")); }, ms);
      })
    ]).finally(function () { clearTimeout(timer); });
  }
  function runHid(task) {
    var next = hidChain.then(task, task);
    hidChain = next.then(function () {}, function () {});
    return next;
  }
  function featureReportId(dev) {
    var cols = dev.collections || [];
    for (var i = 0; i < cols.length; i++) {
      if (cols[i].usagePage !== 0xff00) continue;
      var reports = cols[i].featureReports || [];
      if (reports.length) {
        var id = reports[0].reportId | 0;
        return id > 0 ? id : 1;
      }
    }
    return 1;
  }
  function isOurHid(dev) {
    var vid = dev && dev.vendorId;
    if (vid !== 0x4c4a && vid !== 0x4a4c) return false;
    return (dev.collections || []).some(function (c) { return c.usagePage === 0xff00; });
  }
  function linked() {
    return (hidDev && hidDev.opened) || !!bleChar;
  }
  function markLink(on) {
    setSlot("link", on);
    var off = slotBtn("link") && slotBtn("link").querySelector(".when-off");
    var onEl = slotBtn("link") && slotBtn("link").querySelector(".when-on");
    if (off) off.textContent = t("link");
    if (onEl) onEl.textContent = t("linked");
  }
  function xorRange(buf, n) {
    var sum = 0;
    for (var i = 0; i < n; i++) sum ^= buf[i];
    return sum & 255;
  }
  function packKeys(name) {
    var b = new Uint8Array(HID_REPORT_LEN);
    var keys = keymap[name];
    b[0] = 0xBC;
    b[1] = 1;
    b[2] = UI_LAYERS.indexOf(name);
    KEY_SLOTS.forEach(function (slot, i) {
      b[3 + i * 2] = keys[slot].mod & 255;
      b[4 + i * 2] = keys[slot].code & 255;
    });
    b[13] = xorRange(b, 13);
    return b;
  }
  function macroReal(steps) {
    return (steps || []).filter(function (step) { return step && step.code; }).slice(0, MACRO_N);
  }
  function packMacro(name, slot) {
    var b = new Uint8Array(HID_REPORT_LEN);
    var steps = macroReal(keymap[name][slot] && keymap[name][slot].steps);
    var n = steps.length >= 2 ? steps.length : 0;
    b[0] = 0xC1;
    b[1] = 1;
    b[2] = UI_LAYERS.indexOf(name);
    b[3] = MACRO_SLOTS.indexOf(slot);
    b[4] = n;
    steps.forEach(function (step, i) {
      if (!n || i >= n) return;
      var gap = Math.round((Number(step.delay) || 100) / 10);
      if (gap < 1) gap = 1;
      if (gap > 250) gap = 250;
      b[5 + i * 3] = step.mod & 15;
      b[6 + i * 3] = step.code & 255;
      b[7 + i * 3] = gap;
    });
    var end = 5 + n * 3;
    b[end] = xorRange(b, end);
    return b;
  }
  function packMacroRead(name, slot) {
    var b = new Uint8Array(HID_REPORT_LEN);
    b[0] = 0xC1;
    b[1] = 0;
    b[2] = UI_LAYERS.indexOf(name);
    b[3] = MACRO_SLOTS.indexOf(slot);
    b[4] = xorRange(b, 4);
    return b;
  }
  function parseMacro(buf) {
    if (!buf || buf[0] !== 0xC1 || buf[1] !== 1) return null;
    var n = buf[4] || 0;
    if (n > MACRO_N) return null;
    var end = 5 + n * 3;
    if (xorRange(buf, end) !== buf[end]) return null;
    var steps = [];
    for (var i = 0; i < n; i++) {
      var gap = buf[7 + i * 3] || 10;
      steps.push({
        mod: buf[5 + i * 3] & 15,
        code: buf[6 + i * 3] & 255,
        delay: Math.max(10, Math.min(2500, gap * 10))
      });
    }
    return steps;
  }
  function phaseEvent(name) {
    var phase = taskPhase[name] | 0;
    if (phase === 1) return "busy";
    if (phase === 2) return "done";
    return "idle";
  }
  function deviceLeaf(name, meta) {
    if (!meta || meta.mode === "off") return null;
    if (meta.mode !== "event") return meta.regular;
    var ev = TASK_LAYERS.indexOf(name) >= 0 ? phaseEvent(name) : (meta.event || "idle");
    return meta.events[ev] || meta.events.idle;
  }
  function packLight(name) {
    var b = new Uint8Array(HID_REPORT_LEN);
    var meta = lights[name] || blankLight();
    var off = meta.mode === "off";
    var lit = off ? null : deviceLeaf(name, meta);
    var fx = { solid: 1, breathe: 2, rainbow: 3, marquee: 4 };
    b[0] = 0xBD;
    b[1] = 1;
    b[2] = UI_LAYERS.indexOf(name);
    b[3] = off ? 0 : (fx[lit.effect] || 1);
    b[4] = off ? 0 : (lit.r & 255);
    b[5] = off ? 0 : (lit.g & 255);
    b[6] = off ? 0 : (lit.b & 255);
    b[7] = off ? 0 : lit.brightness;
    b[8] = off ? 0 : lit.speed;
    b[9] = xorRange(b, 9);
    return b;
  }
  function packPower(mins) {
    var pkt = new Uint8Array(HID_REPORT_LEN);
    pkt[0] = 0xBE;
    pkt[1] = 1;
    pkt[2] = mins.sleep & 255;
    pkt[3] = (mins.sleep >> 8) & 255;
    pkt[4] = mins.off & 255;
    pkt[5] = (mins.off >> 8) & 255;
    pkt[6] = xorRange(pkt, 6);
    return pkt;
  }
  function packFactory() {
    var pkt = new Uint8Array(HID_REPORT_LEN);
    pkt[0] = 0xBF;
    pkt[1] = 1;
    pkt[2] = pkt[0] ^ pkt[1];
    return pkt;
  }
  function packUsage() {
    var b = new Uint8Array(HID_REPORT_LEN);
    b[0] = 0xB5;
    b[1] = 1;
    b[2] = 0;
    var date0 = 3 + HOST_ORDER.length;
    HOST_ORDER.forEach(function (name, i) {
      var row = readings[name];
      var at = date0 + i * 3;
      if (!AUTO[name] || !row || typeof row.tokens !== "number") {
        b[3 + i] = 0xFF;
        return;
      }
      b[3 + i] = Math.max(0, Math.min(100, row.tokens | 0));
      var parts = String(row.reset || "").split("-");
      var y = Number(parts[0]);
      var mo = Number(parts[1]);
      var d = Number(parts[2]);
      if (!y || !mo || !d) return;
      b[at] = Math.max(0, Math.min(255, y - 2000));
      b[at + 1] = mo;
      b[at + 2] = d;
    });
    b[31] = xorRange(b, 31);
    return b;
  }
  async function sendPkt(pkt, timeout) {
    if (hidDev && hidDev.opened) {
      return runHid(async function () {
        await withTimeout(hidDev.sendFeatureReport(featureReportId(hidDev), pkt), timeout || HID_TIMEOUT_MS, "send-timeout");
        return true;
      });
    }
    if (bleChar) {
      var bytes = pkt.slice(0, 10);
      try {
        if (bleChar.writeValueWithoutResponse) await bleChar.writeValueWithoutResponse(bytes);
        else await bleChar.writeValue(bytes);
        return true;
      } catch (err) {
        try {
          await bleChar.writeValue(bytes);
          return true;
        } catch (err2) {
          bleChar = null;
          bleDev = null;
          if (!hidDev || !hidDev.opened) markLink(false);
          return false;
        }
      }
    }
    return false;
  }
  async function pushKeys(name) {
    if (!linked()) return false;
    var pkts = [packKeys(name)].concat(MACRO_SLOTS.map(function (slot) { return packMacro(name, slot); }));
    try {
      for (var i = 0; i < pkts.length; i++) {
        var ok = await sendPkt(pkts[i]);
        if (!ok) throw new Error("send");
      }
      setStatus(SLOT_STATUS[keySlot] || "keysWritten");
      return true;
    } catch (err) {
      setStatus("keysFail");
      return false;
    }
  }
  async function pushLight(name) {
    var ok = await sendPkt(packLight(name));
    if (!ok && linked()) setStatus("lightFail");
    else if (ok) {
      sentLightSig[name] = name + ":" + lights[name].mode;
      lightSentAt[name] = Date.now();
    }
    return ok;
  }
  function scheduleLightPush() {
    clearTimeout(lightTimer);
    lightTimer = setTimeout(function () { pushLight(view); }, 200);
  }
  async function pushPower(mins) {
    return sendPkt(packPower(mins));
  }
  async function commitPower() {
    var sleepEl = document.querySelector("[data-power='sleep']");
    var offEl = document.querySelector("[data-power='off']");
    if (!sleepEl || !offEl) return;
    function clamp(v) {
      var x = Math.round(Number(v));
      if (!Number.isFinite(x) || x < 0) return 0;
      return Math.min(999, x);
    }
    var mins = { sleep: clamp(sleepEl.value), off: clamp(offEl.value) };
    sleepEl.value = String(mins.sleep);
    offEl.value = String(mins.off);
    localStorage.setItem("aikbd-power", JSON.stringify(mins));
    var ok = await pushPower(mins);
    if (!linked()) setStatus("powerLocal");
    else if (ok) setStatus("powerWritten");
    else setStatus("powerFail");
  }
  async function pushUsageNow() {
    if (!hidDev || !hidDev.opened) return false;
    if (!TASK_LAYERS.some(function (name) { return readings[name] && typeof readings[name].tokens === "number"; })) return false;
    var ok = await sendPkt(packUsage());
    if (ok) setStatus("usageWritten");
    return ok;
  }
  async function pullKeys(name) {
    if (!hidDev || !hidDev.opened) return null;
    var layer = UI_LAYERS.indexOf(name);
    return runHid(async function () {
      var ask = new Uint8Array(HID_REPORT_LEN);
      ask[0] = 0xBC;
      ask[1] = 0;
      ask[2] = layer;
      ask[13] = xorRange(ask, 13);
      var reportId = featureReportId(hidDev);
      await withTimeout(hidDev.sendFeatureReport(reportId, ask), HID_TIMEOUT_MS, "send-timeout");
      var viewBuf = await withTimeout(hidDev.receiveFeatureReport(reportId), HID_TIMEOUT_MS, "read-timeout");
      var p = new Uint8Array(viewBuf.buffer, viewBuf.byteOffset, viewBuf.byteLength);
      if (p[0] === 0x01 && p[1] === 0xBC) p = p.subarray(1);
      if (p[0] !== 0xBC || p[1] !== 1 || p[2] !== layer || xorRange(p, 13) !== p[13]) return null;
      var row = {};
      KEY_SLOTS.forEach(function (slot, i) {
        row[slot] = { mod: p[3 + i * 2] & 255, code: p[4 + i * 2] & 255 };
      });
      return row;
    });
  }
  async function pullMacro(name, slot) {
    if (!hidDev || !hidDev.opened) return null;
    return runHid(async function () {
      var reportId = featureReportId(hidDev);
      await withTimeout(hidDev.sendFeatureReport(reportId, packMacroRead(name, slot)), HID_TIMEOUT_MS, "send-timeout");
      var viewBuf = await withTimeout(hidDev.receiveFeatureReport(reportId), HID_TIMEOUT_MS, "read-timeout");
      var p = new Uint8Array(viewBuf.buffer, viewBuf.byteOffset, viewBuf.byteLength);
      if (p[0] === 0x01) p = p.subarray(1);
      return parseMacro(p);
    });
  }
  async function pullAllKeys() {
    var next = {};
    var lifted = [];
    for (var i = 0; i < UI_LAYERS.length; i++) {
      var name = UI_LAYERS[i];
      var row = null;
      try { row = await pullKeys(name); } catch (err) { row = null; }
      if (!row) {
        setStatus("keysReadFail");
        return false;
      }
      for (var s = 0; s < MACRO_SLOTS.length; s++) {
        var slot = MACRO_SLOTS[s];
        var mac = null;
        try { mac = await pullMacro(name, slot); } catch (err) { mac = null; }
        if (mac && mac.length >= 2) {
          row[slot].steps = mac;
          row[slot].mod = mac[0].mod & 255;
          row[slot].code = mac[0].code & 255;
        }
      }
      if (liftOldFactory(row) || liftEscFactory(row)) lifted.push(name);
      next[name] = row;
    }
    UI_LAYERS.forEach(function (name) { keymap[name] = next[name]; });
    saveKeymap();
    paint();
    for (var j = 0; j < lifted.length; j++) await pushKeys(lifted[j]);
    setStatus(SLOT_STATUS[keySlot] || "keysRead");
    return true;
  }
  async function openDev(dev) {
    if (!dev) return;
    if (!dev.opened) await withTimeout(dev.open(), 2000, "open-timeout");
    hidDev = dev;
    markLink(true);
    setStatus("linkedMsg");
    await pushUsageNow();
    await pullAllKeys();
    for (var i = 0; i < UI_LAYERS.length; i++) await pushLight(UI_LAYERS[i]);
    await pushPower(loadPower());
  }
  async function connectBleGranted() {
    if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return false;
    var list = await navigator.bluetooth.getDevices();
    var dev = (list || []).find(function (d) { return (d.name || "").indexOf(BLE_PREFIX) === 0; });
    if (!dev) return false;
    return attachBle(dev);
  }
  async function connectBle() {
    if (!navigator.bluetooth) return false;
    var dev = await withTimeout(navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: BLE_PREFIX, services: [BLE_SERVICE] }]
    }), 20000, "ble-timeout");
    return attachBle(dev);
  }
  async function attachBle(dev) {
    var server = await withTimeout(dev.gatt.connect(), 8000, "ble-connect");
    var service = await server.getPrimaryService(BLE_SERVICE);
    bleChar = await service.getCharacteristic(BLE_WRITE);
    bleDev = dev;
    dev.addEventListener("gattserverdisconnected", function () {
      if (bleDev !== dev) return;
      bleDev = null;
      bleChar = null;
      if (!hidDev || !hidDev.opened) {
        markLink(false);
        setStatus("unplugged");
      }
    });
    markLink(true);
    setStatus("linkedMsg");
    for (var i = 0; i < UI_LAYERS.length; i++) await pushLight(UI_LAYERS[i]);
    await pushPower(loadPower());
    return true;
  }
  async function connectKnown() {
    try {
      if (navigator.hid) {
        var already = await navigator.hid.getDevices();
        var prev = already.find(isOurHid);
        if (prev) {
          try { await openDev(prev); return; } catch (err) { hidDev = null; }
        }
      }
      if (navigator.bluetooth) {
        try { if (await connectBleGranted()) return; } catch (err) {}
        try { if (await connectBle()) return; } catch (err) {}
      }
      if (!navigator.hid) {
        setStatus("noLink");
        return;
      }
      var list = await navigator.hid.requestDevice({
        filters: [
          { vendorId: 0x4c4a, usagePage: 0xff00, usage: 0x01 },
          { vendorId: 0x4a4c, usagePage: 0xff00, usage: 0x01 }
        ]
      });
      if (list[0]) await openDev(list[0]);
      else setStatus("noLink");
    } catch (err) {
      setStatus("noLink");
    }
  }
  async function disconnect() {
    try { if (hidDev && hidDev.opened) await hidDev.close(); } catch (err) {}
    hidDev = null;
    try { if (bleDev && bleDev.gatt.connected) bleDev.gatt.disconnect(); } catch (err) {}
    bleDev = null;
    bleChar = null;
    markLink(false);
    setStatus("unplugged");
  }

  function keyLabel(mod, code) {
    if (!code) return "";
    var parts = [];
    if (mod & 0x08) parts.push("Win");
    if (mod & 0x04) parts.push("Alt");
    if (mod & 0x01) parts.push("Ctrl");
    if (mod & 0x02) parts.push("Shift");
    parts.push(codeName(code));
    return parts.join("+");
  }
  function slotText(slot) {
    var row = keymap[view];
    var k = row && row[slot];
    if (!k) return "";
    var steps = Array.isArray(k.steps) ? k.steps.filter(function (s) { return s && s.code; }) : [];
    if (steps.length > 1) return steps.map(function (s) { return keyLabel(s.mod, s.code); }).join(" → ");
    if (!k.code) return slot === "K1" ? codeName(0xF7) : t("none");
    return keyLabel(k.mod, k.code);
  }
  function fitSelectLabel(box) {
    var label = box.querySelector(".pick-label");
    var em = label && label.querySelector("em");
    if (!label || !em) return;
    var h = parseFloat(box.style.height);
    if (!isFinite(h) || h <= 0) h = box.offsetHeight;
    var size = h * 0.46;
    label.style.fontSize = size + "px";
    var guard = 0;
    var room = Math.max(3, Math.ceil(size * 0.28));
    while (label.clientWidth > 0 && em.scrollWidth > label.clientWidth - room && size > h * 0.26 && guard < 12) {
      size *= 0.88;
      label.style.fontSize = size + "px";
      room = Math.max(3, Math.ceil(size * 0.28));
      guard++;
    }
  }
  function paintSelectValues() {
    document.querySelectorAll(".select-box").forEach(function (box) {
      var slot = SELECT_SLOT[box.dataset.name];
      var em = box.querySelector(".pick-label em");
      if (!slot || !em) return;
      em.textContent = slotText(slot);
      fitSelectLabel(box);
    });
  }
  function macroSteps(slot) {
    var k = keymap[view][slot];
    if (!k) return [];
    if (!Array.isArray(k.steps) || !k.steps.length) k.steps = [{ mod: k.mod || 0, code: k.code || 0, delay: 100 }];
    return k.steps;
  }
  function syncFirst(slot) {
    var k = keymap[view][slot];
    var first = k.steps && k.steps[0];
    if (!first) return;
    k.mod = first.mod & 255;
    k.code = first.code & 255;
  }
  function currentMeta() {
    if (!lights[view]) lights[view] = blankLight();
    return lights[view];
  }
  function activeLeaf(meta) {
    if (meta.mode === "event") return meta.events[meta.event] || meta.events.idle;
    return meta.regular;
  }
  function hsvToRgb(h, s, v) {
    var i = Math.floor(h * 6);
    var f = h * 6 - i;
    var p = v * (1 - s);
    var q = v * (1 - f * s);
    var tt = v * (1 - (1 - f) * s);
    var r = 0, g = 0, b = 0;
    switch (i % 6) {
      case 0: r = v; g = tt; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = tt; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = tt; g = p; b = v; break;
      default: r = v; g = p; b = q; break;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }
  function pageEl() {
    return document.querySelector(".shade-page.is-on");
  }
  function paint() {
    paintLang();
    paintKeys();
    paintLight();
    paintScreen();
    paintChoices();
  }
  function lcdStageScale(lcd) {
    var rect = lcd.getBoundingClientRect();
    if (!lcd.offsetHeight || !rect.height) return 0;
    return rect.height / lcd.offsetHeight;
  }
  function baselineScreenY(el) {
    var mark = document.createElement("span");
    mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline;";
    el.appendChild(mark);
    var y = mark.getBoundingClientRect().top;
    el.removeChild(mark);
    return y;
  }
  function textInkBottomScreen(el, stage) {
    var cs = getComputedStyle(el);
    var fontSize = parseFloat(cs.fontSize) * stage;
    if (!(fontSize > 0)) return null;
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d");
    var font = cs.fontStyle + " " + cs.fontWeight + " " + fontSize + "px " + cs.fontFamily;
    ctx.font = font;
    var text = el.textContent || "";
    var scale = 4;
    var pad = Math.ceil(fontSize) + 2;
    canvas.width = Math.max(8, Math.ceil((ctx.measureText(text).width + pad * 2) * scale));
    canvas.height = Math.max(8, Math.ceil((fontSize * 3 + pad * 2) * scale));
    ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.font = font;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    var baseline = pad + fontSize;
    ctx.fillText(text, pad, baseline);
    var data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    var last = -1;
    for (var y = 0; y < canvas.height; y++) {
      for (var x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4 + 3] > 16) {
          last = y;
          break;
        }
      }
    }
    if (last < 0) return null;
    return baselineScreenY(el) + ((last + 1) / scale - baseline);
  }
  function svgInkBottomScreen(svg) {
    var rect = svg.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    var scale = 4;
    var canvas = document.createElement("canvas");
    canvas.width = Math.ceil(rect.width * scale) + 8;
    canvas.height = Math.ceil(rect.height * scale) + 8;
    var ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 4, 4);
    ctx.scale(rect.width / 10, rect.height / 16);
    ctx.strokeStyle = "#9a9a9a";
    ctx.lineWidth = 1.7;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke(new Path2D("M4.2 1 L9 4.6 L4.2 8 L9 11.4 L4.2 15 L4.2 1 M0.6 4.8 L4.2 8 M0.6 11.2 L4.2 8"));
    var data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    var last = -1;
    for (var y = 0; y < canvas.height; y++) {
      for (var x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4 + 3] > 16) {
          last = y;
          break;
        }
      }
    }
    if (last < 0) return null;
    return rect.top + (last + 1 - 4) / scale;
  }
  function alignLcdBluetooth() {
    var page = document.querySelector(".shade-page[data-page='3']");
    if (!page) return;
    var lcd = page.querySelector(".lcd");
    var svg = page.querySelector(".lcd-bt svg");
    var name = page.querySelector("[data-role='lcd-name']");
    if (!lcd || !svg || !name || !name.textContent) return;
    var stage = lcdStageScale(lcd);
    if (!(stage > 0)) return;
    svg.style.transform = "none";
    var nameBottom = textInkBottomScreen(name, stage);
    var svgBottom = svgInkBottomScreen(svg);
    if (nameBottom == null || svgBottom == null) return;
    var dpr = window.devicePixelRatio || 1;
    var slice = 0.25;
    var nameRow = Math.floor((nameBottom - slice) * dpr);
    var svgRow = Math.floor((svgBottom - slice) * dpr);
    var dy = ((nameRow - svgRow) / dpr) / stage;
    svg.style.transform = "translateY(" + dy.toFixed(3) + "px)";
  }
  function watchLcdBluetooth() {
    var lcd = document.querySelector(".shade-page[data-page='3'] .lcd");
    if (!lcd) return;
    if (window.ResizeObserver) {
      new ResizeObserver(function () { alignLcdBluetooth(); }).observe(lcd);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { alignLcdBluetooth(); }).catch(function () {});
    }
  }
  function paintScreen() {
    var page = document.querySelector(".shade-page[data-page='3']");
    if (!page) return;
    var custom = !AUTO[view];
    var img = page.querySelector("[data-role='screen-preview']");
    var mins = loadPower();
    page.querySelectorAll("[data-power]").forEach(function (el) {
      if (document.activeElement === el) return;
      el.value = String(el.dataset.power === "sleep" ? mins.sleep : mins.off);
    });
    var name = page.querySelector("[data-role='lcd-name']");
    var quota = page.querySelector("[data-role='lcd-quota']");
    var bt = page.querySelector(".lcd-bt");
    var row = readings[view];
    var has = !!(row && typeof row.tokens === "number");
    var n = has ? Math.max(0, Math.min(100, row.tokens | 0)) : -1;
    if (name) {
      name.textContent = view === "Cursor" ? "Grok Build" : view;
      name.classList.toggle("is-grok", view === "Cursor");
    }
    alignLcdBluetooth();
    if (bt) bt.classList.toggle("is-on", linked());
    page.classList.toggle("is-auto", !custom);
    page.querySelectorAll("[data-act='upload']").forEach(function (el) {
      el.classList.toggle("dim", !custom);
    });
    if (quota) quota.hidden = custom;
    var fill = page.querySelector("[data-role='lcd-fill']");
    var pct = page.querySelector("[data-role='lcd-pct']");
    var date = page.querySelector("[data-role='lcd-date']");
    if (fill) fill.style.width = (n < 0 ? 0 : n) + "%";
    if (pct) pct.textContent = n < 0 ? "" : (n + "%");
    if (date) {
      date.textContent = has && row.reset ? String(row.reset) : "";
      date.hidden = !date.textContent;
    }
    if (!img) return;
    if (custom && screens[view]) {
      img.hidden = false;
      img.src = screens[view];
    } else {
      img.hidden = true;
      img.removeAttribute("src");
    }
  }
  function paintLang() {
    var tabs = document.querySelectorAll(".tab-pick .pick-label");
    ["tabSingle", "tabCombo", "tabMacro", "tabScreen"].forEach(function (key, i) {
      if (!tabs[i]) return;
      tabs[i].textContent = t(key);
      if (tabs[i].parentElement) tabs[i].parentElement.setAttribute("aria-label", t(key));
    });
    var usage = slotBtn("usage");
    if (usage) {
      var u0 = usage.querySelector(".when-off");
      var u1 = usage.querySelector(".when-on");
      if (u0) u0.textContent = t("usage");
      if (u1) u1.textContent = t("used");
    }
    var boot = slotBtn("boot");
    if (boot) {
      var b0 = boot.querySelector(".when-off");
      if (b0) b0.textContent = t("boot");
      var yn = boot.querySelectorAll("[data-choice]");
      if (yn[0]) yn[0].textContent = t("yes");
      if (yn[1]) yn[1].textContent = t("no");
    }
    var langBtn = slotBtn("lang");
    if (langBtn) {
      var l0 = langBtn.querySelector(".when-off");
      if (l0) l0.textContent = t("lang");
    }
    markLink(linked());
    var home = document.querySelector(".home-btn");
    if (home) home.setAttribute("aria-label", t("home"));
    document.querySelectorAll(".shade-page[data-page='0'] .hint").forEach(function (el) { el.textContent = t("hintSingle"); });
    document.querySelectorAll(".shade-page[data-page='1'] .hint").forEach(function (el) { el.textContent = t("hintCombo"); });
    document.querySelectorAll(".shade-page[data-page='2'] .hint").forEach(function (el) { el.textContent = t("hintMacro"); });
    var powerTitle = document.querySelector("[data-role='power-title']");
    if (powerTitle) powerTitle.textContent = t("powerTitle");
    var screenTitle = document.querySelector("[data-role='screen-title']");
    if (screenTitle) screenTitle.textContent = t("screenTitle");
    var powerSleep = document.querySelector("[data-role='power-sleep']");
    if (powerSleep) powerSleep.textContent = t("powerSleep");
    var powerOff = document.querySelector("[data-role='power-off']");
    if (powerOff) powerOff.textContent = t("powerOff");
    var sleepIn = document.querySelector("[data-power='sleep']");
    if (sleepIn) sleepIn.setAttribute("aria-label", t("sleepAria"));
    var offIn = document.querySelector("[data-power='off']");
    if (offIn) offIn.setAttribute("aria-label", t("offAria"));
    var screenHint = document.querySelector("[data-role='screen-hint']");
    if (screenHint) screenHint.textContent = t("hintScreen");
    document.querySelectorAll(".upload-tip").forEach(function (el) { el.textContent = t("uploadOnly"); });
    document.querySelectorAll("[data-act='upload']").forEach(function (el) { el.textContent = t("upload"); });
    document.querySelectorAll("[data-code]").forEach(function (el) {
      var name = codeName(Number(el.dataset.code));
      if (name) el.textContent = name;
    });
    var tags = document.querySelectorAll(".shade-page .tag");
    tags.forEach(function (el) {
      if (el.textContent === "媒体" || el.textContent === "Media") el.textContent = t("media");
      if (el.textContent === "鼠标" || el.textContent === "Mouse") el.textContent = t("mouse");
      if (el.textContent === "间隔" || el.textContent === "Gap") el.textContent = t("gap");
    });
    document.querySelectorAll("[data-act='add']").forEach(function (el) { el.textContent = t("add"); });
    document.querySelectorAll("[data-act='del']").forEach(function (el) { el.textContent = t("del"); });
    document.querySelectorAll("[data-act='clear']").forEach(function (el) { el.textContent = t("clear"); });
    document.querySelectorAll("[data-mode='regular']").forEach(function (el) { el.textContent = t("modeRegular"); });
    document.querySelectorAll("[data-mode='event']").forEach(function (el) { el.textContent = t("modeEvent"); });
    document.querySelectorAll("[data-mode='off']").forEach(function (el) { el.textContent = t("modeOff"); });
    document.querySelectorAll("[data-event='idle']").forEach(function (el) { el.textContent = t("evIdle"); });
    document.querySelectorAll("[data-event='busy']").forEach(function (el) { el.textContent = t("evBusy"); });
    document.querySelectorAll("[data-event='done']").forEach(function (el) { el.textContent = t("evDone"); });
    document.querySelectorAll("[data-fx='solid']").forEach(function (el) { el.textContent = t("fxSolid"); });
    document.querySelectorAll("[data-fx='breathe']").forEach(function (el) { el.textContent = t("fxBreathe"); });
    document.querySelectorAll("[data-fx='marquee']").forEach(function (el) { el.textContent = t("fxMarquee"); });
    document.querySelectorAll("[data-fx='rainbow']").forEach(function (el) { el.textContent = t("fxRainbow"); });
    document.querySelectorAll("[data-slide='bright'] span").forEach(function (el) { el.textContent = t("bright"); });
    document.querySelectorAll("[data-slide='speed'] span").forEach(function (el) { el.textContent = t("time"); });
    document.querySelectorAll("[data-other='light']").forEach(function (el) { el.textContent = t("tabOtherLight"); });
    document.querySelectorAll("[data-other='screen']").forEach(function (el) { el.textContent = t("tabOtherScreen"); });
    if (statusKey) setStatus(statusKey);
    else {
      var hint = document.getElementById("statusHint");
      if (hint) hint.textContent = t("homeHint");
    }
    document.body.classList.toggle("lang-en", lang === "en");
    var reset = document.querySelector(".reset-btn");
    if (reset) reset.setAttribute("aria-label", lang === "en" ? "Reset" : "恢复出厂设置");
    var verBtn = document.getElementById("appVer");
    if (verBtn) verBtn.setAttribute("aria-label", t("verCheck"));
    var verAsk = document.getElementById("verAsk");
    if (verAsk && !verAsk.hidden) paintVersionDialog();
    var ask = document.getElementById("ask");
    if (ask && ask.dataset.mode) fillAsk(ask.dataset.mode);
  }
  function paintChoices() {
    document.querySelectorAll('.mini-slot[data-kind="boot"] [data-choice]').forEach(function (el) {
      el.classList.toggle("is-choice", (el.dataset.choice === "1") === autostart);
    });
    document.querySelectorAll('.mini-slot[data-kind="lang"] [data-choice]').forEach(function (el) {
      el.classList.toggle("is-choice", el.dataset.choice === lang);
    });
  }
  function paintKeys() {
    paintSelectValues();
    var page = pageEl();
    if (!page || editTab === "light" || editTab === "screen" || editTab === "other") return;
    var cur = keySlot && keymap[view] && keymap[view][keySlot];
    var step = editTab === "macro" && cur && cur.steps ? cur.steps[macroPick] : null;
    page.querySelectorAll("[data-mod]").forEach(function (el) {
      var bit = Number(el.dataset.mod);
      el.classList.toggle("picked", editTab !== "single" && !!(keyMod & bit));
    });
    page.querySelectorAll("[data-code]").forEach(function (el) {
      var code = Number(el.dataset.code);
      var match = false;
      if (editTab === "macro" && step) match = step.code === code && (step.mod & 15) === (keyMod & 15);
      else if (cur) match = cur.code === code && (editTab === "single" ? !(cur.mod & 15) : (cur.mod & 15) === (keyMod & 15));
      el.classList.toggle("picked", match);
    });
    var delay = page.querySelector("[data-delay]");
    if (delay && step && document.activeElement !== delay) delay.value = String(step.delay || 100);
    paintMacro();
  }
  function paintMacro() {
    var page = document.querySelector(".shade-page[data-page='2']");
    if (!page) return;
    var box = page.querySelector(".macro-flow");
    var slotBtn = page.querySelector("[data-role='macro-slot']");
    if (!box) return;
    box.textContent = "";
    var ready = editTab === "macro" && keySlot && keySlot !== "up" && keySlot !== "down" && keymap[view] && keymap[view][keySlot];
    if (!ready) {
      if (slotBtn) slotBtn.textContent = t("stepN", { n: 1, name: t("unset") });
      return;
    }
    var steps = macroSteps(keySlot);
    if (macroPick >= steps.length) macroPick = steps.length - 1;
    if (macroPick < 0) macroPick = 0;
    var row = null;
    steps.forEach(function (s, i) {
      if (i % 3 === 0) {
        row = document.createElement("div");
        row.className = "macro-row";
        box.appendChild(row);
      }
      var node = document.createElement("div");
      node.className = "macro-node";
      var b = document.createElement("span");
      b.className = "keycap" + (i === macroPick ? " on" : "");
      b.dataset.act = "pick";
      b.dataset.step = String(i);
      var name = s.code ? keyLabel(s.mod, s.code) : t("unset");
      b.textContent = t("stepN", { n: i + 1, name: name });
      node.appendChild(b);
      row.appendChild(node);
      if (i < steps.length - 1 && i % 3 !== 2) {
        var bridge = document.createElement("span");
        bridge.className = "macro-bridge";
        var left = document.createElement("i");
        var label = document.createElement("span");
        label.textContent = (s.delay || 100) + "ms";
        var right = document.createElement("i");
        bridge.appendChild(left);
        bridge.appendChild(label);
        bridge.appendChild(right);
        row.appendChild(bridge);
      }
    });
    var cur = steps[macroPick];
    if (slotBtn) {
      var curName = cur && cur.code ? keyLabel(cur.mod, cur.code) : t("unset");
      slotBtn.textContent = t("stepN", { n: macroPick + 1, name: curName });
    }
  }
  function paintLight() {
    var page = document.querySelector('.shade-page[data-page="3"]');
    if (!page) return;
    var meta = currentMeta();
    var lit = activeLeaf(meta);
    var editOn = meta.mode !== "off";
    page.querySelectorAll("[data-mode]").forEach(function (el) {
      el.classList.toggle("on", el.dataset.mode === meta.mode);
    });
    page.querySelectorAll("[data-event]").forEach(function (el) {
      el.classList.toggle("on", meta.mode === "event" && el.dataset.event === meta.event);
      el.classList.toggle("dim", meta.mode !== "event");
    });
    page.querySelectorAll("[data-fx]").forEach(function (el) {
      el.classList.toggle("on", editOn && el.dataset.fx === lit.effect);
      el.classList.toggle("dim", !editOn);
    });
    var swatch = page.querySelector(".swatch");
    if (swatch) {
      var k = lit.brightness / 100;
      swatch.style.background = meta.mode === "off" ? "#3a3a3c" : "rgb(" + Math.round(lit.r * k) + "," + Math.round(lit.g * k) + "," + Math.round(lit.b * k) + ")";
    }
    ["r", "g", "b"].forEach(function (ch) {
      var input = page.querySelector('[data-ch="' + ch + '"]');
      if (input && document.activeElement !== input) input.value = String(lit[ch]);
      if (input) input.disabled = !editOn;
    });
    var bright = page.querySelector('[data-slide="bright"]');
    var speed = page.querySelector('[data-slide="speed"]');
    if (bright) {
      var knob = bright.querySelector(".bar i");
      if (knob) { knob.style.left = lit.brightness + "%"; knob.style.right = "auto"; }
      var em = bright.querySelector("em");
      if (em) em.textContent = lit.brightness + "%";
      bright.classList.toggle("dim", !editOn);
    }
    if (speed) {
      var on = editOn && lit.effect !== "solid";
      var knob2 = speed.querySelector(".bar i");
      if (knob2) { knob2.style.left = (lit.speed / 50 * 100) + "%"; knob2.style.right = "auto"; }
      var em2 = speed.querySelector("em");
      if (em2) em2.textContent = (lit.speed / 10).toFixed(1) + "s";
      speed.classList.toggle("dim", !on);
    }
    var note = page.querySelector(".light .hint");
    if (note) {
      note.textContent = TASK_LAYERS.indexOf(view) >= 0 ? t("lightFollow", { name: view }) : t("lightCustom");
    }
  }
  function assignKey(mod, code) {
    if (editTab === "light" || editTab === "screen" || editTab === "other") return;
    if (!keySlot) {
      setStatus("hintPick");
      return;
    }
    if (editTab === "macro" && (keySlot === "up" || keySlot === "down")) {
      setStatus("hintMacroDial");
      return;
    }
    var wheel = code === 0xF8 || code === 0xF9;
    var useMod = editTab === "single" || (code >= 0xF0 && !wheel) ? 0 : (mod & 255);
    var k = keymap[view][keySlot];
    var same = function (storedMod, storedCode) {
      if (!code || storedCode !== (code & 255)) return false;
      if (editTab === "single") return !(storedMod & 15);
      return (storedMod & 15) === (useMod & 15);
    };
    if (editTab === "macro") {
      var steps = macroSteps(keySlot);
      var step = steps[macroPick] || steps[0];
      if (same(step.mod, step.code)) {
        step.mod = 0;
        step.code = 0;
        keyMod = 0;
      } else {
        step.mod = useMod;
        step.code = code & 255;
        keyMod = useMod & 15;
      }
      syncFirst(keySlot);
    } else if (same(k.mod, k.code)) {
      k.mod = 0;
      k.code = 0;
      delete k.steps;
      keyMod = 0;
    } else {
      k.mod = useMod;
      k.code = code & 255;
      delete k.steps;
      keyMod = useMod & 15;
    }
    saveKeymap();
    paintKeys();
    pushKeys(view);
  }
  function writeLeaf(patch) {
    var meta = currentMeta();
    if (meta.mode === "off") return;
    Object.assign(activeLeaf(meta), patch);
    saveLights();
    paintLight();
    scheduleLightPush();
  }
  function readTab() {
    var on = 0;
    document.querySelectorAll(".tab-pick").forEach(function (el, i) {
      if (el.classList.contains("is-on")) on = i;
    });
    editTab = TABS[on] || "single";
  }
  function onShadeClick(e) {
    var page = e.target.closest(".shade-page");
    if (!page) return;
    var mod = e.target.closest("[data-mod]");
    if (mod) {
      if (editTab !== "combo" && editTab !== "macro") {
        setStatus("hintNoMod");
        return;
      }
      keyMod ^= Number(mod.dataset.mod);
      if (editTab === "macro" && keySlot && keySlot !== "up" && keySlot !== "down") {
        var steps = macroSteps(keySlot);
        if (steps[macroPick]) steps[macroPick].mod = keyMod & 15;
        syncFirst(keySlot);
        saveKeymap();
        pushKeys(view);
      }
      paintKeys();
      return;
    }
    var cap = e.target.closest("[data-code]");
    if (cap) {
      assignKey(keyMod, Number(cap.dataset.code));
      return;
    }
    var act = e.target.closest("[data-act]");
    if (act && act.dataset.act === "upload") {
      pickImage();
      return;
    }
    if (act) {
      onMacroAct(act.dataset.act, act);
      return;
    }
    var mode = e.target.closest("[data-mode]");
    if (mode) {
      currentMeta().mode = mode.dataset.mode;
      saveLights();
      paintLight();
      scheduleLightPush();
      return;
    }
    var ev = e.target.closest("[data-event]");
    if (ev && currentMeta().mode === "event") {
      currentMeta().event = ev.dataset.event;
      saveLights();
      paintLight();
      scheduleLightPush();
      return;
    }
    var fx = e.target.closest("[data-fx]");
    if (fx && currentMeta().mode !== "off") {
      writeLeaf({ effect: fx.dataset.fx });
      return;
    }
    var palette = e.target.closest(".palette");
    if (palette && currentMeta().mode !== "off") {
      var rect = palette.getBoundingClientRect();
      var x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      var y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      var rgb = hsvToRgb(x, 1, 1 - y);
      writeLeaf({ r: rgb[0], g: rgb[1], b: rgb[2] });
    }
  }
  function onMacroAct(act, el) {
    if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") {
      if (act === "clear") assignKey(0, 0);
      else if (act !== "clear") setStatus(keySlot === "up" || keySlot === "down" ? "hintMacroDial" : "hintPick");
      return;
    }
    var steps = macroSteps(keySlot);
    if (act === "add") {
      if (steps.length >= MACRO_N) {
        setStatus("macroFull");
        return;
      }
      steps.splice(macroPick + 1, 0, { mod: 0, code: 0, delay: 100 });
      macroPick += 1;
    } else if (act === "del") {
      if (steps.length < 2) return;
      steps.splice(macroPick, 1);
      if (macroPick >= steps.length) macroPick = steps.length - 1;
      syncFirst(keySlot);
      pushKeys(view);
    } else if (act === "pick") {
      var i = Number(el && el.dataset.step);
      if (i >= 0 && i < steps.length) {
        macroPick = i;
        keyMod = steps[i].mod & 15;
      }
    } else if (act === "clear") {
      assignKey(0, 0);
      return;
    }
    saveKeymap();
    paintKeys();
  }
  function onSlide(bar, clientX) {
    var slide = bar.closest("[data-slide]");
    if (!slide || slide.classList.contains("dim")) return;
    var rect = bar.getBoundingClientRect();
    var pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (slide.dataset.slide === "bright") writeLeaf({ brightness: Math.round(pct * 100) });
    else writeLeaf({ speed: Math.round(pct * 50) });
  }
  function applyUsage(usage) {
    if (!usage) return;
    var got = false;
    TASK_LAYERS.forEach(function (name) {
      var row = usage[name];
      if (!row) return;
      if (typeof row.tokens === "number") {
        readings[name] = { tokens: row.tokens, reset: row.reset };
        got = true;
      }
    });
    if (got) {
      localStorage.setItem("aikbd-usage", JSON.stringify(readings));
      setSlot("usage", true);
      pushUsageNow();
    }
  }
  function applyTask(task) {
    if (!task) return;
    TASK_LAYERS.forEach(function (name) {
      var v = task[name] | 0;
      taskPhase[name] = (v === 1 || v === 2) ? v : 0;
    });
    TASK_LAYERS.forEach(function (name) {
      if (lights[name] && lights[name].mode === "event") pushLight(name);
    });
  }
  function fillAsk(mode) {
    var ask = document.getElementById("ask");
    var askText = document.getElementById("askText");
    var askYes = document.getElementById("askYes");
    var askNo = document.getElementById("askNo");
    if (!ask || !askText || !askYes || !askNo) return;
    var confirm = mode !== "need" && mode !== "fail";
    ask.dataset.mode = confirm ? "confirm" : mode;
    askText.textContent = t(mode === "need" ? "factoryNeed" : mode === "fail" ? "factoryFail" : "factoryAsk");
    askYes.hidden = !confirm;
    askYes.textContent = t("yes");
    askNo.textContent = confirm ? t("no") : t("ok");
  }
  var versionInfo = null;
  function paintVersionDialog() {
    var current = document.getElementById("verCurrent");
    var next = document.getElementById("verNext");
    var note = document.getElementById("verNote");
    var yes = document.getElementById("verYes");
    var no = document.getElementById("verNo");
    if (!current || !next || !note || !yes || !no) return;
    var info = versionInfo || {};
    current.textContent = t("verCurrent") + (info.current || "—");
    next.textContent = t("verNext") + (info.next || t("verNone"));
    note.textContent = info.message || "";
    note.hidden = !info.message;
    yes.textContent = t("verUpgrade");
    no.textContent = t("verCancel");
    yes.disabled = !info.next || !!info.busy;
    no.disabled = !!info.busy;
  }
  function showVersionDialog(info) {
    versionInfo = info || {};
    var box = document.getElementById("verAsk");
    if (!box) return;
    paintVersionDialog();
    box.hidden = false;
  }
  async function checkClientVersion() {
    var shown = document.getElementById("appVer");
    var local = shown ? shown.textContent : "";
    if (!window.kb3c || typeof window.kb3c.version !== "function") {
      showVersionDialog({ current: local });
      return;
    }
    try {
      local = await window.kb3c.version() || local;
      if (shown && local) shown.textContent = String(local);
    } catch (err) {}
    showVersionDialog({ current: local, message: t("verChecking") });
    if (typeof window.kb3c.versionCheck !== "function") {
      showVersionDialog({ current: local });
      return;
    }
    try {
      var info = await window.kb3c.versionCheck();
      showVersionDialog({
        current: (info && info.current) || local,
        next: info && info.next
      });
      if (shown && info && info.current) shown.textContent = String(info.current);
    } catch (error) {
      showVersionDialog({ current: local });
    }
  }
  async function applyClientVersion() {
    if (!window.kb3c || typeof window.kb3c.versionApply !== "function" || !versionInfo || !versionInfo.next) return;
    versionInfo.busy = true;
    versionInfo.message = t("verDownloading");
    paintVersionDialog();
    try {
      var result = await window.kb3c.versionApply();
      if (!result || !result.ok) {
        versionInfo.busy = false;
        versionInfo.message = (result && result.message) || t("verFail");
        paintVersionDialog();
      }
    } catch (error) {
      versionInfo.busy = false;
      versionInfo.message = t("verFail") + (error && error.message ? error.message : "");
      paintVersionDialog();
    }
  }
  function openSite() {
    var url = lang === "en" ? "https://doiokb.com/index.php?lang=en" : "https://doiokb.com/";
    if (window.kb3c && window.kb3c.openExternal) window.kb3c.openExternal(url);
    else window.open(url, "_blank", "noopener");
  }
  function setLang(next) {
    lang = next === "en" ? "en" : "zh";
    localStorage.setItem("aikbd-lang", lang);
    paint();
  }
  function setAutostart(on) {
    autostart = !!on;
    localStorage.setItem("aikbd-autostart", autostart ? "1" : "0");
    paintChoices();
    if (window.kb3c && window.kb3c.openAtLogin) window.kb3c.openAtLogin(autostart);
  }
  function pickImage() {
    if (AUTO[view]) return;
    var input = document.getElementById("kb3cImage");
    if (input) input.click();
  }
  async function onImageFile(file) {
    if (!file) return;
    if (AUTO[view]) {
      setStatus("screenAuto");
      return;
    }
    if (file.type !== "image/png") {
      setStatus("pngOnly");
      return;
    }
    var url = await new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.readAsDataURL(file);
    });
    var ok = await new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img.naturalWidth === 128 && img.naturalHeight === 95); };
      img.onerror = function () { resolve(false); };
      img.src = url;
    });
    if (!ok) {
      setStatus("pngSize");
      return;
    }
    screens[view] = url;
    try { localStorage.setItem("aikbd-screen", JSON.stringify(screens)); } catch (err) {}
    paintScreen();
    setStatus(hidDev && hidDev.opened ? "imageSaved" : "imageLocal");
    if (hidDev && hidDev.opened) sendScreen(view);
  }
  async function sendScreen(name) {
    if (AUTO[name] || !screens[name] || !hidDev || !hidDev.opened) return false;
    var raw = await new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 95;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, 128, 95);
        var rgba = ctx.getImageData(0, 0, 128, 95).data;
        var bytes = new Uint8Array(128 * 95 * 2);
        for (var i = 0, p = 0; i < rgba.length; i += 4, p += 2) {
          var v = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3);
          bytes[p] = v & 255;
          bytes[p + 1] = v >> 8;
        }
        resolve(bytes);
      };
      img.onerror = function () { reject(new Error("bad")); };
      img.src = screens[name];
    });
    var layer = UI_LAYERS.indexOf(name);
    var total = Math.ceil(raw.length / 55);
    for (var i = 0; i < total; i++) {
      var pkt = new Uint8Array(HID_REPORT_LEN);
      var off = i * 55;
      var n = Math.min(55, raw.length - off);
      pkt[0] = 0xB9;
      pkt[1] = 1;
      pkt[2] = i & 255;
      pkt[3] = (i >> 8) & 255;
      pkt[4] = total & 255;
      pkt[5] = (total >> 8) & 255;
      pkt[6] = layer & 255;
      pkt[7] = xorRange(pkt, 7);
      pkt.set(raw.subarray(off, off + n), 8);
      var sent = await sendPkt(pkt, 1500);
      if (!sent) {
        setStatus("imageFail");
        return false;
      }
    }
    setStatus("imageSent");
    return true;
  }

  window.KB3C = {
    fillAsk: fillAsk,
    onSlot: function (slot, e) {
      var choice = e.target.closest && e.target.closest("[data-choice]");
      var kind = slot.dataset.kind;
      if (kind === "boot" || kind === "lang") {
        if (!slot.classList.contains("is-on")) {
          setSlot(kind, true);
          paintChoices();
          return true;
        }
        if (choice && kind === "boot") setAutostart(choice.dataset.choice === "1");
        else if (choice && kind === "lang") setLang(choice.dataset.choice);
        setSlot(kind, false);
        return true;
      }
      if (kind === "link") {
        if (linked()) disconnect();
        else {
          setStatus("finding");
          connectKnown();
        }
        return true;
      }
      if (kind === "usage") {
        setStatus("reading");
        if (window.kb3c && window.kb3c.refreshUsage) window.kb3c.refreshUsage();
        else setStatus("usageNeedApp");
        return true;
      }
      return false;
    },
    onSelect: function (pick) {
      var slot = SELECT_SLOT[pick.dataset.name];
      var dial = slot === "up" || slot === "down";
      if (!pick.classList.contains("is-on")) {
        if (slot && slot === keySlot) keySlot = "";
        if (!keySlot) clearSlotStatus();
        paintKeys();
        return;
      }
      if (slot) {
        keySlot = slot;
        macroPick = 0;
        if (keymap[view][keySlot]) keyMod = keymap[view][keySlot].mod & 15;
        if (dial && editTab === "macro") {
          editTab = "single";
          if (window.paperSelectTab) window.paperSelectTab(0);
        }
        showSlotStatus(slot);
      }
      paint();
    },
    onLayer: function (name) {
      if (UI_LAYERS.indexOf(name) < 0) return;
      view = name;
      if (keySlot && keymap[view] && keymap[view][keySlot]) keyMod = keymap[view][keySlot].mod & 15;
      if (started) paint();
    },
    onTab: function () {
      readTab();
      if (editTab === "single") keyMod = 0;
      if (editTab === "macro") macroPick = 0;
      if (started) paint();
    },
    onFactoryYes: async function () {
      var ask = document.getElementById("ask");
      if (!linked()) {
        fillAsk("need");
        return;
      }
      var ok = await sendPkt(packFactory());
      if (!ok) {
        fillAsk("fail");
        return;
      }
      UI_LAYERS.forEach(function (name) {
        keymap[name] = blankKeys();
        lights[name] = blankLight();
      });
      saveKeymap();
      saveLights();
      screens = {};
      try { localStorage.setItem("aikbd-screen", "{}"); } catch (err) {}
      localStorage.setItem("aikbd-power", JSON.stringify({ sleep: 0, off: 0 }));
      keySlot = "";
      keyMod = 0;
      macroPick = 0;
      view = "Claude";
      ask.hidden = true;
      fillAsk("confirm");
      if (window.sheetSpin) window.sheetSpin(0);
      paint();
      /* 键盘要等下一轮询才恢复出厂。马上写会被它盖成固件里的 2 和 3。等它做完再写回车和退格。 */
      await new Promise(function (resolve) { setTimeout(resolve, 500); });
      for (var fi = 0; fi < UI_LAYERS.length; fi++) await pushKeys(UI_LAYERS[fi]);
      paint();
      setStatus("factoryDone");
    },
    start: function () {
      if (started) return;
      started = true;
      var home = document.querySelector(".home-btn");
      if (home) home.addEventListener("click", openSite);
      var verBtn = document.getElementById("appVer");
      if (verBtn) verBtn.addEventListener("click", function () { checkClientVersion(); });
      var verNo = document.getElementById("verNo");
      var verYes = document.getElementById("verYes");
      var verAsk = document.getElementById("verAsk");
      if (verNo && verAsk) verNo.addEventListener("click", function () { verAsk.hidden = true; });
      if (verYes) verYes.addEventListener("click", function () { applyClientVersion(); });
      readTab();
      var stage = document.getElementById("stage");
      if (stage && stage.dataset.layer) view = stage.dataset.layer;
      var pages = document.querySelector(".shade-pages");
      if (pages) {
        pages.addEventListener("click", onShadeClick);
        pages.addEventListener("change", function (e) {
          var delay = e.target.closest && e.target.closest("[data-delay]");
          if (delay) {
            if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") return;
            var steps = macroSteps(keySlot);
            var step = steps[macroPick];
            if (!step) return;
            var n = Number(delay.value) || 100;
            if (n < 10) n = 10;
            if (n > 2500) n = 2500;
            step.delay = n;
            delay.value = String(n);
            saveKeymap();
            paintKeys();
            pushKeys(view);
            return;
          }
          var rgb = e.target.closest && e.target.closest("[data-ch]");
          if (rgb) {
            var meta = currentMeta();
            var leaf = activeLeaf(meta);
            var patch = { r: leaf.r, g: leaf.g, b: leaf.b };
            patch[rgb.dataset.ch] = Math.max(0, Math.min(255, Math.round(Number(rgb.value) || 0)));
            writeLeaf(patch);
            return;
          }
          if (e.target.closest && e.target.closest("[data-power]")) commitPower();
        });
        pages.addEventListener("pointerdown", function (e) {
          var bar = e.target.closest && e.target.closest(".bar");
          if (!bar) return;
          onSlide(bar, e.clientX);
          function move(ev) { onSlide(bar, ev.clientX); }
          function up() {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
          }
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        });
      }
      var input = document.createElement("input");
      input.id = "kb3cImage";
      input.type = "file";
      input.accept = "image/png";
      input.style.position = "fixed";
      input.style.left = "-2000px";
      input.style.top = "0";
      input.style.width = "1px";
      input.style.height = "1px";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        input.value = "";
        if (file) onImageFile(file);
      });
      document.addEventListener("keydown", function (ev) {
        if (!keySlot) return;
        var tag = ev.target && ev.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        var code = 0;
        if (ev.code && CODE_NAME) {
          var map = {
            Backquote: 0x35, Digit1: 0x1E, Digit2: 0x1F, Digit3: 0x20, Digit4: 0x21, Digit5: 0x22,
            Digit6: 0x23, Digit7: 0x24, Digit8: 0x25, Digit9: 0x26, Digit0: 0x27,
            Minus: 0x2D, Equal: 0x2E, Backspace: 0x2A, Tab: 0x2B, BracketLeft: 0x2F, BracketRight: 0x30,
            Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Enter: 0x28, Comma: 0x36, Period: 0x37,
            Slash: 0x38, Space: 0x2C, Escape: 0x29, CapsLock: 0x39,
            Insert: 0x49, Home: 0x4A, PageUp: 0x4B, Delete: 0x4C, End: 0x4D, PageDown: 0x4E,
            ArrowRight: 0x4F, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52
          };
          if (/^Key[A-Z]$/.test(ev.code)) code = 0x04 + ev.code.charCodeAt(3) - 65;
          else if (/^F([1-9]|1[0-2])$/.test(ev.code)) code = 0x39 + Number(ev.code.slice(1));
          else code = map[ev.code] || 0;
        }
        if (!code) return;
        ev.preventDefault();
        var mod = 0;
        if (ev.ctrlKey) mod |= 0x01;
        if (ev.shiftKey) mod |= 0x02;
        if (ev.altKey) mod |= 0x04;
        if (ev.metaKey) mod |= 0x08;
        assignKey(mod, code);
      });
      if (navigator.hid) {
        navigator.hid.addEventListener("disconnect", function (ev) {
          if (ev.device === hidDev) {
            hidDev = null;
            markLink(false);
            setStatus("unplugged");
          }
        });
      }
      if (window.kb3c) {
        if (window.kb3c.onUsage) window.kb3c.onUsage(applyUsage);
        if (window.kb3c.onTask) window.kb3c.onTask(applyTask);
        if (window.kb3c.onHidAdded) window.kb3c.onHidAdded(function () { if (!hidDev) connectKnown(); });
        if (window.kb3c.version) {
          window.kb3c.version().then(function (ver) {
            var el = document.getElementById("appVer");
            if (el && ver) el.textContent = String(ver);
          }).catch(function () {});
        }
        if (window.kb3c.openAtLogin) {
          window.kb3c.openAtLogin().then(function (on) {
            if (typeof on !== "boolean") return;
            autostart = on;
            localStorage.setItem("aikbd-autostart", on ? "1" : "0");
            paintChoices();
          }).catch(function () {});
        }
      }
      watchLcdBluetooth();
      paint();
      if (window.kb3c) {
        setStatus("finding");
        connectKnown();
      }
    }
  };
})();
