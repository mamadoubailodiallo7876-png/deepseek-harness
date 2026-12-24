/** Always-on-top compact floating mode and global shortcut coordinator for DeepSeek Harness Desktop. */

import { globalShortcut, screen, type BrowserWindow, type Rectangle } from 'electron'
import type { DesktopLiveModeState } from './ipc.ts'

export type { DesktopLiveModeState } from './ipc.ts'

/** Global shortcuts attempted in order when registering the floating Live overlay toggle. */
export const DEFAULT_LIVE_SHORTCUTS = ['Alt+Space', 'CommandOrControl+Shift+Space'] as const

const LIVE_WIDTH = 440
const LIVE_HEIGHT = 580
const LIVE_MIN_WIDTH = 380
const LIVE_MIN_HEIGHT = 440
const LIVE_MARGIN = 16
const BUBBLE_WIDTH = 204
const BUBBLE_HEIGHT = 52
const BUBBLE_MARGIN = 18
const NORMAL_MIN_WIDTH = 520
const NORMAL_MIN_HEIGHT = 600

/** Dependencies supplied by the Electron shell to manage the Live floating overlay. */
export interface DesktopLiveOverlayOptions {
  /** Return the existing primary workspace window without creating one. */
  readonly getWindow: () => BrowserWindow | undefined
  /** Return the primary workspace window, creating it if needed. */
  readonly ensureWindow: () => BrowserWindow
  /** Hide the workspace window using the platform-appropriate path. */
  readonly hideWindow: (window: BrowserWindow) => void
  /** Notify listeners whenever the Live floating mode state changes. */
  readonly onChange?: (state: DesktopLiveModeState) => void
  /** Notify listeners whenever the Live panel visibility changes (used to toggle the floating bubble). */
  readonly onVisibilityChange?: (visible: boolean) => void
  /** Ordered list of global shortcut accelerators to try registering. */
  readonly shortcuts?: readonly string[]
}

/**
 * Compute bottom-right floating bubble pill bounds inside a display work area.
 * @param workArea - Usable bounds of the target display.
 * @returns Pill bounds anchored at the bottom-right corner with safety margin.
 */
export function computeBubbleBounds(workArea: Rectangle): Rectangle {
  const width = Math.min(BUBBLE_WIDTH, Math.max(1, workArea.width - BUBBLE_MARGIN * 2))
  const height = Math.min(BUBBLE_HEIGHT, Math.max(1, workArea.height - BUBBLE_MARGIN * 2))
  return {
    x: workArea.x + Math.max(0, workArea.width - width - BUBBLE_MARGIN),
    y: workArea.y + Math.max(0, workArea.height - height - BUBBLE_MARGIN),
    width,
    height,
  }
}

/**
 * Compute bottom-right floating overlay bounds clamped cleanly inside a display work area.
 * @param workArea - Usable bounds of the display containing the cursor.
 * @returns Window bounds anchored near the bottom-right corner with safety margin.
 */
export function computeLiveBounds(workArea: Rectangle): Rectangle {
  const maxWidth = Math.max(1, workArea.width - LIVE_MARGIN * 2)
  const maxHeight = Math.max(1, workArea.height - LIVE_MARGIN * 2)
  const width = Math.min(LIVE_WIDTH, maxWidth)
  const height = Math.min(LIVE_HEIGHT, maxHeight)
  const x = workArea.x + Math.max(0, workArea.width - width - LIVE_MARGIN)
  const y = workArea.y + Math.max(0, workArea.height - height - LIVE_MARGIN)
  return { x, y, width, height }
}

/** Coordinates the compact always-on-top Live window state and its global hotkey. */
export class DesktopLiveOverlay {
  private active = false
  private alwaysOnTop = false
  private registeredShortcut: string | null = null
  private savedBounds: { bounds: Rectangle; maximized: boolean } | undefined
  private disposed = false

  /** @param options - Window lifecycle callbacks, shortcut candidates, and change listener. */
  constructor(private readonly options: DesktopLiveOverlayOptions) {}

