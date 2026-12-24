const fs = require("fs");
const path = require("path");
const https = require("https");
const osHomedir = require("os");
const { execFileSync } = require("child_process");

const CURSOR_CLIENT = "KbZUR41cY7W6zRSdpSUJ7I7mLYBKOCmB";
const CODEX_CLIENT = "app_EMoamEEZ73f0CkXaXp7hrann";

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function ymd(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function remain(used) {
  if (typeof used !== "number" || !Number.isFinite(used)) return null;
  return Math.max(0, Math.min(100, Math.round(100 - used)));
}

function readJson(file) {
  try {
    let text = fs.readFileSync(file, "utf8");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

function writeJson(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    return true;
  } catch (err) {
    return false;
  }
}

function finishHttp(status, text, error) {
  let json = null;
  try { json = JSON.parse(text); } catch (err) { json = null; }
  return { status: status || 0, json, text: text || "", error: error || "" };
}

function nodeRequest(url, opts) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const body = opts.body || null;
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: opts.method || "GET",
      headers: opts.headers || {},
      timeout: 20000
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve(finishHttp(res.statusCode, Buffer.concat(chunks).toString("utf8"))));
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(finishHttp(0, "", "超时"));
    });
    req.on("error", (err) => resolve(finishHttp(0, "", (err && err.code) || "连不上")));
    if (body) req.write(body);
    req.end();
  });
}

function browserRequest(url, opts) {
  return new Promise((resolve) => {
    let net;
    try { net = require("electron").net; } catch (err) { net = null; }
    if (!net || !net.request) {
      resolve(finishHttp(0, "", "没有浏览器网络"));
      return;
    }
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const req = net.request({
      url,
      method: opts.method || "GET",
      redirect: "follow"
    });
    const headers = opts.headers || {};
    Object.keys(headers).forEach((key) => {
      if (String(key).toLowerCase() === "content-length") return;
      req.setHeader(key, headers[key]);
    });
    const timer = setTimeout(() => {
      try { req.abort(); } catch (err) {}
      done(finishHttp(0, "", "超时"));
    }, 20000);
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(Buffer.from(c)));
      res.on("end", () => {
        clearTimeout(timer);
        done(finishHttp(res.statusCode, Buffer.concat(chunks).toString("utf8")));
      });
      res.on("error", (err) => {
        clearTimeout(timer);
        done(finishHttp(0, "", (err && err.message) || "连不上"));
      });
    });
    req.on("error", (err) => {
      clearTimeout(timer);
      const msg = (err && (err.code || err.message)) || "连不上";
      done(finishHttp(0, "", String(msg).replace(/^net::/, "")));
    });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function request(url, opts) {
  if (process.versions && process.versions.electron) return browserRequest(url, opts || {});
  return nodeRequest(url, opts || {});
}

function jwtExp(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(Buffer.from(part, "base64").toString("utf8"));
    return json.exp || 0;
  } catch (err) {
    return 0;
  }
}

function jwtClaim(token, pathKeys) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    let json = JSON.parse(Buffer.from(part, "base64").toString("utf8"));
    for (const key of pathKeys) {
      json = json && json[key];
    }
    return json || "";
  } catch (err) {
    return "";
  }
}

function textAfterKey(buf, key) {
  const at = buf.indexOf(Buffer.from(key));
  if (at < 0) return "";
  let i = at + key.length;
  const limit = Math.min(buf.length, i + 80);
  while (i < limit && (buf[i] < 0x21 || buf[i] > 0x7e)) i++;
  let end = i;
  const cap = Math.min(buf.length, i + 4000);
  while (end < cap && buf[end] >= 0x21 && buf[end] <= 0x7e) end++;
  return buf.subarray(i, end).toString("utf8");
}

function home() {
  return process.env.USERPROFILE || process.env.HOME || osHomedir.homedir();
}

function cursorDb() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  const candidates = [
    path.join(appData, "Cursor", "User", "globalStorage", "state.vscdb"),
    path.join(local, "Cursor", "User", "globalStorage", "state.vscdb"),
    path.join(h, "Library", "Application Support", "Cursor", "User", "globalStorage", "state.vscdb"),
    path.join(h, ".config", "Cursor", "User", "globalStorage", "state.vscdb")
  ];
  return candidates.find((p) => fs.existsSync(p)) || "";
}

