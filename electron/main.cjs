// «Подписки» для Windows: окно с приложением, значок в трее, напоминания и автозапуск.
// Приложение раздаётся с локального сервера: IndexedDB и синхронизации нужен обычный http-адрес, а не file://.
const { app, BrowserWindow, Menu, Notification, Tray, ipcMain, screen, session, shell } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

// Адрес разрешён на сервере «Подписок» (ALLOWED_ORIGINS). Порт 4174 у DayFlow.
const HOST = '127.0.0.1'
const PORT = 4173
const ORIGIN = `http://${HOST}:${PORT}`
const ROOT = path.join(__dirname, '..', 'dist')
const ICON = path.join(__dirname, 'icon.png')

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, ORIGIN).pathname)
      let file = path.normalize(path.join(ROOT, urlPath))
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html')
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
      fs.createReadStream(file).pipe(res)
    })
    server.once('error', reject)
    server.listen(PORT, HOST, () => resolve(server))
  })
}

let win = null
let tray = null
let quitting = false

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    width: Math.min(1200, area.width), height: Math.min(800, area.height), minWidth: 380, minHeight: 560,
    backgroundColor: '#000000', title: 'Подписки', autoHideMenuBar: true, icon: ICON,
    show: !process.argv.includes('--hidden'),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  })
  // Ссылки из задач открываются в обычном браузере.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(ORIGIN)) { event.preventDefault(); shell.openExternal(url) }
  })
  // Крестик прячет окно в трей: иначе напоминания перестанут приходить.
  win.on('close', (event) => {
    if (!quitting) { event.preventDefault(); win.hide() }
  })
  win.loadURL(`${ORIGIN}/`)
}

function createTray() {
  tray = new Tray(ICON)
  tray.setToolTip('Подписки')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть «Подписки»', click: showWindow },
    { type: 'separator' },
    { label: 'Выйти', click: () => { quitting = true; app.quit() } },
  ]))
  tray.on('click', showWindow)
}

// Напоминания: окно присылает расписание на 14 дней, таймеры живут здесь, пока программа запущена.
let timers = []
function schedule(list) {
  timers.forEach(clearTimeout)
  timers = []
  const now = Date.now()
  for (const r of Array.isArray(list) ? list : []) {
    const delay = Number(r.at) - now
    // setTimeout не держит больше ~24 дней, а расписание не длиннее 14.
    if (!(delay > 0) || delay > 20 * 86400000) continue
    timers.push(setTimeout(() => notify(r), delay))
  }
}

function notify(r) {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: String(r.title ?? 'Подписки'), body: String(r.body ?? ''), icon: ICON })
  n.on('click', () => {
    showWindow()
  })
  n.show()
}

ipcMain.handle('reminders:schedule', (_e, list) => schedule(list))
ipcMain.handle('autostart:get', () => app.getLoginItemSettings().openAtLogin)
ipcMain.handle('autostart:set', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: on === true, args: ['--hidden'] })
  return app.getLoginItemSettings().openAtLogin
})

// Прежний id: обновление ставится поверх старой версии и сохраняет данные.
app.setAppUserModelId('ru.subscriptions.desktop')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showWindow)
  Menu.setApplicationMenu(null)
  app.whenReady().then(async () => {
    try { await startServer() } catch (error) {
      const { dialog } = require('electron')
      dialog.showErrorBox('Подписки', `Порт ${PORT} занят другой программой. Закройте её и запустите приложение снова.\n\n${error}`)
      app.quit(); return
    }
    // Версия 1.0 регистрировала service worker, из-за него окно открывалось чёрным. Подписки в localStorage не трогаем.
    await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }).catch(() => undefined)
    createWindow()
    createTray()
  })
  app.on('before-quit', () => { quitting = true })
  app.on('window-all-closed', () => { if (quitting) app.quit() })
}
