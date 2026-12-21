/* 屏幕上的层序。包里的顺序仍是 Claude、Cursor、Codex，和固件对得上。 */
const UI_LAYERS = ["Claude", "Codex", "Cursor", "Custom1", "Custom2", "Custom3", "Custom4"];
const HOST_ORDER = ["Claude", "Cursor", "Codex", "Custom1", "Custom2", "Custom3", "Custom4"];
const AUTO = { Claude: true, Codex: true, Cursor: true };
const HID_REPORT_LEN = 63;
const HID_TIMEOUT_MS = 800;
const STORE = "aikbd-usage";

const $ = (id) => document.getElementById(id);

let view = "Claude";
let hidDev = null;
let hidChain = Promise.resolve();
let readings = loadReadings();

function loadReadings() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch (err) {
    return {};
  }
}

function saveReadings() {
  localStorage.setItem(STORE, JSON.stringify(readings));
}

function isAuto(name) {
  return !!AUTO[name];
}

function validRow(row) {
  return !!(row && !row.error && typeof row.tokens === "number" && /^\d{4}-\d{2}-\d{2}$/.test(row.reset || ""));
}

function parseReset(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, mo, d };
}

function showReset(s) {
  const r = parseReset(s);
  if (!r) return "—";
  return r.y + "-" + r.mo + "-" + r.d;
}

/* 固件：字节 3 起按 Claude、Cursor、Codex 放余量，0xFF 表示这次不改这一层。 */
function packUsage() {
  const b = new Uint8Array(HID_REPORT_LEN);
  b[0] = 0xB5;
  b[1] = 1;
  b[2] = 0;
  const date0 = 3 + HOST_ORDER.length;
  HOST_ORDER.forEach((name, i) => {
    const row = readings[name];
    const at = date0 + i * 3;
    if (!isAuto(name) || !validRow(row)) {
      b[3 + i] = 0xFF;
      b[at] = 0;
      b[at + 1] = 0;
      b[at + 2] = 0;
      return;
    }
    b[3 + i] = Math.max(0, Math.min(100, row.tokens | 0));
    const r = parseReset(row.reset);
    b[at] = Math.max(0, Math.min(255, r.y - 2000));
    b[at + 1] = r.mo;
    b[at + 2] = r.d;
  });
  let sum = 0;
  for (let i = 0; i < 31; i++) sum ^= b[i];
  b[31] = sum & 255;
  return b;
}

function setStatus(text) {
  $("status").textContent = text;
}

function paint() {
  document.querySelectorAll("#layers button").forEach((b) => {
    b.classList.toggle("on", b.dataset.layer === view);
  });
  paintKeys();
  $("title").textContent = view;
  const auto = isAuto(view);
  $("usageBox").hidden = !auto;
  $("plainBox").hidden = auto;
  $("sub").textContent = auto ? "从本机登录读取" : "键盘第四层起";
  if (!auto) return;
  const row = readings[view];
  if (validRow(row)) {
    $("pct").textContent = row.tokens + "%";
    $("fill").style.width = row.tokens + "%";
    $("reset").textContent = showReset(row.reset);
    $("note").textContent = "";
  } else {
    $("pct").textContent = "--%";
    $("fill").style.width = "0%";
    $("reset").textContent = "—";
    $("note").textContent = (row && row.error) || "还没有读到这一层的用量。";
  }
}

function applyUsage(usage) {
  if (!usage) return;
  ["Claude", "Codex", "Cursor"].forEach((name) => {
    const row = usage[name];
    if (!row) return;
    if (validRow(row)) readings[name] = { tokens: row.tokens, reset: row.reset };
    else if (row.error) readings[name] = { error: row.error };
  });
  saveReadings();
  paint();
  pushUsageNow();
}

function withTimeout(promise, ms, label) {
  let timer = 0;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label || "timeout")), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

function runHid(task) {
  const next = hidChain.then(task, task);
  hidChain = next.then(() => {}, () => {});
  return next;
}

function featureReportId(dev) {
  for (const col of dev.collections || []) {
    if (col.usagePage !== 0xff00) continue;
    const reports = col.featureReports || [];
    if (reports.length) {
      const id = reports[0].reportId | 0;
      return id > 0 ? id : 1;
    }
  }
  return 1;
}

async function pushUsageNow() {
  if (!hidDev || !hidDev.opened) return false;
  if (!["Claude", "Codex", "Cursor"].some((name) => validRow(readings[name]))) return false;
  return runHid(async () => {
    const reportId = featureReportId(hidDev);
    const pkt = packUsage();
    for (let i = 0; i < 2; i++) {
      try {
        await withTimeout(hidDev.sendFeatureReport(reportId, pkt), HID_TIMEOUT_MS, "send-timeout");
        setStatus("余量已写到键盘。");
        return true;
      } catch (err) {
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }
    setStatus("写入键盘失败，确认已经插上 USB。");
    return false;
  });
}

function markLink(on) {
  $("linkBtn").textContent = on ? "已连接" : "连接键盘";
  $("linkBtn").classList.toggle("on", on);
}

async function openDev(dev) {
  if (!dev) return;
  if (!dev.opened) await withTimeout(dev.open(), 2000, "open-timeout");
  hidDev = dev;
  markLink(true);
  setStatus("键盘已连接。");
  await pushUsageNow();
  await pullAllKeys();
  await pushAllLights();
  followTasks();
}

async function connectBle() {
  if (!navigator.bluetooth) return false;
  const dev = await withTimeout(navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: "AI-KBD", services: [BLE_SERVICE] }]
  }), 20000, "ble-timeout");
  const server = await withTimeout(dev.gatt.connect(), 8000, "ble-connect");
  const service = await server.getPrimaryService(BLE_SERVICE);
  bleChar = await service.getCharacteristic(BLE_WRITE);
  bleDev = dev;
  dev.addEventListener("gattserverdisconnected", () => {
    if (bleDev !== dev) return;
    bleDev = null;
    bleChar = null;
    if (!hidDev || !hidDev.opened) {
      markLink(false);
      setStatus("蓝牙灯效断开了。");
    }
  });
  markLink(true);
  setStatus("已连上蓝牙灯效。");
  await pushAllLights();
  followTasks();
  return true;
}