function sqliteBin() {
  const win = process.platform === "win32";
  const name = win ? "sqlite3.exe" : "sqlite3";
  const cands = [];
  if (process.resourcesPath) {
    cands.push(path.join(process.resourcesPath, name));
  }
  cands.push(path.join(__dirname, "vendor", name));
  try {
    cands.push(path.join(path.dirname(process.execPath || ""), name));
  } catch (err) {}
  for (const p of cands) {
    if (p && fs.existsSync(p)) return p;
  }
  /* Linux/mac：用系统 sqlite3；Windows 打包应自带 sqlite3.exe */
  return win ? "" : "sqlite3";
}

function normalizeSqliteOut(out) {
  return String(out || "").replace(/^\uFEFF/, "").trim();
}

function sqliteItemValueViaCli(dbPath, key) {
  const bin = sqliteBin();
  if (!bin) return "";
  const safeKey = String(key).replace(/'/g, "''");
  const sql = "SELECT value FROM ItemTable WHERE key='" + safeKey + "';";
  const opts = {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    timeout: 20000,
    windowsHide: true
  };
  try {
    return normalizeSqliteOut(execFileSync(bin, ["-readonly", dbPath, sql], opts));
  } catch (err) {
    try {
      return normalizeSqliteOut(execFileSync(bin, [dbPath, sql], opts));
    } catch (err2) {
      return "";
    }
  }
}

function sqliteItemValueViaPython(dbPath, key) {
  const py = process.platform === "win32" ? "python" : "python3";
  const script =
    "import sqlite3,sys\n" +
    "con=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True)\n" +
    "row=con.execute('SELECT value FROM ItemTable WHERE key=?',(sys.argv[2],)).fetchone()\n" +
    "sys.stdout.write(row[0] if row and row[0] is not None else '')\n";
  try {
    return normalizeSqliteOut(execFileSync(py, ["-c", script, dbPath, key], {
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      timeout: 20000,
      windowsHide: true
    }));
  } catch (err) {
    if (process.platform === "win32") {
      try {
        return normalizeSqliteOut(execFileSync("py", ["-3", "-c", script, dbPath, key], {
          encoding: "utf8",
          maxBuffer: 4 * 1024 * 1024,
          timeout: 20000,
          windowsHide: true
        }));
      } catch (err2) {
        return "";
      }
    }
    return "";
  }
}

function sqliteItemValue(dbPath, key) {
  return sqliteItemValueViaCli(dbPath, key) || sqliteItemValueViaPython(dbPath, key);
}

/* 旧逻辑：整文件扫描。仅小库回退，大库（数 GB）会失败/假「未登录」 */
function cursorTokenFromScan(dbPath) {
  let st;
  try {
    st = fs.statSync(dbPath);
  } catch (err) {
    return { access: "", refresh: "" };
  }
  if (!st || st.size > 80 * 1024 * 1024) {
    return { access: "", refresh: "" };
  }
  let buf;
  try {
    buf = fs.readFileSync(dbPath);
  } catch (err) {
    return { access: "", refresh: "" };
  }
  return {
    access: textAfterKey(buf, "cursorAuth/accessToken"),
    refresh: textAfterKey(buf, "cursorAuth/refreshToken")
  };
}

async function cursorToken(dbPath) {
  let access = sqliteItemValue(dbPath, "cursorAuth/accessToken");
  let refresh = sqliteItemValue(dbPath, "cursorAuth/refreshToken");
  if (!access && !refresh) {
    const scanned = cursorTokenFromScan(dbPath);
    access = scanned.access;
    refresh = scanned.refresh;
  }
  const exp = jwtExp(access);
  const stale = !access || (exp && exp * 1000 < Date.now() + 60000);
  if (stale && refresh && refresh.length > 20) {
    const body = JSON.stringify({
      grant_type: "refresh_token",
      client_id: CURSOR_CLIENT,
      refresh_token: refresh
    });
    const res = await request("https://api2.cursor.sh/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      body
    });
    if (res.json && res.json.access_token && !res.json.shouldLogout) access = res.json.access_token;
  }
  return access && access.startsWith("eyJ") ? access : "";
}

