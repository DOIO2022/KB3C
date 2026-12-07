const fs = require("fs");
const path = require("path");

const IDLE = 0;
const BUSY = 1;
const DONE = 2;

/* 停写几秒还不算结束。Codex 要看到这一轮 task_complete 才亮蓝色。 */
const BUSY_WINDOW_MS = 12000;
const DONE_HOLD_MS = 15000;
const OPEN_TURN_MAX_MS = 3 * 60 * 1000;
const phase = { Claude: IDLE, Codex: IDLE, Cursor: IDLE };
const doneAt = { Claude: 0, Codex: 0, Cursor: 0 };

function home() {
  return process.env.USERPROFILE || process.env.HOME || "";
}

function exists(p) {
  try { return !!(p && fs.existsSync(p)); } catch (err) { return false; }
}

function keepNewest(out, item) {
  out.push(item);
  if (out.length <= 24) return;
  out.sort((a, b) => b.mtime - a.mtime);
  out.length = 16;
}

function newestUnder(dir, pred, depth, out) {
  if (!dir || depth > 6) return;
  let names;
  try { names = fs.readdirSync(dir); } catch (err) { return; }
  names.forEach((name) => {
    if (name === "node_modules" || name === ".git") return;
    const full = path.join(dir, name);
    let st;
    try { st = fs.statSync(full); } catch (err) { return; }
    if (st.isDirectory()) newestUnder(full, pred, depth + 1, out);
    else if (pred(name, st)) keepNewest(out, { full: full, mtime: st.mtimeMs });
  });
}

function anyRecent(dirs, pred, winMs) {
  const found = [];
  (dirs || []).forEach((dir) => {
    if (!exists(dir)) return;
    newestUnder(dir, pred, 0, found);
  });
  found.sort((a, b) => b.mtime - a.mtime);
  return found.slice(0, 12).some((f) => Date.now() - f.mtime < winMs);
}

function cursorRoots() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  return [
    path.join(h, ".cursor", "projects"),
    path.join(appData, "Cursor"),
    path.join(local, "Cursor")
  ];
}

function detectCursorBusy() {
  return anyRecent(cursorRoots(), (name, st) => {
    return (name.endsWith(".jsonl") && st.size > 32) || name === "store.db" || name.endsWith(".vscdb-wal");
  }, BUSY_WINDOW_MS);
}

function claudeRoots() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  return [
    path.join(h, ".claude"),
    path.join(appData, "Claude"),
    path.join(local, "AnthropicClaude"),
    path.join(local, "Claude")
  ];
}

function detectClaudeBusy() {
  return anyRecent(claudeRoots(), (name, st) => {
    if (st.size > 80 * 1024 * 1024) return false;
    return name.endsWith(".json") || name.endsWith(".jsonl") || name.endsWith(".log") ||
      name.includes("plan-usage") || name.includes("session");
  }, BUSY_WINDOW_MS);
}

function codexRoots() {
  const h = home();
  const appData = process.env.APPDATA || path.join(h, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA || path.join(h, "AppData", "Local");
  return [
    process.env.CODEX_HOME || path.join(h, ".codex"),
    path.join(local, "OpenAI", "Codex"),
    path.join(appData, "Codex"),
    path.join(local, "Codex")
  ];
}

function isCodexSession(name, st) {
  if (!name.endsWith(".jsonl") || name === "session_index.jsonl") return false;
  if (st.size < 2 || st.size > 40 * 1024 * 1024) return false;
  return true;
}

function newestFile(dirs, pred) {
  const found = [];
  (dirs || []).forEach((dir) => {
    if (!exists(dir)) return;
    newestUnder(dir, pred, 0, found);
  });
  found.sort((a, b) => b.mtime - a.mtime);
  return found[0] || null;
}

function fileTail(full, maxBytes) {
  let fd = 0;
  try {
    const st = fs.statSync(full);
    const len = Math.min(st.size, maxBytes);
    if (!len) return "";
    fd = fs.openSync(full, "r");
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    return buf.toString("utf8");
  } catch (err) {
    return "";
  } finally {
    if (fd) {
      try { fs.closeSync(fd); } catch (err) {}
    }
  }
}

/* 从文件尾往前找这一轮。task_started 还没有 task_complete，就是还在写。 */
function codexTurn(text) {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || (line.indexOf("task_") < 0 && line.indexOf("turn_aborted") < 0)) continue;
    let ev;
    try { ev = JSON.parse(line); } catch (err) { continue; }
    const t = (ev && ev.payload && ev.payload.type) || (ev && ev.type) || "";
    if (t === "task_started") return "open";
    if (t === "task_complete" || t === "turn_aborted") return "closed";
  }
  return "";
}

function codexActive() {
  return anyRecent(codexRoots(), (name, st) => {
    if (name === "session_index.jsonl" || st.size > 40 * 1024 * 1024 || st.size < 1) return false;
    return name.endsWith(".jsonl") || name.endsWith(".log") || name.endsWith(".sqlite") ||
      name.endsWith(".db") || name.endsWith(".db-wal") || name.endsWith(".sqlite-wal");
  }, BUSY_WINDOW_MS);
}

function detectCodex() {
  const file = newestFile(codexRoots(), isCodexSession);
  if (file) {
    const age = Date.now() - file.mtime;
    const turn = codexTurn(fileTail(file.full, 256 * 1024));
    if (turn === "open" && age < OPEN_TURN_MAX_MS) return "busy";
    if (turn === "closed" && age < DONE_HOLD_MS) return "done";
  }
  if (codexActive()) return "busy";
  return "idle";
}

function followCodex() {
  const kind = detectCodex();
  if (kind === "busy" || kind === "done") return stepPhase("Codex", kind);
  if ((phase.Codex | 0) === BUSY) return stepPhase("Codex", "done");
  return stepPhase("Codex", "idle");
}

function stepPhase(name, kind) {
  if (kind === "busy") {
    phase[name] = BUSY;
    doneAt[name] = 0;
    return BUSY;
  }
  if (kind === "done") {
    if (phase[name] !== DONE) doneAt[name] = Date.now();
    phase[name] = DONE;
    if (Date.now() - doneAt[name] < DONE_HOLD_MS) return DONE;
    phase[name] = IDLE;
    return IDLE;
  }
  if (phase[name] === DONE && Date.now() - doneAt[name] < DONE_HOLD_MS) return DONE;
  phase[name] = IDLE;
  return IDLE;
}

function followWrite(name, busy) {
  if (busy) return stepPhase(name, "busy");
  if ((phase[name] | 0) === BUSY) return stepPhase(name, "done");
  return stepPhase(name, "idle");
}

function pollTasks() {
  return {
    Claude: followWrite("Claude", detectClaudeBusy()),
    Codex: followCodex(),
    Cursor: followWrite("Cursor", detectCursorBusy())
  };
}

module.exports = { pollTasks, IDLE, BUSY, DONE };