async function connectBleGranted() {
  if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return false;
  const list = await navigator.bluetooth.getDevices();
  const dev = (list || []).find((d) => (d.name || "").indexOf("AI-KBD") === 0);
  if (!dev) return false;
  const server = await withTimeout(dev.gatt.connect(), 8000, "ble-connect");
  const service = await server.getPrimaryService(BLE_SERVICE);
  bleChar = await service.getCharacteristic(BLE_WRITE);
  bleDev = dev;
  dev.addEventListener("gattserverdisconnected", () => {
    if (bleDev !== dev) return;
    bleDev = null;
    bleChar = null;
    if (!hidDev || !hidDev.opened) {
      markLink(false);
      setStatus("蓝牙灯效断开了。");
    }
  });
  markLink(true);
  setStatus("已连上蓝牙灯效。");
  await pushAllLights();
  followTasks();
  return true;
}

async function connectKnown() {
  try {
    if (navigator.hid) {
      const already = await navigator.hid.getDevices();
      const prev = already.find((d) => (d.collections || []).some((c) => c.usagePage === 0xff00));
      if (prev) {
        try {
          await openDev(prev);
          return;
        } catch (err) {
          hidDev = null;
        }
      }
    }
    if (navigator.bluetooth) {
      try {
        if (await connectBleGranted()) return;
      } catch (err) {}
      try {
        if (await connectBle()) return;
      } catch (err) {
        /* 没有蓝牙灯，再试 USB */
      }
    }
    if (!navigator.hid) {
      setStatus("这个窗口连不上键盘。");
      return;
    }
    const list = await navigator.hid.requestDevice({
      filters: [{ usagePage: 0xff00, usage: 0x01 }]
    });
    if (list[0]) await openDev(list[0]);
    else setStatus("没有选中键盘。插上 USB，或让键盘停在蓝牙后再连接。");
  } catch (err) {
    setStatus("没有连上键盘。插上 USB，或让键盘停在蓝牙后再试。");
  }
}

UI_LAYERS.forEach((name) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = name;
  b.dataset.layer = name;
  b.onclick = () => {
    view = name;
    if (keySlot && keymap[view] && keymap[view][keySlot]) keyMod = keymap[view][keySlot].mod & 15;
    paint();
    followTasks();
  };
  $("layers").appendChild(b);
});

$("linkBtn").onclick = () => connectKnown();
$("refreshBtn").onclick = async () => {
  setStatus("正在读取用量。");
  if (window.aikbd && window.aikbd.refreshUsage) await window.aikbd.refreshUsage();
};

if (navigator.hid) {
  navigator.hid.addEventListener("disconnect", (ev) => {
    if (ev.device === hidDev) {
      hidDev = null;
      markLink(false);
      setStatus("键盘已拔出。");
    }
  });
}
if (window.aikbd) {
  window.aikbd.onUsage(applyUsage);
  window.aikbd.onHidAdded(() => { if (!hidDev) connectKnown(); });
}

