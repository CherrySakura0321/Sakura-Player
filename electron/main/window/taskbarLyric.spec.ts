import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { JsTaskbarLayout } from "@splayer/taskbar-lyric";

const mocks = vi.hoisted(() => ({
  createWindow: vi.fn(),
  loadNativeModule: vi.fn(),
}));

vi.mock("electron", () => ({ screen: { getPrimaryDisplay: () => ({ scaleFactor: 1 }) } }));
vi.mock("@electron-toolkit/utils", () => ({ is: { dev: false } }));
vi.mock("./create", () => ({ createWindow: mocks.createWindow }));
vi.mock("@main/utils/nativeLoader", () => ({ loadNativeModule: mocks.loadNativeModule }));
vi.mock("@main/utils/logger", () => ({ taskbarLog: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("@main/utils/broadcast", () => ({ broadcast: vi.fn() }));
vi.mock("@main/utils/lifecycle", () => ({ isAppQuitting: () => false }));
vi.mock("@main/services/tray", () => ({ setTrayTaskbarLyric: vi.fn() }));
vi.mock("@main/store", () => ({ store: { get: vi.fn(), set: vi.fn() } }));

const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
const layouts: Array<(layout: JsTaskbarLayout) => void> = [];
const restarts: Array<() => void> = [];
const reinit = vi.fn();
const stops = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  Object.defineProperty(process, "platform", { value: "win32" });
  layouts.length = restarts.length = 0;
  class Watcher {
    stop = stops;
  }
  mocks.loadNativeModule.mockReturnValue({
    RegistryWatcher: Watcher,
    TrayWatcher: Watcher,
    UiaWatcher: Watcher,
    TaskbarCreatedWatcher: class extends Watcher {
      /**
       * 保存已投递的重建回调以模拟延迟到达
       * @param callback - Explorer 重建通知
       */
      constructor(callback: () => void) {
        super();
        restarts.push(callback);
      }
    },
    TaskbarService: class {
      /**
       * 保存布局回调以模拟跨窗口的旧结果
       * @param callback - 布局扫描结果
       */
      constructor(callback: (layout: JsTaskbarLayout) => void) {
        layouts.push(callback);
      }
      embedWindowByPtr = vi.fn();
      update = vi.fn();
      stop = vi.fn();
      reinit = reinit;
    },
  });
  mocks.createWindow.mockImplementation(() =>
    Object.assign(new EventEmitter(), {
      getNativeWindowHandle: () => Buffer.alloc(8, 0),
      isDestroyed: () => false,
      isVisible: () => true,
      loadFile: vi.fn(),
      setBounds: vi.fn(),
      setShape: vi.fn(),
      showInactive: vi.fn(),
      webContents: { send: vi.fn() },
    }),
  );
});

afterEach(() => {
  Object.defineProperty(process, "platform", platform);
});

it("关闭后排队的 Explorer 通知不能重新创建监听器或重启新窗口的服务", async () => {
  const { createTaskbarLyricWindow } = await import("./taskbarLyric");
  const first = createTaskbarLyricWindow()!;
  first.emit("ready-to-show");
  first.emit("closed");
  restarts[0]();
  const second = createTaskbarLyricWindow()!;
  second.emit("ready-to-show");
  restarts[0]();
  expect(reinit).not.toHaveBeenCalled();
  expect(stops).toHaveBeenCalledTimes(5);
  restarts[1]();
  expect(reinit).toHaveBeenCalledOnce();
  expect(stops).toHaveBeenCalledTimes(9);
});

it("只将当前任务栏窗口的扫描结果应用到窗口", async () => {
  const { createTaskbarLyricWindow } = await import("./taskbarLyric");
  const first = createTaskbarLyricWindow()!;
  first.emit("ready-to-show");
  first.emit("closed");
  const second = createTaskbarLyricWindow()!;
  second.emit("ready-to-show");
  const rect = { x: 0, y: 0, width: 400, height: 48 };
  const layout: JsTaskbarLayout = {
    space: { left: rect, right: rect },
    extra: { isCentered: true, systemType: "win11", isLight: false },
  };
  layouts[0](layout);
  expect(second.setBounds).not.toHaveBeenCalled();
  layouts[1](layout);
  expect(second.setBounds).toHaveBeenCalledOnce();
});
