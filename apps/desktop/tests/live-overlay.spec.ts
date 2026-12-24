import type { BrowserWindow, MenuItemConstructorOptions, Rectangle } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeBubbleBounds, computeLiveBounds, DEFAULT_LIVE_SHORTCUTS, DesktopLiveOverlay } from '../src/live-overlay.ts'
import { resolveDesktopLocale } from '../src/locale.ts'
import { DesktopTray } from '../src/tray.ts'

const electron = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const registered = new Map<string, () => void>()
  const menus: MenuItemConstructorOptions[][] = []
  class FakeTray extends EventEmitter {
    readonly setToolTip = vi.fn()
    readonly setContextMenu = vi.fn()
    readonly destroy = vi.fn()
    constructor(readonly image: unknown) { super() }
  }
  return {
    registered,
    menus,
    FakeTray,
    register: vi.fn((accelerator: string, callback: () => void) => {
      if (registered.has(accelerator)) return false
      registered.set(accelerator, callback)
      return true
    }),
    unregister: vi.fn((accelerator: string) => { registered.delete(accelerator) }),
    getCursorScreenPoint: vi.fn(() => ({ x: 200, y: 200 })),
    getDisplayNearestPoint: vi.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
    createFromPath: vi.fn((path: string) => ({ path })),
    buildFromTemplate: vi.fn((template: MenuItemConstructorOptions[]) => {
      menus.push(template)
      return { template }
    }),
  }
})

vi.mock('electron', () => ({
  globalShortcut: {
    register: electron.register,
    unregister: electron.unregister,
  },
  screen: {
    getCursorScreenPoint: electron.getCursorScreenPoint,
    getDisplayNearestPoint: electron.getDisplayNearestPoint,
  },
  Tray: electron.FakeTray,
  nativeImage: { createFromPath: electron.createFromPath },
  Menu: { buildFromTemplate: electron.buildFromTemplate },
}))

interface FakeWindow {
  readonly window: BrowserWindow
  readonly setAlwaysOnTop: ReturnType<typeof vi.fn>
  readonly setVisibleOnAllWorkspaces: ReturnType<typeof vi.fn>
  readonly setMinimumSize: ReturnType<typeof vi.fn>
  readonly setBounds: ReturnType<typeof vi.fn>
  readonly show: ReturnType<typeof vi.fn>
  readonly focus: ReturnType<typeof vi.fn>
  readonly restore: ReturnType<typeof vi.fn>
  readonly unmaximize: ReturnType<typeof vi.fn>
  readonly maximize: ReturnType<typeof vi.fn>
  setVisible(next: boolean): void
  setFocused(next: boolean): void
  setMaximized(next: boolean): void
  setMinimized(next: boolean): void
}

function fakeWindow(initialBounds: Rectangle = { x: 100, y: 80, width: 1280, height: 820 }): FakeWindow {
  let bounds = { ...initialBounds }
  let visible = true
  let focused = true
  let maximized = false
  let minimized = false
  const setAlwaysOnTop = vi.fn()
  const setVisibleOnAllWorkspaces = vi.fn()
  const setMinimumSize = vi.fn()
  const setBounds = vi.fn((next: Rectangle) => { bounds = { ...next } })
  const show = vi.fn(() => { visible = true })
  const focus = vi.fn(() => { focused = true })
  const restore = vi.fn(() => { minimized = false })
  const unmaximize = vi.fn(() => { maximized = false })
  const maximize = vi.fn(() => { maximized = true })
  const window = {
    isDestroyed: () => false,
    isVisible: () => visible,
    isFocused: () => focused,
    isMaximized: () => maximized,
    isMinimized: () => minimized,
    getNormalBounds: () => ({ ...bounds }),
    setAlwaysOnTop,
    setVisibleOnAllWorkspaces,
    setMinimumSize,
    setBounds,
    show,
    focus,
    restore,
    unmaximize,
    maximize,
  } as unknown as BrowserWindow
  return {
    window,
    setAlwaysOnTop,
    setVisibleOnAllWorkspaces,
    setMinimumSize,
    setBounds,
    show,
    focus,
    restore,
    unmaximize,
    maximize,
    setVisible: (next) => { visible = next },
    setFocused: (next) => { focused = next },
    setMaximized: (next) => { maximized = next },
    setMinimized: (next) => { minimized = next },
  }
}

afterEach(() => {
  electron.registered.clear()
  electron.menus.length = 0
  vi.clearAllMocks()
})