const KEY_STORE = "aikbd-keys";
const KEY_SLOTS = ["K1", "K2", "K3", "down", "up"];
const SLOT_LABEL = { K1: "K1", K2: "K2", K3: "K3", up: "拨轮上", down: "拨轮下" };
const CODE_NAME = {
  0x1E: "1", 0x1F: "2", 0x20: "3", 0x21: "4", 0x22: "5", 0x23: "6", 0x24: "7", 0x25: "8", 0x26: "9", 0x27: "0",
  0x04: "A", 0x05: "B", 0x06: "C", 0x07: "D", 0x08: "E", 0x09: "F", 0x0A: "G", 0x0B: "H", 0x0C: "I", 0x0D: "J",
  0x0E: "K", 0x0F: "L", 0x10: "M", 0x11: "N", 0x12: "O", 0x13: "P", 0x14: "Q", 0x15: "R", 0x16: "S", 0x17: "T",
  0x18: "U", 0x19: "V", 0x1A: "W", 0x1B: "X", 0x1C: "Y", 0x1D: "Z",
  0x28: "Enter", 0x29: "Esc", 0x2A: "Bksp", 0x2B: "Tab", 0x2C: "Space",
  0x2D: "-", 0x2E: "=", 0x2F: "[", 0x30: "]", 0x31: "\\", 0x33: ";", 0x34: "'", 0x35: "`",
  0x36: ",", 0x37: ".", 0x38: "/", 0x39: "Caps",
  0x3A: "F1", 0x3B: "F2", 0x3C: "F3", 0x3D: "F4", 0x3E: "F5", 0x3F: "F6",
  0x40: "F7", 0x41: "F8", 0x42: "F9", 0x43: "F10", 0x44: "F11", 0x45: "F12",
  0x49: "Ins", 0x4A: "Home", 0x4B: "PgUp", 0x4C: "Del", 0x4D: "End", 0x4E: "PgDn",
  0x4F: "右", 0x50: "左", 0x51: "下", 0x52: "上",
  0xF0: "静音", 0xF1: "音量-", 0xF2: "音量+", 0xF3: "播放",
  0xF4: "上一曲", 0xF5: "下一曲", 0xF6: "停止", 0xF7: "语音"
};
const MAIN_ROWS = [
  [["Esc", 0x29], ["gap"], ["F1", 0x3A], ["F2", 0x3B], ["F3", 0x3C], ["F4", 0x3D], ["gap"], ["F5", 0x3E], ["F6", 0x3F], ["F7", 0x40], ["F8", 0x41], ["gap"], ["F9", 0x42], ["F10", 0x43], ["F11", 0x44], ["F12", 0x45]],
  [["`", 0x35], ["1", 0x1E], ["2", 0x1F], ["3", 0x20], ["4", 0x21], ["5", 0x22], ["6", 0x23], ["7", 0x24], ["8", 0x25], ["9", 0x26], ["0", 0x27], ["-", 0x2D], ["=", 0x2E], ["Bksp", 0x2A, "w3"]],
  [["Tab", 0x2B, "w2"], ["Q", 0x14], ["W", 0x1A], ["E", 0x08], ["R", 0x15], ["T", 0x17], ["Y", 0x1C], ["U", 0x18], ["I", 0x0C], ["O", 0x12], ["P", 0x13], ["[", 0x2F], ["]", 0x30], ["\\", 0x31, "w2"]],
  [["Caps", 0x39, "w2"], ["A", 0x04], ["S", 0x16], ["D", 0x07], ["F", 0x09], ["G", 0x0A], ["H", 0x0B], ["J", 0x0D], ["K", 0x0E], ["L", 0x0F], [";", 0x33], ["'", 0x34], ["Enter", 0x28, "w3"]],
  [["Shift", "mod", 0x02, "w3"], ["Z", 0x1D], ["X", 0x1B], ["C", 0x06], ["V", 0x19], ["B", 0x05], ["N", 0x11], ["M", 0x10], [",", 0x36], [".", 0x37], ["/", 0x38], ["Shift", "mod", 0x02, "w3"]],
  [["Ctrl", "mod", 0x01, "w2"], ["Win", "mod", 0x08, "w2"], ["Alt", "mod", 0x04, "w2"], ["Space", 0x2C, "space"], ["Alt", "mod", 0x04, "w2"], ["Ctrl", "mod", 0x01, "w2"]]
];
const NAV_ROWS = [
  [["Ins", 0x49], ["Home", 0x4A], ["PgUp", 0x4B]],
  [["Del", 0x4C], ["End", 0x4D], ["PgDn", 0x4E]],
  [],
  [["pad"], ["上", 0x52]],
  [["左", 0x50], ["下", 0x51], ["右", 0x4F]]
];
const MEDIA_ROWS = [
  [["静音", 0xF0, "w3"]],
  [["音量-", 0xF1, "w3"], ["音量+", 0xF2, "w3"]],
  [["播放", 0xF3, "w3"]],
  [["上一曲", 0xF4, "w3"], ["下一曲", 0xF5, "w3"]],
  [["停止", 0xF6, "w3"]],
  [["语音", 0xF7, "w3"]]
];
const EVENT_CODE = {
  Backquote: 0x35, Digit1: 0x1E, Digit2: 0x1F, Digit3: 0x20, Digit4: 0x21, Digit5: 0x22,
  Digit6: 0x23, Digit7: 0x24, Digit8: 0x25, Digit9: 0x26, Digit0: 0x27,
  Minus: 0x2D, Equal: 0x2E, Backspace: 0x2A, Tab: 0x2B, BracketLeft: 0x2F, BracketRight: 0x30,
  Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Enter: 0x28, Comma: 0x36, Period: 0x37,
  Slash: 0x38, Space: 0x2C, Escape: 0x29, CapsLock: 0x39,
  Insert: 0x49, Home: 0x4A, PageUp: 0x4B, Delete: 0x4C, End: 0x4D, PageDown: 0x4E,
  ArrowRight: 0x4F, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
  AudioVolumeDown: 0xF1, AudioVolumeUp: 0xF2
};
"abcdefghijklmnopqrstuvwxyz".split("").forEach((ch, i) => { EVENT_CODE["Key" + ch.toUpperCase()] = 0x04 + i; });
for (let i = 1; i <= 12; i++) EVENT_CODE["F" + i] = 0x39 + i;

let keyMod = 0;
let keySlot = "";
let keymap = loadKeymap();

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
  const steps = k && Array.isArray(k.steps) ? k.steps.filter((s) => s && s.code) : [];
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
  const out = {};
  UI_LAYERS.forEach((name) => { out[name] = blankKeys(); });
  try {
    const saved = JSON.parse(localStorage.getItem(KEY_STORE) || "{}");
    UI_LAYERS.forEach((name) => {
      const row = saved[name];
      if (!row) return;
      KEY_SLOTS.forEach((slot) => {
        const k = row[slot];
        if (!k || typeof k.code !== "number") return;
        out[name][slot] = { mod: k.mod & 255, code: k.code & 255 };
        if (Array.isArray(k.steps) && k.steps.length) {
          out[name][slot].steps = k.steps.map((s) => ({
            mod: (s.mod || 0) & 255,
            code: (s.code || 0) & 255,
            delay: Math.min(2500, Math.max(10, s.delay | 0 || 100))
          }));
        }
      });
    });
  } catch (err) {}
  if (!localStorage.getItem("aikbd-dial-dir")) {
    UI_LAYERS.forEach((name) => {
      const row = out[name];
      if (!row.down.mod && row.down.code === 0xF1 && !row.up.mod && row.up.code === 0xF2 && !row.down.steps && !row.up.steps) {
        row.down.code = 0xF2;
        row.up.code = 0xF1;
      }
    });
    localStorage.setItem(KEY_STORE, JSON.stringify(out));
    localStorage.setItem("aikbd-dial-dir", "1");
  }
  let lifted = false;
  UI_LAYERS.forEach((name) => {
    if (liftOldFactory(out[name]) || liftEscFactory(out[name])) lifted = true;
  });
  if (lifted) localStorage.setItem(KEY_STORE, JSON.stringify(out));
  return out;
}