async function readCursor() {
  const db = cursorDb();
  if (!db) return { error: "没找到 Cursor" };
  if (!sqliteBin() && process.platform === "win32") {
    return { error: "缺少 sqlite3，无法读取 Cursor 登录" };
  }
  const token = await cursorToken(db);
  if (!token) return { error: "Cursor 未登录" };
  const res = await request("https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
      "Content-Length": 2
    },
    body: "{}"
  });
  const plan = res.json && res.json.planUsage;
  if (!plan) {
    if (res.status === 401 || res.status === 403) return { error: "Cursor 登录已过期" };
    return { error: "Cursor 用量没读到" };
  }
  let used = plan.totalPercentUsed;
  if (typeof used !== "number" && plan.limit) {
    used = ((plan.limit - (plan.remaining || 0)) / plan.limit) * 100;
  }
  const tokens = remain(used);
  const reset = ymd(Number(res.json.billingCycleEnd));
  if (tokens === null || !reset) return { error: "Cursor 用量没读到" };
  return { tokens, reset };
}

function claudeDesktopDirs() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  const dirs = [
    path.join(appData, "Claude"),
    path.join(h, ".config", "Claude"),
    path.join(h, "Library", "Application Support", "Claude"),
    path.join(local, "Claude"),
    path.join(local, "Claude-Data")
  ];
  /* MSIX 商店版会虚拟化到 Packages\...\LocalCache\Roaming\Claude */
  const pkg = path.join(local, "Packages");
  try {
    fs.readdirSync(pkg).forEach((name) => {
      if (!/^Claude/i.test(name) && !/^Anthropic/i.test(name)) return;
      dirs.push(path.join(pkg, name, "LocalCache", "Roaming", "Claude"));
      dirs.push(path.join(pkg, name, "LocalCache", "Roaming", "Claude-3p"));
    });
  } catch (err) {}
  return dirs;
}

function claudeDesktopSignedIn(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  const cfg = path.join(dir, "config.json");
  const hist = path.join(dir, "plan-usage-history.json");
  if (fs.existsSync(hist)) return true;
  if (!fs.existsSync(cfg)) return false;
  try {
    const text = fs.readFileSync(cfg, "utf8");
    return text.includes("oauth:tokenCache");
  } catch (err) {
    return false;
  }
}

/* 桌面客户端约每 5 分钟写入，无需解密 token */
function readClaudeDesktopHistory() {
  let best = null;
  let signedIn = false;
  claudeDesktopDirs().forEach((dir) => {
    if (claudeDesktopSignedIn(dir)) signedIn = true;
    const file = path.join(dir, "plan-usage-history.json");
    const data = readJson(file);
    if (!data) return;
    const samples = Array.isArray(data.samples) ? data.samples : null;
    let used = null;
    let at = 0;
    let which = "sd";
    if (samples && samples.length) {
      const last = samples[samples.length - 1];
      const u = (last && last.u) || last || {};
      const fh = typeof u.fh === "number" ? u.fh : null;
      const sd = typeof u.sd === "number" ? u.sd : null;
      const so = typeof u.so === "number" ? u.so : null;
      const sn = typeof u.sn === "number" ? u.sn : null;
      const vals = [
        { k: "fh", v: fh },
        { k: "sd", v: sd },
        { k: "so", v: so },
        { k: "sn", v: sn }
      ].filter((x) => typeof x.v === "number");
      if (!vals.length) return;
      vals.sort((a, b) => b.v - a.v);
      used = vals[0].v;
      which = vals[0].k;
      at = Number(last.t) || Date.parse(last.t) || 0;
      if (at && at < 1e12) at *= 1000;
    } else if (typeof data.fh === "number" || typeof data.sd === "number") {
      const fh = typeof data.fh === "number" ? data.fh : -1;
      const sd = typeof data.sd === "number" ? data.sd : -1;
      used = Math.max(fh, sd);
      which = fh >= sd ? "fh" : "sd";
      try { at = fs.statSync(file).mtimeMs; } catch (err) { at = Date.now(); }
    }
    if (used === null) return;
    /* 样本超过 2 小时视为过期 */
    if (at && Date.now() - at > 2 * 3600 * 1000) return;
    if (!best || used > best.used) best = { used, which, at: at || Date.now(), file };
  });
  if (!best) {
    return signedIn
      ? { error: "Claude 桌面已登录，请保持客户端打开一会再刷新" }
      : null;
  }
  const tokens = remain(best.used);
  /* 历史文件不含 resets_at：按当前卡口窗口估一个重置日 */
  const ms = best.which === "fh" ? 5 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
  const reset = ymd(Date.now() + ms);
  if (tokens === null || !reset) {
    return signedIn
      ? { error: "Claude 桌面已登录，用量样本无效" }
      : null;
  }
  return { tokens, reset };
}

