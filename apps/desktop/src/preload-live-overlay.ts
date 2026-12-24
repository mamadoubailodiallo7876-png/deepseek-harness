/** Compact draggable status bar and screen-capture bridge rendered inside the primary window in Live mode. */

import { ipcRenderer } from 'electron'
import { DESKTOP_IPC, type DesktopLiveModeState } from './ipc.ts'

const BAR_ID = 'dsh-live-overlay-bar'
const STYLE_ID = 'dsh-live-overlay-style'

function buildStyles(): string {
  // Keep buttons clear of Windows' native titleBarOverlay caption controls on the right.
  const rightPadding = process.platform === 'win32' ? '156px' : '10px'
  return `
html[data-dsh-live-overlay="true"] #${BAR_ID} {
  display: flex;
}
#${BAR_ID} {
  display: none;
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 36px;
  padding: 0 ${rightPadding} 0 12px;
  box-sizing: border-box;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: rgba(15, 23, 42, 0.96);
  color: #f8fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 12px;
  line-height: 1;
  border-bottom: 1px solid rgba(148, 163, 184, 0.25);
  z-index: 2147483000;
  -webkit-app-region: drag;
  user-select: none;
}
#${BAR_ID} .dsh-live-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}
#${BAR_ID} .dsh-live-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: #22c55e;
  box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.6);
  animation: dsh-live-pulse 1.8s infinite;
  flex-shrink: 0;
}
@keyframes dsh-live-pulse {
  0% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.6); }
  70% { box-shadow: 0 0 0 6px rgba(34, 197, 94, 0); }
  100% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0); }
}
#${BAR_ID} .dsh-live-shortcut {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.12);
  color: #cbd5e1;
  font-size: 11px;
  flex-shrink: 0;
}
#${BAR_ID} .dsh-live-notice {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(34, 197, 94, 0.2);
  color: #86efac;
  font-size: 11px;
  flex-shrink: 0;
}
#${BAR_ID} .dsh-live-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  -webkit-app-region: no-drag;
  flex-shrink: 0;
}
#${BAR_ID} button {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(255, 255, 255, 0.06);
  color: #e2e8f0;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}
#${BAR_ID} button:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}
#${BAR_ID} button:disabled {
  opacity: 0.55;
  cursor: wait;
}
html[data-dsh-live-overlay="true"] body {
  padding-top: 36px;
}
`
}

function findComposer(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    'textarea:not([disabled]), [contenteditable="true"]:not([aria-disabled="true"])',
  )
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const element = candidates[i]
    if (element !== undefined && element.offsetParent !== null) return element
  }
  const active = document.activeElement
  return active instanceof HTMLElement ? active : null
}

function attachScreenshot(bytes: Uint8Array): boolean {
  const target = findComposer()
  if (target === null) return false
  target.focus({ preventScroll: true })
  try {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const file = new File([copy], 'screen.png', { type: 'image/png' })
    const transfer = new DataTransfer()
    transfer.items.add(file)
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: transfer,
    })
    const handled = !target.dispatchEvent(pasteEvent)
    if (handled) return true
    if (pasteEvent.clipboardData !== null && pasteEvent.clipboardData.files.length > 0) return true
    const dropEvent = new DragEvent('drop', {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    })
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    return !target.dispatchEvent(dropEvent)
  } catch (_error) {
    return false
  }
}

/**
 * Install the floating Live status bar and screen-capture attachment handler inside the application document.
 */