function saveKeymap() {
  localStorage.setItem(KEY_STORE, JSON.stringify(keymap));
}

function keyLabel(mod, code) {
  if (!code) return "";
  const parts = [];
  if (mod & 0x08) parts.push("Win");
  if (mod & 0x04) parts.push("Alt");
  if (mod & 0x01) parts.push("Ctrl");
  if (mod & 0x02) parts.push("Shift");
  parts.push(CODE_NAME[code] || ("0x" + code.toString(16)));
  return parts.join("+");
}

let editTab = "single";
let macroPick = 0;

function slotText(slot) {
  const k = keymap[view][slot];
  if (k.steps && k.steps.length > 1) {
    return k.steps.map((s) => (s.code ? keyLabel(s.mod, s.code) : "空")).join(" → ");
  }
  if (!k.code) return slot === "K1" ? "语音" : "无";
  return keyLabel(k.mod, k.code);
}

function macroSteps(slot) {
  const k = keymap[view][slot];
  if (!Array.isArray(k.steps) || !k.steps.length) {
    k.steps = [{ mod: k.mod || 0, code: k.code || 0, delay: 100 }];
  }
  return k.steps;
}

function packKeys(name) {
  const b = new Uint8Array(HID_REPORT_LEN);
  const keys = keymap[name];
  b[0] = 0xBC;
  b[1] = 1;
  b[2] = UI_LAYERS.indexOf(name);
  KEY_SLOTS.forEach((slot, i) => {
    b[3 + i * 2] = keys[slot].mod & 255;
    b[4 + i * 2] = keys[slot].code & 255;
  });
  let sum = 0;
  for (let i = 0; i < 13; i++) sum ^= b[i];
  b[13] = sum & 255;
  return b;
}

async function pushKeys(name) {
  if (!hidDev || !hidDev.opened) return false;
  return runHid(async () => {
    const reportId = featureReportId(hidDev);
    const pkt = packKeys(name);
    try {
      await withTimeout(hidDev.sendFeatureReport(reportId, pkt), HID_TIMEOUT_MS, "send-timeout");
      return true;
    } catch (err) {
      setStatus("键值没有写到键盘。确认已经插上 USB。");
      return false;
    }
  });
}

async function pushAllKeys() {
  for (const name of UI_LAYERS) {
    const ok = await pushKeys(name);
    if (!ok) return;
  }
  if (hidDev && hidDev.opened) setStatus("键值已写到键盘。");
}

function xor13(buf) {
  let sum = 0;
  for (let i = 0; i < 13; i++) sum ^= buf[i];
  return sum & 255;
}

async function pullKeys(name) {
  if (!hidDev || !hidDev.opened) return null;
  const layer = UI_LAYERS.indexOf(name);
  return runHid(async () => {
    const reportId = featureReportId(hidDev);
    const ask = new Uint8Array(HID_REPORT_LEN);
    ask[0] = 0xBC;
    ask[1] = 0;
    ask[2] = layer;
    ask[13] = xor13(ask);
    try {
      await withTimeout(hidDev.sendFeatureReport(reportId, ask), HID_TIMEOUT_MS, "send-timeout");
      const view = await withTimeout(hidDev.receiveFeatureReport(reportId), HID_TIMEOUT_MS, "read-timeout");
      let p = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      if (p[0] === 0x01 && p[1] === 0xBC) p = p.subarray(1);
      if (p[0] !== 0xBC || p[1] !== 1 || p[2] !== layer || xor13(p) !== p[13]) return null;
      const row = {};
      KEY_SLOTS.forEach((slot, i) => {
        row[slot] = { mod: p[3 + i * 2] & 255, code: p[4 + i * 2] & 255 };
      });
      return row;
    } catch (err) {
      return null;
    }
  });
}

async function pullAllKeys() {
  const next = {};
  const lifted = [];
  for (const name of UI_LAYERS) {
    const row = await pullKeys(name);
    if (!row) {
      setStatus("没有从键盘读到键值。");
      return false;
    }
    if (liftOldFactory(row) || liftEscFactory(row)) lifted.push(name);
    next[name] = row;
  }
  UI_LAYERS.forEach((name) => { keymap[name] = next[name]; });
  saveKeymap();
  paint();
  for (const name of lifted) await pushKeys(name);
  setStatus("已从键盘读入键值。");
  return true;
}

const FX_ID = { solid: 1, breathe: 2, rainbow: 3, marquee: 4 };
let lightTimer = 0;

function packLight(name) {
  const b = new Uint8Array(HID_REPORT_LEN);
  const meta = lights[name] || blankLight();
  const off = meta.mode === "off";
  const lit = off ? null : deviceLeaf(name, meta);
  b[0] = 0xBD;
  b[1] = 1;
  b[2] = UI_LAYERS.indexOf(name);
  b[3] = off ? 0 : (FX_ID[lit.effect] || 1);
  b[4] = off ? 0 : (lit.r & 255);
  b[5] = off ? 0 : (lit.g & 255);
  b[6] = off ? 0 : (lit.b & 255);
  b[7] = off ? 0 : clampBright(lit.brightness);
  b[8] = off ? 0 : clampTenths(lit.speed);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum ^= b[i];
  b[9] = sum & 255;
  return b;
}

const BLE_SERVICE = 0xae30;
const BLE_WRITE = 0xae01;
let bleDev = null;
let bleChar = null;

