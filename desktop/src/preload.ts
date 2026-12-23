import { contextBridge, ipcRenderer } from 'electron';
import type { ChatApp, NotificationChange, PanelApi } from './shared/types.js';

/** The only things the window can ask for. It never gets a key or Node access. */
const panel: PanelApi = {
  state: () => ipcRenderer.invoke('panel:state'),
  onChange: (listener) => {
    ipcRenderer.on('panel:changed', () => {
      listener();
    });
  },
  start: () => ipcRenderer.invoke('panel:start'),
  stop: () => ipcRenderer.invoke('panel:stop'),
  quit: () => ipcRenderer.invoke('panel:quit'),
  setPaused: (app: ChatApp, paused: boolean) => ipcRenderer.invoke('panel:set-paused', app, paused),
  linkCode: () => ipcRenderer.invoke('panel:link-code'),
  removeBrowser: (id: string) => ipcRenderer.invoke('panel:remove-browser', id),
  setStartAtLogin: (on: boolean) => ipcRenderer.invoke('panel:set-start-at-login', on),
  setNotifications: (change: NotificationChange) => ipcRenderer.invoke('panel:set-notifications', change),
  testNotification: () => ipcRenderer.invoke('panel:test-notification'),
  openDataFolder: () => ipcRenderer.invoke('panel:open-data-folder'),
  copyAgentInstructions: () => ipcRenderer.invoke('panel:copy-agent-instructions'),
  openWebsite: () => ipcRenderer.invoke('panel:open-website'),
  copyPairingCode: () => ipcRenderer.invoke('panel:copy-pairing-code'),
  importGateway: () => ipcRenderer.invoke('panel:import-gateway'),
  deleteAllData: () => ipcRenderer.invoke('panel:delete-all-data'),
  downloadModels: () => ipcRenderer.invoke('panel:download-models'),
  saveTelegramApp: (apiId: string, apiHash: string) => ipcRenderer.invoke('panel:telegram-app', apiId, apiHash),
  startTelegramLogin: () => ipcRenderer.invoke('panel:telegram-start'),
  sendTelegramPassword: (password: string) => ipcRenderer.invoke('panel:telegram-password', password),
  cancelTelegramLogin: () => ipcRenderer.invoke('panel:telegram-cancel'),
  forgetTelegramApp: () => ipcRenderer.invoke('panel:telegram-forget-app'),
  checkForUpdates: () => ipcRenderer.invoke('panel:update-check'),
  restartToUpdate: () => ipcRenderer.invoke('panel:update-restart'),
  openUpdateDownload: () => ipcRenderer.invoke('panel:update-download'),
};

contextBridge.exposeInMainWorld('panel', panel);
