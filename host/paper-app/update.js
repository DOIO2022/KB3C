const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const HERE = __dirname;

function assetRoot() {
  return (process.env.KB3C_ASSET_ROOT || "http://www.doiokb.com/kb3c/").replace(/\/?$/, "/");
}

function updateRoot() {
  return `${assetRoot()}update/`;
}

function clientRoot() {
  const exe = process.execPath || "";
  if (exe && !/[\\/]electron(?:\.exe)?$/i.test(exe)) return path.dirname(exe);
  return HERE;
}

function currentVersion() {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(HERE, "version.json"), "utf8"));
    return normalizeVersion(data.version) || "1.0.0";
  } catch (err) {
    return "1.0.0";
  }
}

function normalizeVersion(value) {
  const match = String(value || "").match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return "";
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

function versionParts(value) {
  const text = normalizeVersion(value);
  if (!text) return null;
  return text.split(".").map((part) => Number(part));
}

function compareVersion(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function packageName(value) {
  const base = String(value || "").split(/[/\\]/).pop().trim();
  if (!base || base.length > 180 || base.includes("..") || !/^[\w.\-]+\.(zip|rar)$/i.test(base)) return "";
  return base;
}

function archiveKind(bytes) {
  if (bytes.length < 8) return "";
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "zip";
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) return "rar";
  return "";
}

function decodeHtml(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, "\"")
    .replace(/&amp;/g, "&");
}

function baseName(value) {
  const text = decodeHtml(String(value || "")).trim();
  if (!text || text.startsWith("#") || text.startsWith("?")) return "";
  let pathName = text;
  try {
    pathName = new URL(text, updateRoot()).pathname;
  } catch (err) {
    pathName = text;
  }
  let name = pathName.split(/[/\\]/).pop() || "";
  try {
    name = decodeURIComponent(name);
  } catch (err) {
    /* Keep the raw basename when it is not encoded. */
  }
  return packageName(name);
}

function packagesFromHtml(html) {
  const found = [];
  const pattern = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([^<]*)/gi;
  let match;
  while ((match = pattern.exec(html))) {
    const href = match[1] ?? match[2] ?? match[3] ?? "";
    const file = baseName(href) || baseName(match[4] || "");
    const version = normalizeVersion(file);
    if (!file || !version) continue;
    found.push({ version, file });
  }
  return found;
}

async function readManifest() {
  const response = await fetch(`${updateRoot()}version.json`, {
    redirect: "follow",
    headers: { "User-Agent": "KB3C", Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    await response.arrayBuffer().catch(() => {});
    return null;
  }
  const data = await response.json().catch(() => null);
  const version = normalizeVersion(data && data.version);
  const file = packageName(data && data.file);
  if (!version || !file) return null;
  return { version, file };
}

async function readDirectory() {
  const page = `${updateRoot()}?t=${Date.now()}`;
  const response = await fetch(page, {
    redirect: "follow",
    cache: "no-store",
    headers: {
      "User-Agent": "KB3C",
      Accept: "text/html",
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
    signal: AbortSignal.timeout(20000),
  });
  const html = await response.text();
  if (!response.ok) throw new Error(`update 目录返回 ${response.status}`);
  return packagesFromHtml(html);
}

function newerThan(current, items) {
  return items
    .filter((item) => compareVersion(item.version, current) > 0)
    .sort((a, b) => {
      const byVersion = compareVersion(b.version, a.version);
      if (byVersion) return byVersion;
      const aZip = a.file.toLowerCase().endsWith(".zip") ? 0 : 1;
      const bZip = b.file.toLowerCase().endsWith(".zip") ? 0 : 1;
      return aZip - bZip;
    })[0] || null;
}

async function versionCheck() {
  const current = currentVersion();
  try {
    const found = [];
    const manifest = await readManifest();
    if (manifest) found.push(manifest);
    found.push(...await readDirectory());
    const next = newerThan(current, found);
    const seen = [...new Set(found.map((item) => item.file))];
    const message = next
      ? ""
      : seen.length
        ? `目录里有 ${seen.join("、")}，没有高于 ${current} 的版本。`
        : "没有从 update 目录读到升级包。";
    return { ok: true, current, next: next ? next.version : "", file: next ? next.file : "", message };
  } catch (error) {
    return { ok: false, current, next: "", file: "", message: `没有查到版本。${String(error.message || error).slice(0, 160)}` };
  }
}

function redirectedUrl(start, location, name) {
  const next = new URL(location, start);
  const slash = next.pathname.lastIndexOf("/");
  if (!next.pathname.includes("/update/")) return "";
  return `${next.origin}${next.pathname.slice(0, slash + 1)}${encodeURIComponent(name)}${next.search}`;
}

async function downloadPackage(file, target) {
  const start = `${updateRoot()}${encodeURIComponent(file)}`;
  let response = await fetch(start, {
    redirect: "manual",
    headers: { "User-Agent": "KB3C", Accept: "*/*" },
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    await response.arrayBuffer().catch(() => {});
    const next = location ? redirectedUrl(start, location, file) : "";
    if (!next) return false;
    response = await fetch(next, {
      redirect: "follow",
      headers: { "User-Agent": "KB3C", Accept: "*/*" },
      signal: AbortSignal.timeout(30 * 60 * 1000),
    });
  }
  if (!response.ok) {
    await response.arrayBuffer().catch(() => {});
    return false;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const kind = archiveKind(bytes);
  const expected = file.toLowerCase().endsWith(".rar") ? "rar" : "zip";
  if (kind !== expected) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
  return true;
}

function extractZip(file, dest) {
  const bytes = fs.readFileSync(file);
  const marker = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const eocd = bytes.lastIndexOf(marker);
  if (eocd < 0 || eocd + 22 > bytes.length) throw new Error("压缩包不是有效的 zip");
  const count = bytes.readUInt16LE(eocd + 10);
  let cursor = bytes.readUInt32LE(eocd + 16);
  if (count === 0xffff || cursor === 0xffffffff) throw new Error("这种大压缩包暂时不能升级");
  const names = [];
  for (let index = 0; index < count; index += 1) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error("压缩包目录损坏");
    const method = bytes.readUInt16LE(cursor + 10);
    const compSize = bytes.readUInt32LE(cursor + 20);
    const nameLen = bytes.readUInt16LE(cursor + 28);
    const extraLen = bytes.readUInt16LE(cursor + 30);
    const commentLen = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8").replace(/\\/g, "/");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    if (name.split("/").includes("..") || path.isAbsolute(name)) throw new Error("压缩包路径不安全");
    const localNameLen = bytes.readUInt16LE(localOffset + 26);
    const localExtraLen = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(compressed) : method === 8 ? zlib.inflateRawSync(compressed) : null;
    if (!data) throw new Error(`压缩包里的 ${name} 无法解开`);
    const target = path.join(dest, ...name.split("/").filter(Boolean));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    names.push(name);
  }
  return names;
}

function findSource(stage, exeName) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name !== "version.json") continue;
      const appDir = path.dirname(full);
      const resourcesDir = path.dirname(appDir);
      if (path.basename(appDir) === "app" && path.basename(resourcesDir) === "resources") {
        hits.push(path.dirname(resourcesDir));
      }
    }
  };
  walk(stage);
  if (hits.length) return hits[0];
  if (fs.existsSync(path.join(stage, exeName))) return stage;
  const nested = fs.readdirSync(stage, { withFileTypes: true }).find((entry) => entry.isDirectory() && fs.existsSync(path.join(stage, entry.name, exeName)));
  return nested ? path.join(stage, nested.name) : "";
}