async function pushLight(name) {
  if (!name) return false;
  const pkt = packLight(name);
  const sig = lightSig(name);
  if (hidDev && hidDev.opened) {
    return runHid(async () => {
      try {
        await withTimeout(hidDev.sendFeatureReport(featureReportId(hidDev), pkt), HID_TIMEOUT_MS, "send-timeout");
        if (lightSig(name) === sig) sentLightSig[name] = sig;
        return true;
      } catch (err) {
        setStatus("灯效没有写到键盘。确认已经插上 USB。");
        return false;
      }
    });
  }
  if (bleChar) {
    /* 默认蓝牙一次最多 20 字节。灯效只有前 10 字节，整包 63 字节会被丢掉，灯就停在绿色。 */
    const bytes = pkt.slice(0, 10);
    try {
      if (bleChar.writeValueWithoutResponse) await bleChar.writeValueWithoutResponse(bytes);
      else await bleChar.writeValue(bytes);
      if (lightSig(name) === sig) sentLightSig[name] = sig;
      return true;
    } catch (err) {
      try {
        await bleChar.writeValue(bytes);
        if (lightSig(name) === sig) sentLightSig[name] = sig;
        return true;
      } catch (err2) {
        bleChar = null;
        bleDev = null;
        markLink(false);
        return false;
      }
    }
  }
  return false;
}

async function pushAllLights() {
  for (const name of UI_LAYERS) {
    const ok = await pushLight(name);
    if (!ok) return;
  }
}

function scheduleLightPush() {
  clearTimeout(lightTimer);
  lightTimer = setTimeout(() => { pushLight(view); }, 200);
}

function paintKeys() {
  const board = $("board");
  if (!board) return;
  board.querySelectorAll(".hot").forEach((b) => {
    const slot = b.dataset.slot;
    const on = slot === "dial" ? (keySlot === "up" || keySlot === "down") : slot === keySlot;
    b.classList.toggle("arm", on);
  });
  $("valK1").textContent = slotText("K1");
  $("valK2").textContent = slotText("K2");
  $("valK3").textContent = slotText("K3");
  $("valUp").textContent = slotText("up");
  $("valDown").textContent = slotText("down");
  document.querySelectorAll("#tabs button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === editTab);
  });
  $("keyBoard").hidden = editTab === "light";
  $("lightPanel").classList.toggle("show", editTab === "light");
  $("macroPanel").classList.toggle("show", editTab === "macro");
  const hint = $("keyHint");
  hint.hidden = editTab === "light";
  const name = keySlot ? SLOT_LABEL[keySlot] : "";
  if (editTab === "light") {
    hint.hidden = true;
  } else if (editTab === "macro") {
    hint.hidden = false;
    hint.textContent = !keySlot
      ? "点左侧 K1、K2、K3，再在宏框里增删按键。"
      : (keySlot === "up" || keySlot === "down")
        ? "拨轮不能设宏。"
        : "正在设置 " + name + " 的宏。点键位写入当前这一步。";
  } else if (editTab === "combo") {
    hint.textContent = keySlot
      ? "正在设置 " + name + " 为组合键。先点 Ctrl、Shift、Alt、Win，再点普通键。"
      : "点左侧按键或拨轮，再点修饰键和普通键。";
  } else if (keySlot === "K1" && !keymap[view].K1.code) {
    hint.textContent = "正在设置 K1 为单键。现在只开关麦克风。点普通键或右侧媒体键后，按下时仍开关麦克风，并同时发出那个键。";
  } else if (keySlot) {
    hint.textContent = "正在设置 " + name + " 为单键。可点普通键或右侧媒体键。";
  } else {
    hint.textContent = "点左侧 K1、K2、K3 或拨轮，再点下面的单键。";
  }
  const cur = keySlot ? keymap[view][keySlot] : null;
  const step = editTab === "macro" && cur && cur.steps ? cur.steps[macroPick] : null;
  const showMod = editTab === "combo" || editTab === "macro";
  document.querySelectorAll("#keyBoard .keycap").forEach((b) => {
    if (b.dataset.mod) {
      b.classList.toggle("dim", !showMod);
      b.classList.toggle("picked", showMod && !!(keyMod & Number(b.dataset.mod)));
      return;
    }
    if (!b.dataset.code) return;
    const code = Number(b.dataset.code);
    const match = step
      ? step.code === code && (step.mod & 15) === (keyMod & 15)
      : !!(cur && cur.code === code && (editTab === "single" ? !cur.mod : (cur.mod & 15) === (keyMod & 15)));
    b.classList.toggle("picked", editTab !== "light" && match);
  });
  paintMacro();
  paintLight();
}

function syncFirst(slot) {
  const k = keymap[view][slot];
  const first = k.steps && k.steps[0];
  if (!first) return;
  k.mod = first.mod & 255;
  k.code = first.code & 255;
}

function macroStepName(step, i) {
  const name = step && step.code ? keyLabel(step.mod, step.code) : "未设置";
  return "第" + (i + 1) + "键 " + name;
}