async function readClaudeFromCliCredentials() {
  const file = path.join(home(), ".claude", ".credentials.json");
  const creds = readJson(file);
  const token = creds && creds.claudeAiOauth && creds.claudeAiOauth.accessToken;
  if (!token) return null;
  const res = await request("https://api.anthropic.com/api/oauth/usage", {
    headers: {
      Authorization: "Bearer " + token,
      "anthropic-beta": "oauth-2025-04-20"
    }
  });
  const windows = [res.json && res.json.five_hour, res.json && res.json.seven_day].filter(Boolean);
  let best = null;
  windows.forEach((w) => {
    if (typeof w.utilization !== "number") return;
    if (!best || w.utilization > best.utilization) best = w;
  });
  if (!best) return { error: "Claude 用量接口没返回数据" };
  const tokens = remain(best.utilization);
  const reset = ymd(Date.parse(best.resets_at));
  if (tokens === null || !reset) return { error: "Claude 用量没读到" };
  return { tokens, reset };
}

async function readClaude() {
  /* 1) 桌面客户端采样文件（网页/桌面登录都会写，无需 CLI） */
  const desktop = readClaudeDesktopHistory();
  if (desktop && !desktop.error) return desktop;
  /* 2) Claude Code CLI 凭据 + 官方 usage API */
  const cli = await readClaudeFromCliCredentials();
  if (cli && !cli.error) return cli;
  if (cli && cli.error) return cli;
  if (desktop && desktop.error) return desktop;
  return { error: "Claude 未登录（需桌面客户端或 Claude Code）" };
}

function codexAuthCandidates() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  return [
    process.env.CODEX_HOME ? path.join(process.env.CODEX_HOME, "auth.json") : "",
    path.join(h, ".codex", "auth.json"),
    path.join(h, ".config", "codex", "auth.json"),
    path.join(h, "Library", "Application Support", "Codex", "auth.json"),
    path.join(h, "Library", "Application Support", "OpenAI", "Codex", "auth.json"),
    path.join(appData, "Codex", "auth.json"),
    path.join(local, "Codex", "auth.json"),
    path.join(local, "OpenAI", "Codex", "auth.json")
  ].filter(Boolean);
}

function loadCodexAuth() {
  for (const file of codexAuthCandidates()) {
    if (!fs.existsSync(file)) continue;
    const data = readJson(file);
    if (!data) continue;
    const tokens = data.tokens || data;
    const access = tokens.access_token || data.access_token;
    if (access) return { file, data, tokens, access };
  }
  return null;
}

async function refreshCodex(auth) {
  const refresh = auth.tokens.refresh_token || auth.data.refresh_token;
  if (!refresh) return auth.access;
  const exp = jwtExp(auth.access);
  const last = Date.parse(auth.data.last_refresh || "") || 0;
  const staleJwt = !exp || exp * 1000 < Date.now() + 120000;
  const staleAge = !last || Date.now() - last > 7 * 24 * 3600 * 1000;
  if (!staleJwt && !staleAge) return auth.access;

  const body = new URLSearchParams({
    client_id: CODEX_CLIENT,
    grant_type: "refresh_token",
    refresh_token: refresh,
    scope: "openid profile email"
  }).toString();
  const res = await request("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": Buffer.byteLength(body)
    },
    body
  });
  if (!res.json || !res.json.access_token) return auth.access;

  const next = JSON.parse(JSON.stringify(auth.data));
  if (!next.tokens) next.tokens = {};
  next.tokens.access_token = res.json.access_token;
  if (res.json.refresh_token) next.tokens.refresh_token = res.json.refresh_token;
  if (res.json.id_token) next.tokens.id_token = res.json.id_token;
  next.last_refresh = new Date().toISOString();
  writeJson(auth.file, next);
  return res.json.access_token;
}

function asNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function windowFrom(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const used = asNum(obj.used_percent != null ? obj.used_percent : obj.usedPercent);
  if (used === null) return null;
  let seconds = asNum(obj.limit_window_seconds != null ? obj.limit_window_seconds : obj.limitWindowSeconds) || 0;
  const minutes = asNum(obj.window_minutes != null ? obj.window_minutes : (obj.windowDurationMins != null ? obj.windowDurationMins : obj.window_duration_mins)) || 0;
  if (!seconds && minutes) seconds = minutes * 60;
  let resetAt = asNum(obj.reset_at != null ? obj.reset_at : (obj.resetAt != null ? obj.resetAt : (obj.resets_at != null ? obj.resets_at : obj.resetsAt))) || 0;
  if (resetAt > 1e12) resetAt = Math.floor(resetAt / 1000);
  const after = asNum(obj.reset_after_seconds != null ? obj.reset_after_seconds : obj.resetAfterSeconds) || 0;
  return { used, seconds, resetAt, after };
}

function collectWindows(node, out, depth) {
  if (!node || depth > 7) return;
  if (Array.isArray(node)) {
    node.forEach((item) => collectWindows(item, out, depth + 1));
    return;
  }
  if (typeof node !== "object") return;
  const win = windowFrom(node);
  if (win) out.push(win);
  Object.keys(node).forEach((key) => {
    if (key === "credits" || key === "info") return;
    const child = node[key];
    if (child && typeof child === "object") collectWindows(child, out, depth + 1);
  });
}

function pickCodexWindow(root) {
  const windows = [];
  collectWindows(root, windows, 0);
  if (!windows.length) return null;
  /* 桌面 Free 显示的是「1 个月」。有月窗口就用它，否则用最长的。 */
  const month = windows.filter((w) => w.seconds >= 20 * 24 * 3600);
  const pool = month.length ? month : windows.slice();
  pool.sort((a, b) => (b.seconds || 0) - (a.seconds || 0));
  return pool[0];
}

function usageFromWindow(best) {
  if (!best) return null;
  const left = remain(best.used);
  let resetMs = (best.resetAt || 0) * 1000;
  if (!resetMs && best.after) resetMs = Date.now() + best.after * 1000;
  const reset = ymd(resetMs);
  if (left === null || !reset) return null;
  return { tokens: left, reset };
}

function tailText(file, bytes) {
  let fd;
  try {
    const size = fs.statSync(file).size;
    if (!size) return "";
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fd = fs.openSync(file, "r");
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString("utf8");
  } catch (err) {
    return "";
  } finally {
    if (fd) {
      try { fs.closeSync(fd); } catch (err) {}
    }
  }
}

function newestFiles(dir, pred, max) {
  const found = [];
  function walk(current, depth) {
    if (depth > 6 || found.length > 400) return;
    let names;
    try { names = fs.readdirSync(current); } catch (err) { return; }
    names.forEach((name) => {
      const full = path.join(current, name);
      let st;
      try { st = fs.statSync(full); } catch (err) { return; }
      if (st.isDirectory()) walk(full, depth + 1);
      else if (pred(name, st)) found.push({ full, mtime: st.mtimeMs });
    });
  }
  if (dir && fs.existsSync(dir)) walk(dir, 0);
  found.sort((a, b) => b.mtime - a.mtime);
  return found.slice(0, max);
}

function codexDataRoots() {
  const h = home();
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  const roots = [process.env.CODEX_HOME || path.join(h, ".codex")];
  const pkg = path.join(local, "Packages");
  try {
    fs.readdirSync(pkg).forEach((name) => {
      if (!name.startsWith("OpenAI.Codex")) return;
      roots.push(path.join(pkg, name, "LocalCache", "Local", "Codex", "Logs"));
      roots.push(path.join(pkg, name, "LocalCache", "Roaming", "Codex"));
    });
  } catch (err) {}
  roots.push(path.join(local, "OpenAI", "Codex"));
  roots.push(path.join(h, "Library", "Application Support", "Codex"));
  roots.push(path.join(h, "Library", "Application Support", "OpenAI", "Codex"));
  roots.push(path.join(h, "Library", "Logs", "com.openai.codex"));
  return roots;
}

