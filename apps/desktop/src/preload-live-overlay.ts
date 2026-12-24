/** Compact draggable status bar rendered inside the primary window while floating Live mode is active. */

import { ipcRenderer } from 'electron'
import { DESKTOP_IPC, type DesktopLiveModeState } from './ipc.ts'

const BAR_ID = 'dsh-live-overlay-bar'
const STYLE_ID = 'dsh-live-overlay-style'

const OVERLAY_STYLES = `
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
  padding: 0 10px 0 12px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: rgba(15, 23, 42, 0.94);
  color: #f8fafc;
  font-family: system-ui, -apple-system, sans-serif;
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
}
#${BAR_ID} .dsh-live-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  -webkit-app-region: no-drag;
}
#${BAR_ID} button {
  appearance: none;
  border: 0;
  background: transparent;
  color: #e2e8f0;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
}
#${BAR_ID} button:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}
html[data-dsh-live-overlay="true"] body {
  padding-top: 36px;
}
`

function buildBar(shortcutLabel: HTMLElement): HTMLElement {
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
  meta.append(dot, title, shortcutLabel)

  const actions = document.createElement('div')
  actions.className = 'dsh-live-actions'
  const expand = document.createElement('button')
  expand.type = 'button'
  expand.textContent = '↗'
  expand.title = 'Expand'
  expand.setAttribute('aria-label', 'Expand')
  expand.addEventListener('click', () => {
    void ipcRenderer.invoke(DESKTOP_IPC.liveModeSet, false).catch((_error: unknown) => {
      // Main-process shutdown ignores overlay commands.
    })
  })
  const hide = document.createElement('button')
  hide.type = 'button'
  hide.textContent = '×'
  hide.title = 'Hide'
  hide.setAttribute('aria-label', 'Hide')
  hide.addEventListener('click', () => {
    void ipcRenderer.invoke(DESKTOP_IPC.liveModeToggle).catch((_error: unknown) => {
      // Main-process shutdown ignores overlay commands.
    })
  })
  actions.append(expand, hide)

  bar.append(meta, actions)
  return bar
}

/**
 * Install the floating Live status bar inside the owned application document.
 */
export function installLiveOverlayBar(): void {
  const shortcutLabel = document.createElement('span')
  shortcutLabel.className = 'dsh-live-shortcut'
  shortcutLabel.hidden = true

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

  const mount = (): void => {
    if (document.getElementById(STYLE_ID) === null) {
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = OVERLAY_STYLES
      document.head.append(style)
    }
    if (document.getElementById(BAR_ID) === null) {
      document.body.prepend(buildBar(shortcutLabel))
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
  ipcRenderer.on(DESKTOP_IPC.liveModeChanged, onChanged)
  window.addEventListener('pagehide', () => {
    ipcRenderer.off(DESKTOP_IPC.liveModeChanged, onChanged)
  }, { once: true })

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
}