function paintMacro() {
  const box = $("macroList");
  if (!box) return;
  box.textContent = "";
  const slotBtn = $("macroSlot");
  if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") {
    if (slotBtn) slotBtn.textContent = "第1键 未设置";
    return;
  }
  const steps = macroSteps(keySlot);
  if (macroPick >= steps.length) macroPick = steps.length - 1;
  if (macroPick < 0) macroPick = 0;
  let row = null;
  steps.forEach((s, i) => {
    if (i % 3 === 0) {
      row = document.createElement("div");
      row.className = "macro-row";
      box.appendChild(row);
    }
    const node = document.createElement("div");
    node.className = "macro-node";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "macro-slot" + (i === macroPick ? " on" : "");
    b.textContent = macroStepName(s, i);
    b.onclick = () => {
      macroPick = i;
      keyMod = s.mod & 15;
      paintKeys();
    };
    node.appendChild(b);
    row.appendChild(node);
    if (i < steps.length - 1 && i % 3 !== 2) {
      const bridge = document.createElement("span");
      bridge.className = "macro-bridge";
      const left = document.createElement("i");
      const label = document.createElement("span");
      label.textContent = (s.delay || 100) + "ms";
      const right = document.createElement("i");
      bridge.appendChild(left);
      bridge.appendChild(label);
      bridge.appendChild(right);
      row.appendChild(bridge);
    }
  });
  const cur = steps[macroPick];
  if (slotBtn) slotBtn.textContent = macroStepName(cur, macroPick);
  const delay = $("macroDelay");
  if (cur && delay && document.activeElement !== delay) delay.value = String(cur.delay || 100);
}

function assignKey(mod, code) {
  if (editTab === "light") return;
  if (!keySlot) {
    $("keyHint").textContent = "先点左边的 K1、K2、K3 或拨轮。";
    return;
  }
  if (editTab === "macro" && (keySlot === "up" || keySlot === "down")) {
    $("keyHint").textContent = "拨轮不能设宏。";
    return;
  }
  const useMod = editTab === "single" || code >= 0xF0 ? 0 : (mod & 255);
  const k = keymap[view][keySlot];
  if (editTab === "macro") {
    const steps = macroSteps(keySlot);
    const step = steps[macroPick] || steps[0];
    step.mod = useMod;
    step.code = code & 255;
    syncFirst(keySlot);
  } else {
    k.mod = useMod;
    k.code = code & 255;
    delete k.steps;
  }
  keyMod = useMod & 15;
  saveKeymap();
  paintKeys();
  pushKeys(view);
}

function selectSlot(slot) {
  if (slot === "dial") keySlot = keySlot === "up" ? "down" : "up";
  else keySlot = slot;
  if (editTab === "macro" && (keySlot === "up" || keySlot === "down")) {
    editTab = "single";
  }
  macroPick = 0;
  if (keySlot && keymap[view][keySlot]) keyMod = keymap[view][keySlot].mod & 15;
  paintKeys();
}