function copyTree(from, to, copied, base = to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      copyTree(src, dst, copied, base);
    } else {
      fs.copyFileSync(src, dst);
      copied.push(path.relative(base, dst));
    }
  }
}

function noteLog(log, line) {
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.appendFileSync(log, `${new Date().toISOString()} ${line}\r\n`);
}

function installedVersionFile(root) {
  const packed = path.join(root, "resources", "app", "version.json");
  if (fs.existsSync(packed)) return packed;
  return path.join(root, "version.json");
}

async function versionApply() {
  if (process.platform !== "win32" || /[\\/]electron(?:\.exe)?$/i.test(process.execPath || "")) {
    return { ok: false, message: "升级要在 Windows 客户端里进行。" };
  }
  const info = await versionCheck();
  if (!info.ok) return { ok: false, current: info.current, message: info.message || "没有查到版本。" };
  if (!info.next || !info.file) return { ok: false, current: info.current, message: "没有可升级的版本。" };
  if (!info.file.toLowerCase().endsWith(".zip")) {
    return { ok: false, message: "升级包请使用 zip。" };
  }
  const root = clientRoot();
  const zip = path.join(root, "updates", info.file);
  const stage = path.join(root, "updates", "stage");
  const log = path.join(root, "updates", "apply.log");
  const saved = await downloadPackage(info.file, zip);
  if (!saved) return { ok: false, message: "升级包没有下载下来。" };
  noteLog(log, `已下载 ${info.file}，开始覆盖文件。`);
  try {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    const names = extractZip(zip, stage);
    noteLog(log, `已解开 ${names.join("、")}`);
    const source = findSource(stage, path.basename(process.execPath));
    if (!source) throw new Error("压缩包里没有 resources\\app\\version.json");
    const copied = [];
    copyTree(source, root, copied);
    const versionFile = installedVersionFile(root);
    const versionText = fs.readFileSync(versionFile, "utf8").trim();
    noteLog(log, `已覆盖 ${copied.join("、")}。版本文件现在是 ${versionText}`);
  } catch (error) {
    noteLog(log, `没有覆盖。${error.message}`);
    return { ok: false, message: `没有升级。${error.message}` };
  }
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  const exe = path.join(root, path.basename(process.execPath));
  const restart = path.join(root, "updates", "restart.vbs");
  const quoted = exe.replace(/"/g, '""');
  fs.writeFileSync(restart, [
    "WScript.Sleep 2000",
    `CreateObject("WScript.Shell").Run """${quoted}""", 1, False`,
    'CreateObject("Scripting.FileSystemObject").DeleteFile WScript.ScriptFullName',
    "",
  ].join("\r\n"), "utf8");
  const wscript = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "wscript.exe");
  const child = spawn("cmd.exe", ["/d", "/c", `start "" "${wscript}" //B //Nologo "${restart}"`], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    windowsVerbatimArguments: true,
    cwd: root,
  });
  child.unref();
  setTimeout(() => {
    try {
      require("electron").app.quit();
    } catch (err) {}
  }, 500);
  return { ok: true, message: "正在升级，客户端会重新打开。" };
}

module.exports = { currentVersion, versionCheck, versionApply };
