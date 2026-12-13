#![allow(clippy::ptr_as_ptr)]
#![allow(clippy::borrow_as_ptr)]
#![allow(clippy::ref_as_ptr)]
#![allow(clippy::inline_always)]

use std::{
    sync::{Arc, Mutex, Weak, mpsc},
    thread,
    time::Duration,
};

use crate::worker::{Worker, WorkerSlot};
use windows::{
    Win32::{
        Foundation::{LPARAM, WPARAM},
        System::{
            Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, SAFEARRAY},
            Threading::GetCurrentThreadId,
        },
        UI::{
            Accessibility::{
                CUIAutomation, IUIAutomation, IUIAutomationElement,
                IUIAutomationStructureChangedEventHandler,
                IUIAutomationStructureChangedEventHandler_Impl, StructureChangeType,
                TreeScope_Descendants,
            },
            WindowsAndMessaging::{
                DispatchMessageW, GetMessageW, MSG, PostThreadMessageW, TranslateMessage, WM_QUIT,
            },
        },
    },
    core::{Ref, Result as WinResult, implement},
};

use crate::utils::{ComApartmentGuard, ensure_thread_message_queue, find_taskbar_hwnd};

pub type LayoutChangedCallback = Box<dyn Fn() + Send + Sync + 'static>;

/// UIA 事件去抖窗口。任务栏重排/启动时事件瞬间触发几十次，必须聚合避免反复重扫整棵 XAML 树
const DEBOUNCE_MS: u64 = 150;

// 注意：不要注册 PropertyChangedEventHandler（BoundingRectangle 等）。
// windows-rs 0.62 的 #[implement] 为该接口生成的 shim 把按值传入的 VARIANT 当作
// owned 值在返回时 drop（VariantClear），而按 COM 约定调用方 UIA 也会释放同一份；
// BoundingRectangle 的值是含 SAFEARRAY 的 VARIANT，每个事件都双重释放，
// 数个事件内必现堆损坏崩溃（0xC0000374）。纯位置变化由 TrayWatcher 的
// WinEventHook（EVENT_OBJECT_LOCATIONCHANGE）兜底，这里只依赖结构变化事件
//（其 runtime_id 参数是指针传递，不经历 shim 的 owned drop，安全）。
#[implement(IUIAutomationStructureChangedEventHandler)]
pub struct TaskbarEventHandler {
    pulse: Weak<mpsc::SyncSender<()>>,
}

impl TaskbarEventHandler {
    /// 合并尚未消费的结构变化，避免阻塞 COM 回调
    fn notify(&self) {
        if let Some(pulse) = self.pulse.upgrade() {
            let _ = pulse.try_send(());
        }
    }
}

impl IUIAutomationStructureChangedEventHandler_Impl for TaskbarEventHandler_Impl {
    fn HandleStructureChangedEvent(
        &self,
        _sender: Ref<'_, IUIAutomationElement>,
        _change_type: StructureChangeType,
        _runtime_id: *const SAFEARRAY,
    ) -> WinResult<()> {
        self.notify();
        Ok(())
    }
}

static UIA_WORKER: WorkerSlot = WorkerSlot::new("taskbar-uia");

pub struct UiaWatcher {
    thread_id: Arc<Mutex<Option<u32>>>,
    worker: Arc<Worker>,
}

impl UiaWatcher {
    /// 串行注册任务栏结构监听，允许在 COM 返回前取消
    /// @param callback - 结构变化稳定后的布局更新回调
    /// @returns 当前窗口的监听器
    pub fn new(callback: LayoutChangedCallback) -> Self {
        let thread_id = Arc::new(Mutex::new(None));
        let id = Arc::clone(&thread_id);
        let worker = UIA_WORKER.start(move |worker| unsafe {
            let Some(_com_guard) = ComApartmentGuard::try_init() else {
                return;
            };
            let Ok(automation): WinResult<IUIAutomation> =
                CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
            else {
                return;
            };
            let Some(hwnd) = find_taskbar_hwnd() else {
                return;
            };
            let Ok(root) = automation.ElementFromHandle(hwnd) else {
                return;
            };
            if worker.stopped() {
                return;
            }

            let (pulse, rx) = mpsc::sync_channel(1);
            let pulse = Arc::new(pulse);
            let handler: IUIAutomationStructureChangedEventHandler = TaskbarEventHandler {
                pulse: Arc::downgrade(&pulse),
            }
            .into();
            if automation
                .AddStructureChangedEventHandler(&root, TreeScope_Descendants, None, &handler)
                .is_err()
            {
                return;
            }

            // 只在消息队列就绪且注册成功后公布线程 ID，与 stop 互斥，避免丢失退出消息
            ensure_thread_message_queue();
            let mut current = id.lock().unwrap();
            if !worker.stopped() {
                *current = Some(GetCurrentThreadId());
                drop(current);
                let active = Arc::clone(&id);
                thread::spawn(move || {
                    while rx.recv().is_ok() {
                        loop {
                            match rx.recv_timeout(Duration::from_millis(DEBOUNCE_MS)) {
                                Ok(()) => continue,
                                Err(mpsc::RecvTimeoutError::Timeout) => break,
                                Err(mpsc::RecvTimeoutError::Disconnected) => return,
                            }
                        }
                        if active.lock().unwrap().is_none() {
                            return;
                        }
                        callback();
                    }
                });

                let mut msg = MSG::default();
                while GetMessageW(&raw mut msg, None, 0, 0).0 > 0 {
                    let _ = TranslateMessage(&raw const msg);
                    let _ = DispatchMessageW(&raw const msg);
                }
                *id.lock().unwrap() = None;
            } else {
                drop(current);
            }
            // 即使外部进程迟迟不释放处理器，去抖线程也能先退出
            drop(pulse);
            let _ = automation.RemoveStructureChangedEventHandler(&root, &handler);
        });

        Self { thread_id, worker }
    }

    /// 取消待启动任务或唤醒正在接收消息的线程
    pub fn stop(&mut self) {
        self.worker.stop();
        if let Some(tid) = self.thread_id.lock().unwrap().take() {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
    }
}

impl Drop for UiaWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}