function addKeyRows(host, rows) {
  rows.forEach((row) => {
    const line = document.createElement("div");
    line.className = "krow";
    row.forEach((spec) => {
      if (spec[0] === "gap") {
        const gap = document.createElement("i");
        gap.className = "gap";
        line.appendChild(gap);
        return;
      }
      if (spec[0] === "pad") {
        const pad = document.createElement("span");
        pad.className = "keycap";
        pad.setAttribute("aria-hidden", "true");
        line.appendChild(pad);
        return;
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "keycap";
      b.textContent = spec[0];
      if (spec[1] === "mod") {
        b.dataset.mod = String(spec[2]);
        if (spec[3]) b.classList.add(spec[3]);
        b.onclick = () => {
          if (editTab !== "combo" && editTab !== "macro") {
            $("keyHint").textContent = "单键不用修饰键，请切到组合键。";
            return;
          }
          keyMod ^= Number(spec[2]);
          if (editTab === "macro" && keySlot && keySlot !== "up" && keySlot !== "down") {
            const steps = macroSteps(keySlot);
            if (steps[macroPick]) steps[macroPick].mod = keyMod & 15;
            syncFirst(keySlot);
            saveKeymap();
          }
          paintKeys();
        };
      } else {
        b.dataset.code = String(spec[1]);
        if (spec[2]) b.classList.add(spec[2]);
        b.onclick = () => assignKey(spec[1] >= 0xF0 ? 0 : keyMod, spec[1]);
      }
      line.appendChild(b);
    });
    host.appendChild(line);
  });
}

addKeyRows($("mainKeys"), MAIN_ROWS);
addKeyRows($("navKeys"), NAV_ROWS);
const mediaTag = document.createElement("div");
mediaTag.className = "tag";
mediaTag.textContent = "媒体";
$("mediaKeys").appendChild(mediaTag);
addKeyRows($("mediaKeys"), MEDIA_ROWS);
$("clearKey").onclick = () => assignKey(0, 0);

document.querySelectorAll("#tabs button").forEach((b) => {
  b.onclick = () => {
    if (b.dataset.tab === "macro" && (keySlot === "up" || keySlot === "down")) {
      editTab = "single";
      $("keyHint").textContent = "拨轮不能设宏。";
      paintKeys();
      return;
    }
    editTab = b.dataset.tab;
    if (editTab === "single") keyMod = 0;
    if (editTab === "macro") macroPick = 0;
    paintKeys();
    followTasks();
  };
});

$("macroAdd").onclick = () => {
  if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") return;
  const steps = macroSteps(keySlot);
  steps.splice(macroPick + 1, 0, { mod: 0, code: 0, delay: 100 });
  macroPick += 1;
  saveKeymap();
  paintKeys();
};
$("macroDel").onclick = () => {
  if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") return;
  const steps = macroSteps(keySlot);
  if (steps.length < 2) return;
  steps.splice(macroPick, 1);
  if (macroPick >= steps.length) macroPick = steps.length - 1;
  syncFirst(keySlot);
  saveKeymap();
  paintKeys();
  pushKeys(view);
};
$("macroDelay").onchange = () => {
  if (editTab !== "macro" || !keySlot || keySlot === "up" || keySlot === "down") return;
  const steps = macroSteps(keySlot);
  const step = steps[macroPick];
  if (!step) return;
  let delay = Number($("macroDelay").value) || 100;
  if (delay < 10) delay = 10;
  if (delay > 2500) delay = 2500;
  step.delay = delay;
  saveKeymap();
  paintKeys();
};
const LIGHT_STORE = "aikbd-light";
const LIGHT_FX = ["solid", "breathe", "marquee", "rainbow"];
const LIGHT_EVENTS = ["idle", "busy", "done"];
const TASK_LAYERS = ["Claude", "Codex", "Cursor"];
const TASK_IDLE = 0;
const TASK_BUSY = 1;
const TASK_DONE = 2;
const EVENT_DEFAULTS = {
  idle: { effect: "solid", r: 0, g: 255, b: 0, brightness: 4, speed: 25 },
  busy: { effect: "solid", r: 255, g: 200, b: 0, brightness: 4, speed: 25 },
  done: { effect: "solid", r: 0, g: 0, b: 255, brightness: 4, speed: 25 }
};
let lights = {};
let paletteKey = "";
let taskPhase = { Claude: TASK_IDLE, Codex: TASK_IDLE, Cursor: TASK_IDLE };
let sentLightSig = {};

function clampByte(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.min(255, Math.max(0, Math.round(v)));
}
function clampBright(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 60;
  return Math.min(100, Math.max(0, Math.round(v)));
}
function clampTenths(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 25;
  return Math.min(50, Math.max(0, Math.round(v)));
}
function lightLeaf(src) {
  const out = { effect: "solid", r: 0, g: 255, b: 0, brightness: 4, speed: 25 };
  if (src && LIGHT_FX.indexOf(src.effect) >= 0) out.effect = src.effect;
  if (src) {
    if (typeof src.r === "number") out.r = clampByte(src.r);
    if (typeof src.g === "number") out.g = clampByte(src.g);
    if (typeof src.b === "number") out.b = clampByte(src.b);
    if (typeof src.brightness === "number") out.brightness = clampBright(src.brightness);
    if (typeof src.speed === "number") out.speed = clampTenths(src.speed);
  }
  return out;
}
function isStockGreen(leaf) {
  return leaf && leaf.effect === "solid" && leaf.r === 0 && leaf.g === 255 && leaf.b === 0 &&
    leaf.brightness === 100 && leaf.speed === 25;
}
function blankLight(src) {
  const base = lightLeaf(src && src.regular ? src.regular : src);
  const events = {};
  LIGHT_EVENTS.forEach((ev) => {
    const saved = src && src.events ? src.events[ev] : null;
    events[ev] = lightLeaf(saved || EVENT_DEFAULTS[ev]);
  });
  if (isStockGreen(events.idle) && isStockGreen(events.busy) && isStockGreen(events.done)) {
    events.busy = lightLeaf(EVENT_DEFAULTS.busy);
    events.done = lightLeaf(EVENT_DEFAULTS.done);
  }
  let mode = "regular";
  if (src && src.mode === "event") mode = "event";
  if (src && src.mode === "off") mode = "off";
  let event = "idle";
  if (src && LIGHT_EVENTS.indexOf(src.event) >= 0) event = src.event;
  return { mode: mode, event: event, regular: base, events: events };
}
function phaseEvent(name) {
  const phase = taskPhase[name] | 0;
  if (phase === TASK_BUSY) return "busy";
  if (phase === TASK_DONE) return "done";
  return "idle";
}
function deviceLeaf(name, meta) {
  if (!meta || meta.mode === "off") return null;
  if (meta.mode !== "event") return meta.regular;
  const ev = TASK_LAYERS.indexOf(name) >= 0 ? phaseEvent(name) : (meta.event || "idle");
  return meta.events[ev] || meta.events.idle;
}
function lightSig(name) {
  const meta = lights[name];
  if (!meta || meta.mode === "off") return name + ":off";
  const leaf = deviceLeaf(name, meta);
  if (!leaf) return name + ":off";
  return [name, meta.mode, leaf.effect, leaf.r, leaf.g, leaf.b, leaf.brightness, leaf.speed].join(",");
}
function followTasks() {
  const names = [];
  TASK_LAYERS.forEach((name) => {
    const meta = lights[name];
    if (!meta || meta.mode !== "event") return;
    if (sentLightSig[name] !== lightSig(name)) names.push(name);
  });
  if (TASK_LAYERS.indexOf(view) < 0 && lights[view] && lights[view].mode === "event" && sentLightSig[view] !== lightSig(view)) {
    names.push(view);
  }
  names.forEach((name) => { pushLight(name); });
}
function applyTask(task) {
  if (!task) return;
  TASK_LAYERS.forEach((name) => {
    const v = task[name] | 0;
    taskPhase[name] = (v === TASK_BUSY || v === TASK_DONE) ? v : TASK_IDLE;
  });
  followTasks();
}
function loadLights() {
  lights = {};
  try {
    const saved = JSON.parse(localStorage.getItem(LIGHT_STORE) || "{}");
    UI_LAYERS.forEach((name) => { lights[name] = blankLight(saved[name]); });
  } catch (err) {
    UI_LAYERS.forEach((name) => { lights[name] = blankLight(); });
  }
}
function saveLights() {
  localStorage.setItem(LIGHT_STORE, JSON.stringify(lights));
}
function currentLight() {
  if (!lights[view]) lights[view] = blankLight();
  return lights[view];
}
function activeLeaf(meta) {
  if (meta.mode === "event") return meta.events[meta.event] || meta.events.idle;
  return meta.regular;
}
function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = 0;
  let g = 0;
  let b = 0;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}
