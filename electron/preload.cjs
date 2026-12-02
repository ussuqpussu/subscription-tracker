// Мост между окном и Electron: только нужные функции, без доступа к Node.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  schedule: (list) => ipcRenderer.invoke('reminders:schedule', list),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (enabled) => ipcRenderer.invoke('autostart:set', Boolean(enabled)),
})
