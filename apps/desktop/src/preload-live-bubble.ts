/** Narrow preload bridge exposed only to the frameless always-on-top Live bubble window. */

import { contextBridge, ipcRenderer } from 'electron'
import { DESKTOP_IPC, SCHEME, type DesktopLiveModeState } from './ipc.ts'

if (location.protocol === `${SCHEME}:` && location.hostname === 'shell' && process.isMainFrame) {
  contextBridge.exposeInMainWorld('dshLiveBubble', {
    toggle: () => ipcRenderer.invoke(DESKTOP_IPC.liveModeToggle) as Promise<DesktopLiveModeState>,
    captureScreen: () => ipcRenderer.invoke(DESKTOP_IPC.liveCaptureScreen) as Promise<boolean>,
  })
}