function drawPalette(force) {
  const canvas = $("lightPalette");
  if (!canvas) return;
  const wrap = canvas.parentElement;
  const w = Math.max(160, wrap.clientWidth || 360);
  const h = Math.max(120, wrap.clientHeight || 220);
  const key = w + "x" + h;
  if (!force && key === paletteKey && canvas.width === w && canvas.height === h) return;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hue = x / Math.max(1, w - 1);
      const val = 1 - y / Math.max(1, h - 1);
      const rgb = hsvToRgb(hue, 1, val);
      const i = (y * w + x) * 4;
      img.data[i] = rgb[0];
      img.data[i + 1] = rgb[1];
      img.data[i + 2] = rgb[2];
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  paletteKey = key;
}
function paintLight() {
  const meta = currentLight();
  const lit = activeLeaf(meta);
  const eventOn = meta.mode === "event";
  const editOn = meta.mode !== "off";
  document.querySelectorAll("#lightModes button").forEach((b) => {
    b.classList.toggle("on", b.dataset.mode === meta.mode);
  });
  document.querySelectorAll("#lightEvents button").forEach((b) => {
    b.classList.toggle("on", eventOn && b.dataset.event === meta.event);
    b.disabled = !eventOn;
  });
  const note = $("lightNote");
  if (note) {
    note.textContent = TASK_LAYERS.indexOf(view) >= 0
      ? "跟随本机 " + view + " 的任务。无任务、任务中、任务结束可以分开设置。默认是常亮绿、黄、蓝。"
      : "事件灯效跟随 Claude、Codex、Cursor。这一层显示你正在看的这一组。";
  }
  document.querySelectorAll("#lightFx button").forEach((b) => {
    b.classList.toggle("on", editOn && b.dataset.fx === lit.effect);
    b.disabled = !editOn;
  });
  $("lightPaletteWrap").classList.toggle("is-disabled", !editOn);
  $("lightBrightRow").classList.toggle("is-disabled", !editOn);
  $("lightBright").disabled = !editOn;
  const speedOn = editOn && lit.effect !== "solid";
  $("lightSpeedRow").classList.toggle("is-disabled", !speedOn);
  $("lightSpeed").disabled = !speedOn;
  const k = lit.brightness / 100;
  $("lightSwatch").style.background = meta.mode === "off"
    ? "#3a3a3c"
    : "rgb(" + Math.round(lit.r * k) + "," + Math.round(lit.g * k) + "," + Math.round(lit.b * k) + ")";
  [["lightR", "r"], ["lightG", "g"], ["lightB", "b"]].forEach((pair) => {
    const el = $(pair[0]);
    el.disabled = !editOn;
    if (document.activeElement !== el) el.value = String(lit[pair[1]]);
  });
  if (document.activeElement !== $("lightBright")) $("lightBright").value = String(lit.brightness);
  $("lightBrightVal").textContent = lit.brightness + "%";
  if (document.activeElement !== $("lightSpeed")) $("lightSpeed").value = (lit.speed / 10).toFixed(1);
  $("lightSpeedVal").textContent = (lit.speed / 10).toFixed(1) + "s";
  if (editTab === "light") requestAnimationFrame(() => drawPalette(false));
}
function writeLeaf(patch) {
  const meta = currentLight();
  const leaf = activeLeaf(meta);
  Object.assign(leaf, patch);
  saveLights();
  paintLight();
  scheduleLightPush();
}

document.querySelectorAll("#lightModes button").forEach((b) => {
  b.onclick = () => {
    currentLight().mode = b.dataset.mode;
    saveLights();
    paintLight();
    scheduleLightPush();
  };
});
document.querySelectorAll("#lightEvents button").forEach((b) => {
  b.onclick = () => {
    if (b.disabled) return;
    const meta = currentLight();
    meta.mode = "event";
    meta.event = b.dataset.event;
    saveLights();
    paintLight();
    scheduleLightPush();
  };
});
document.querySelectorAll("#lightFx button").forEach((b) => {
  b.onclick = () => {
    if (b.disabled) return;
    writeLeaf({ effect: b.dataset.fx });
  };
});
$("lightPalette").onclick = (ev) => {
  if (currentLight().mode === "off") return;
  const canvas = $("lightPalette");
  const rect = canvas.getBoundingClientRect();
  const x = Math.min(canvas.width - 1, Math.max(0, Math.round((ev.clientX - rect.left) * (canvas.width / rect.width))));
  const y = Math.min(canvas.height - 1, Math.max(0, Math.round((ev.clientY - rect.top) * (canvas.height / rect.height))));
  const pix = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  writeLeaf({ r: pix[0], g: pix[1], b: pix[2] });
};
["lightR", "lightG", "lightB"].forEach((id) => {
  $(id).onchange = () => {
    if ($(id).disabled) return;
    writeLeaf({
      r: clampByte($("lightR").value),
      g: clampByte($("lightG").value),
      b: clampByte($("lightB").value)
    });
  };
});
$("lightBright").oninput = () => {
  if ($("lightBright").disabled) return;
  writeLeaf({ brightness: clampBright($("lightBright").value) });
};
$("lightSpeed").oninput = () => {
  if ($("lightSpeed").disabled) return;
  writeLeaf({ speed: clampTenths(Math.round(Number($("lightSpeed").value) * 10)) });
};

document.querySelectorAll("#board .hot").forEach((b) => {
  b.onclick = () => selectSlot(b.dataset.slot);
});

window.addEventListener("keydown", (ev) => {
  if (!keySlot) return;
  const tag = ev.target && ev.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  const code = EVENT_CODE[ev.code];
  if (!code) return;
  ev.preventDefault();
  let mod = 0;
  if (ev.ctrlKey) mod |= 0x01;
  if (ev.shiftKey) mod |= 0x02;
  if (ev.altKey) mod |= 0x04;
  if (ev.metaKey) mod |= 0x08;
  assignKey(mod, code);
});

loadLights();
paint();
setStatus("正在查找键盘。");
connectKnown();
if (window.aikbd && window.aikbd.onTask) window.aikbd.onTask(applyTask);
