const { app, BrowserWindow, session, ipcMain, Tray, Menu, nativeImage, shell } = require("electron");
app.commandLine.appendSwitch("enable-experimental-web-platform-features");
const path = require("path");
const { pollUsage } = require("./usage");
const { pollTasks } = require("./task");

const VENDOR_PAGE = 0xff00;
let mainWindow = null;
let tray = null;
let quitting = false;

const TRAY_ICON = nativeImage.createFromDataURL(
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR42mPwy/vwnxLMMGrAqAGjBgwXAwBixqsf3MepzwAAAABJRU5ErkJggg=="
);

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (process.platform === "darwin" && app.dock) app.dock.show();
  mainWindow.show();
  mainWindow.focus();
}

function buildTray() {
  if (tray) return;
  tray = new Tray(TRAY_ICON);
  tray.setToolTip("AI-KBD 每 60 秒更新余量");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "打开", click: showMain },
    { type: "separator" },
    {
      label: "退出",
      click: () => {
        quitting = true;
        app.quit();
      }
    }
  ]));
  tray.on("click", showMain);
}

function isOurVendor(device) {
  return device.vendorId === 0x4c4a || device.vendorId === 0x4a4c;
}

function hasVendorPage(device) {
  const cols = device.collections || [];
  if (cols.length) return cols.some((c) => c.usagePage === VENDOR_PAGE);
  if (device.usagePage) return device.usagePage === VENDOR_PAGE;
  return true;
}

function isKeyboard(device) {
  return isOurVendor(device) && hasVendorPage(device);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 1080,
    minHeight: 720,
    useContentSize: true,
    show: true,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    title: "AI-KBD",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.webContents.session.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    const list = details.deviceList || [];
    const found = list.find(isKeyboard);
    callback(found ? found.deviceId : "");
  });

  win.webContents.session.on("hid-device-added", (_event, device) => {
    if (isKeyboard(device)) win.webContents.send("hid-added");
  });

  win.webContents.on("select-bluetooth-device", (event, deviceList, callback) => {
    event.preventDefault();
    const found = (deviceList || []).find((d) => (d.deviceName || "").indexOf("AI-KBD") === 0);
    if (found) callback(found.deviceId);
  });
  win.webContents.session.setBluetoothPairingHandler((details, callback) => {
    callback(details.pairingKind === "confirm" || details.pairingKind === "confirmPin" ? { confirmed: true } : { confirmed: false });
  });

  win.loadFile(path.join(__dirname, "index.html"));

  const pushUsage = async () => {
    if (win.isDestroyed()) return null;
    const usage = await pollUsage();
    if (!win.isDestroyed()) win.webContents.send("usage", usage);
    return usage;
  };
  let taskBusy = false;
  const pushTask = () => {
    if (taskBusy || win.isDestroyed()) return null;
    taskBusy = true;
    try {
      const task = pollTasks();
      if (!win.isDestroyed()) win.webContents.send("task", task);
      return task;
    } catch (err) {
      return null;
    } finally {
      taskBusy = false;
    }
  };
  win.__pushUsage = pushUsage;
  win.webContents.once("did-finish-load", () => {
    pushUsage();
    pushTask();
    setInterval(pushUsage, 60000);
    setInterval(pushTask, 800);
  });

  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (process.platform === "darwin" && app.dock) app.dock.hide();
  });
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => showMain());

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "hid" || permission === "bluetooth");
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === "hid" || permission === "bluetooth");
  ses.setDevicePermissionHandler((details) => details.deviceType === "hid" || details.deviceType === "bluetooth");
  ipcMain.handle("open-at-login", (_event, enabled) => {
    try {
      if (typeof enabled === "boolean") {
        app.setLoginItemSettings({ openAtLogin: enabled });
      }
      return !!app.getLoginItemSettings().openAtLogin;
    } catch (err) {
      return !!enabled;
    }
  });
  ipcMain.handle("open-external", (_event, url) => {
    if (url === "https://doiokb.com/" || url === "https://doiokb.com/index.php?lang=en") {
      return shell.openExternal(url);
    }
    return false;
  });
  ipcMain.handle("usage-refresh", async () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.__pushUsage) {
      return mainWindow.__pushUsage();
    }
    return pollUsage();
  });
  buildTray();
  mainWindow = createWindow();
});

app.on("activate", () => showMain());
app.on("before-quit", () => {
  quitting = true;
});
app.on("window-all-closed", () => {});