export function installLiveOverlayBar(): void {
  const shortcutLabel = document.createElement('span')
  shortcutLabel.className = 'dsh-live-shortcut'
  shortcutLabel.hidden = true

  const noticeLabel = document.createElement('span')
  noticeLabel.className = 'dsh-live-notice'
  noticeLabel.hidden = true
  let noticeTimer: ReturnType<typeof setTimeout> | undefined

  const showNotice = (text: string): void => {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer)
    noticeLabel.textContent = text
    noticeLabel.hidden = false
    noticeTimer = setTimeout(() => {
      noticeLabel.hidden = true
      noticeLabel.textContent = ''
    }, 3500)
  }

  const apply = (state: DesktopLiveModeState): void => {
    const root = document.documentElement as HTMLElement | null
    if (root !== null) root.dataset.dshLiveOverlay = state.active ? 'true' : 'false'
    if (state.shortcut !== null && state.shortcut.length > 0) {
      shortcutLabel.textContent = state.shortcut
      shortcutLabel.hidden = false
    } else {
      shortcutLabel.textContent = ''
      shortcutLabel.hidden = true
    }
  }

  const buildBar = (): HTMLElement => {
    const bar = document.createElement('div')
    bar.id = BAR_ID
    bar.setAttribute('role', 'region')
    bar.setAttribute('aria-label', 'DeepSeek Live')

    const meta = document.createElement('div')
    meta.className = 'dsh-live-meta'
    const dot = document.createElement('span')
    dot.className = 'dsh-live-dot'
    dot.setAttribute('aria-hidden', 'true')
    const title = document.createElement('strong')
    title.textContent = 'DeepSeek Live'
    meta.append(dot, title, shortcutLabel, noticeLabel)

    const actions = document.createElement('div')
    actions.className = 'dsh-live-actions'

    const capture = document.createElement('button')
    capture.type = 'button'
    capture.textContent = '📷 Écran'
    capture.title = "Capturer l'écran et le joindre au chat"
    capture.setAttribute('aria-label', "Capturer l'écran")
    capture.addEventListener('click', () => {
      capture.disabled = true
      void ipcRenderer.invoke(DESKTOP_IPC.liveCaptureScreen)
        .catch((_error: unknown) => {
          showNotice('Capture indisponible')
        })
        .finally(() => {
          capture.disabled = false
        })
    })

    const expand = document.createElement('button')
    expand.type = 'button'
    expand.textContent = '↗ Agrandir'
    expand.title = 'Revenir à la fenêtre complète'
    expand.setAttribute('aria-label', 'Agrandir')
    expand.addEventListener('click', () => {
      void ipcRenderer.invoke(DESKTOP_IPC.liveModeSet, false).catch((_error: unknown) => {
        // Main-process shutdown ignores overlay commands.
      })
    })

    const hide = document.createElement('button')
    hide.type = 'button'
    hide.textContent = '× Masquer'
    hide.title = 'Masquer le panneau (la bulle flottante reste disponible)'
    hide.setAttribute('aria-label', 'Masquer')
    hide.addEventListener('click', () => {
      void ipcRenderer.invoke(DESKTOP_IPC.liveModeToggle).catch((_error: unknown) => {
        // Main-process shutdown ignores overlay commands.
      })
    })

    actions.append(capture, expand, hide)
    bar.append(meta, actions)
    return bar
  }

  const mount = (): void => {
    if (document.getElementById(STYLE_ID) === null) {
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = buildStyles()
      document.head.append(style)
    }
    if (document.getElementById(BAR_ID) === null) {
      document.body.prepend(buildBar())
    }
    void ipcRenderer.invoke(DESKTOP_IPC.liveModeGet)
      .then((state: unknown) => {
        if (state !== null && typeof state === 'object' && 'active' in state) {
          apply(state as DesktopLiveModeState)
        }
      })
      .catch((_error: unknown) => {
        // Initial query may be rejected before window ownership settles.
      })
  }

  const onChanged = (_event: Electron.IpcRendererEvent, state: DesktopLiveModeState): void => {
    apply(state)
  }
  const onScreenshot = (_event: Electron.IpcRendererEvent, bytes: unknown): void => {
    if (!(bytes instanceof Uint8Array)) return
    const attached = attachScreenshot(bytes)
    showNotice(attached ? 'Capture jointe ✓' : 'Capture copiée (Ctrl+V)')
  }

  ipcRenderer.on(DESKTOP_IPC.liveModeChanged, onChanged)
  ipcRenderer.on(DESKTOP_IPC.liveScreenshotCaptured, onScreenshot)
  window.addEventListener('pagehide', () => {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer)
    ipcRenderer.off(DESKTOP_IPC.liveModeChanged, onChanged)
    ipcRenderer.off(DESKTOP_IPC.liveScreenshotCaptured, onScreenshot)
  }, { once: true })

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
}