describe('DesktopLiveOverlay', () => {
  it('clamps floating overlay bounds inside small and standard displays', () => {
    expect(computeLiveBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({
      x: 1920 - 440 - 16,
      y: 1080 - 580 - 16,
      width: 440,
      height: 580,
    })
    expect(computeLiveBounds({ x: 100, y: 50, width: 400, height: 300 })).toEqual({
      x: 116,
      y: 66,
      width: 368,
      height: 268,
    })
    expect(computeBubbleBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({
      x: 1920 - 204 - 18,
      y: 1080 - 52 - 18,
      width: 204,
      height: 52,
    })
  })

  it('registers the primary shortcut and falls back when unavailable', () => {
    const primary = new DesktopLiveOverlay({
      getWindow: () => undefined,
      ensureWindow: () => fakeWindow().window,
      hideWindow: vi.fn(),
    })
    expect(primary.registerShortcut()).toBe(DEFAULT_LIVE_SHORTCUTS[0])

    electron.register.mockReturnValueOnce(false)
    const fallback = new DesktopLiveOverlay({
      getWindow: () => undefined,
      ensureWindow: () => fakeWindow().window,
      hideWindow: vi.fn(),
    })
    expect(fallback.registerShortcut()).toBe(DEFAULT_LIVE_SHORTCUTS[1])
    fallback.dispose()
    fallback.dispose()
    expect(electron.unregister).toHaveBeenCalledTimes(1)
    expect(electron.unregister).toHaveBeenCalledWith(DEFAULT_LIVE_SHORTCUTS[1])
    primary.dispose()
  })

  it('enters floating mode, hides on toggle while armed, and restores saved bounds on exit', () => {
    const fw = fakeWindow({ x: 50, y: 40, width: 1200, height: 800 })
    fw.setMaximized(true)
    const hideWindow = vi.fn(() => { fw.setVisible(false); fw.setFocused(false) })
    const onChange = vi.fn()
    const onVisibilityChange = vi.fn()
    const overlay = new DesktopLiveOverlay({
      getWindow: () => fw.window,
      ensureWindow: () => fw.window,
      hideWindow,
      onChange,
      onVisibilityChange,
    })
    overlay.registerShortcut()

    const entered = overlay.toggle()
    expect(entered).toEqual({ active: true, alwaysOnTop: true, shortcut: DEFAULT_LIVE_SHORTCUTS[0] })
    expect(overlay.isPanelVisible()).toBe(true)
    expect(onVisibilityChange).toHaveBeenLastCalledWith(true)
    expect(fw.unmaximize).toHaveBeenCalledOnce()
    expect(fw.setAlwaysOnTop).toHaveBeenCalledWith(true, 'floating')
    expect(fw.setMinimumSize).toHaveBeenCalledWith(380, 440)
    expect(fw.setBounds).toHaveBeenCalledWith({
      x: 1920 - 440 - 16,
      y: 1080 - 580 - 16,
      width: 440,
      height: 580,
    })
    expect(fw.show).toHaveBeenCalledOnce()
    expect(fw.focus).toHaveBeenCalledOnce()

    const hidden = overlay.toggle()
    expect(hidden.active).toBe(true)
    expect(hideWindow).toHaveBeenCalledWith(fw.window)

    const reshown = overlay.toggle()
    expect(reshown.active).toBe(true)
    expect(fw.show).toHaveBeenCalledTimes(2)

    const exited = overlay.setActive(false)
    expect(exited).toEqual({ active: false, alwaysOnTop: false, shortcut: DEFAULT_LIVE_SHORTCUTS[0] })
    expect(fw.setAlwaysOnTop).toHaveBeenLastCalledWith(false)
    expect(fw.setMinimumSize).toHaveBeenLastCalledWith(520, 600)
    expect(fw.setBounds).toHaveBeenLastCalledWith({ x: 50, y: 40, width: 1200, height: 800 })
    expect(fw.maximize).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalled()
    overlay.dispose()
  })

  it('adds a localized Live toggle item to the tray menu when provided', () => {
    const toggleLive = vi.fn()
    const tray = new DesktopTray({
      iconPath: 'C:/app/resources/tray.ico',
      locale: () => resolveDesktopLocale('fr'),
      open: vi.fn(),
      toggleLive,
      quit: vi.fn(),
    })
    const menu = electron.menus[0]!
    expect(menu.map(item => item.type === 'separator' ? 'separator' : item.label)).toEqual([
      'Ouvrir DeepSeek Harness',
      'Mode Live flottant',
      'separator',
      'Quitter DeepSeek Harness',
    ])
    ;(menu[1] as { click: () => void }).click()
    expect(toggleLive).toHaveBeenCalledOnce()
    tray.dispose()
  })
})