  /**
   * Register the first available global shortcut candidate to toggle the floating overlay.
   * @returns The registered accelerator string, or null when no candidate could be registered.
   */
  registerShortcut(): string | null {
    if (this.disposed) return null
    if (this.registeredShortcut !== null) return this.registeredShortcut
    const candidates = this.options.shortcuts ?? DEFAULT_LIVE_SHORTCUTS
    for (const accelerator of candidates) {
      try {
        if (globalShortcut.register(accelerator, () => { this.toggle() })) {
          this.registeredShortcut = accelerator
          this.notify()
          return accelerator
        }
      } catch (_error) {
        // Shortcut conflicts or restricted environments fall through to the next candidate.
      }
    }
    this.registeredShortcut = null
    return null
  }

  /**
   * Read the current floating Live overlay state.
   * @returns Immutable snapshot of active state, always-on-top status, and registered shortcut.
   */
  state(): DesktopLiveModeState {
    return {
      active: this.active,
      alwaysOnTop: this.alwaysOnTop,
      shortcut: this.registeredShortcut,
    }
  }

  /**
   * Read whether the floating Live panel is currently visible.
   * @returns True when Live mode is active and the primary window is visible.
   */
  isPanelVisible(): boolean {
    const window = this.options.getWindow()
    return this.active && window !== undefined && !window.isDestroyed() && window.isVisible()
  }

  /**
   * Enter or exit compact always-on-top floating mode, restoring saved bounds on exit.
   * @param active - True to enter floating Live mode; false to restore normal workspace geometry.
   * @returns Updated floating Live overlay state.
   */
  setActive(active: boolean): DesktopLiveModeState {
    if (this.disposed) return this.state()
    if (active) {
      const window = this.options.ensureWindow()
      if (!window.isDestroyed()) {
        if (!this.active) {
          this.savedBounds = {
            bounds: window.getNormalBounds(),
            maximized: window.isMaximized(),
          }
        }
        if (window.isMaximized()) window.unmaximize()
        window.setMinimumSize(LIVE_MIN_WIDTH, LIVE_MIN_HEIGHT)
        const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        window.setBounds(computeLiveBounds(display.workArea))
        window.setAlwaysOnTop(true, 'floating')
        if (process.platform !== 'win32') {
          window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
        }
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
      }
      this.active = true
      this.alwaysOnTop = true
      this.notify()
      this.options.onVisibilityChange?.(true)
      return this.state()
    }
    const window = this.options.getWindow()
    if (window !== undefined && !window.isDestroyed()) {
      window.setAlwaysOnTop(false)
      if (process.platform !== 'win32') window.setVisibleOnAllWorkspaces(false)
      window.setMinimumSize(NORMAL_MIN_WIDTH, NORMAL_MIN_HEIGHT)
      if (this.savedBounds !== undefined) {
        window.setBounds(this.savedBounds.bounds)
        if (this.savedBounds.maximized) window.maximize()
      }
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    this.savedBounds = undefined
    this.active = false
    this.alwaysOnTop = false
    this.notify()
    this.options.onVisibilityChange?.(false)
    return this.state()
  }

  /**
   * Toggle visibility of the floating Live overlay, keeping active mode armed while hidden.
   * @returns Current floating Live overlay state after toggling.
   */
  toggle(): DesktopLiveModeState {
    if (this.disposed) return this.state()
    const window = this.options.getWindow()
    if (
      this.active
      && window !== undefined
      && !window.isDestroyed()
      && window.isVisible()
      && window.isFocused()
    ) {
      this.options.hideWindow(window)
      this.options.onVisibilityChange?.(false)
      return this.state()
    }
    return this.setActive(true)
  }

  /** Unregister the global shortcut and disable further transitions. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const shortcut = this.registeredShortcut
    this.registeredShortcut = null
    if (shortcut === null) return
    try {
      globalShortcut.unregister(shortcut)
    } catch (_error) {
      // Teardown may run after Electron has already released global shortcuts.
    }
  }

  private notify(): void {
    this.options.onChange?.(this.state())
  }
}