function readCodexLocal() {
  const files = [];
  codexDataRoots().forEach((root) => {
    newestFiles(root, (name, st) => {
    if (st.size > 40 * 1024 * 1024) return false;
      return name.endsWith(".jsonl") || name.endsWith(".json") || name.endsWith(".log") || name.endsWith(".sqlite") || name.endsWith(".db");
    }, 8).forEach((file) => files.push(file));
  });
  files.sort((a, b) => b.mtime - a.mtime);
  for (const file of files.slice(0, 16)) {
    const text = tailText(file.full, 256 * 1024);
    const atPct = text.lastIndexOf("used_percent");
    const atCamel = text.lastIndexOf("usedPercent");
    const at = Math.max(atPct, atCamel);
    if (at < 0) continue;
    const slice = text.slice(Math.max(0, at - 800), Math.min(text.length, at + 1200));
    const chunks = [];
    let start = 0;
    while ((start = slice.indexOf("{", start)) >= 0) {
      let depth = 0;
      let end = start;
      for (; end < slice.length; end++) {
        if (slice[end] === "{") depth++;
        else if (slice[end] === "}") {
          depth--;
          if (depth === 0) {
            end++;
            break;
          }
        }
      }
      if (depth !== 0) break;
      try { chunks.push(JSON.parse(slice.slice(start, end))); } catch (err) {}
      start = end;
    }
    for (let i = chunks.length - 1; i >= 0; i--) {
      const parsed = usageFromWindow(pickCodexWindow(chunks[i]));
      if (parsed) return parsed;
    }
  }
  return null;
}

async function fetchCodexUsage(access, account) {
  const headers = {
    Authorization: "Bearer " + access,
    Accept: "application/json",
    "User-Agent": "codex-cli/0.99.0",
    Origin: "https://chatgpt.com",
    Referer: "https://chatgpt.com/"
  };
  if (account) headers["ChatGPT-Account-Id"] = String(account);
  let res = await request("https://chatgpt.com/backend-api/wham/usage", { headers });
  if ((!res.json || !pickCodexWindow(res.json)) && res.status !== 401 && res.status !== 403) {
    res = await request("https://chatgpt.com/backend-api/codex/usage", { headers });
  }
  return res;
}

async function readCodex() {
  const local = readCodexLocal();
  const auth = loadCodexAuth();
  if (!auth) {
    if (local) return local;
    return { error: "Codex 未登录（需要本机 .codex\\auth.json）" };
  }
  let access = await refreshCodex(auth);
  const account = auth.tokens.account_id
    || jwtClaim(access, ["https://api.openai.com/auth", "chatgpt_account_id"]);
  let res = await fetchCodexUsage(access, account);
  if ((res.status === 401 || res.status === 403) && (auth.tokens.refresh_token || auth.data.refresh_token)) {
    auth.data.last_refresh = "2000-01-01T00:00:00Z";
    access = await refreshCodex(auth);
    res = await fetchCodexUsage(access, account);
  }
  const live = usageFromWindow(pickCodexWindow(res.json));
  if (live) return live;
  if (local) return local;
  if (res.status === 401 || res.status === 403) {
    return { error: "Codex 登录已过期，请在 Codex 里重新登录" };
  }
  if (!res.status) return { error: "Codex 用量接口连不上" + (res.error ? "（" + res.error + "）" : "") };
  return { error: "Codex 用量接口 " + res.status };
}

async function pollUsage() {
  const [Claude, Cursor, Codex] = await Promise.all([
    readClaude().catch(() => ({ error: "Claude 用量没读到" })),
    readCursor().catch(() => ({ error: "Cursor 用量没读到" })),
    readCodex().catch(() => ({ error: "Codex 用量没读到" }))
  ]);
  return { Claude, Cursor, Codex };
}

module.exports = { pollUsage };
