//! TaskbarService：通过合并请求驱动的任务栏歌词嵌入服务。
//!
//! 单后台线程接收 NAPI 命令，按 win10/win11 策略管理任务栏嵌入和 UIA 重扫，
//! 合并尚未处理的布局变化并在 UIA 冷启动失败时重试

use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use crate::strategy::{LayoutParams, LegacyStrategy, TaskbarStrategy, Win11Strategy, sync_z_order};
use crate::utils::{ComApartmentGuard, get_windows_build_number};
use crate::worker::{Worker, WorkerSlot};
use crate::{JsTaskbarLayout, take_valid_hwnd};
use napi::{
    Status,
    bindgen_prelude::Function,
    threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode, UnknownReturnValue},
};
use napi_derive::napi;

/// 置顶状态比对间隔：全屏应用切换时歌词窗口最多滞后这么久才随任务栏沉下/浮起
const Z_ORDER_SYNC_INTERVAL: Duration = Duration::from_millis(250);

static LAYOUT_WORKER: WorkerSlot = WorkerSlot::new("taskbar-layout");

type LayoutTsfn =
    ThreadsafeFunction<JsTaskbarLayout, UnknownReturnValue, JsTaskbarLayout, Status, false>;

#[derive(Default, PartialEq)]
struct Pending {
    hwnd: Option<usize>,
    width: Option<i32>,
    reinit: bool,
    stop: bool,
}

/// UIA 阻塞时只保留最新宽度和窗口，任务栏重建与停止信号独立保留
#[derive(Default)]
struct Requests {
    pending: Mutex<Pending>,
    ready: Condvar,
}

impl Requests {
    /// 合并一条命令，锁内不调用窗口或 COM 接口
    /// @param update - 修改尚未处理的请求
    fn post(&self, update: impl FnOnce(&mut Pending)) {
        update(&mut self.pending.lock().unwrap());
        self.ready.notify_one();
    }

    /// 等待新命令或下一次布局重试、层级检查
    /// @param delay - 本轮最长等待时间
    /// @returns 本轮待处理请求，超时返回空请求
    fn take(&self, delay: Duration) -> Pending {
        let (mut pending, _) = self
            .ready
            .wait_timeout_while(self.pending.lock().unwrap(), delay, |p| {
                *p == Pending::default()
            })
            .unwrap();
        std::mem::take(&mut *pending)
    }
}

#[napi]
pub struct TaskbarService {
    requests: Arc<Requests>,
    worker: Arc<Worker>,
}

#[napi]
impl TaskbarService {
    /// 为当前任务栏窗口创建布局服务，旧窗口的扫描完成后再启动
    /// @param callback - 接收当前窗口的可用空间
    /// @returns 可异步停止的布局服务
    #[napi(
        constructor,
        ts_args_type = "callback: (layout: JsTaskbarLayout) => void"
    )]
    #[allow(clippy::needless_pass_by_value)]
    pub fn new(callback: Function<JsTaskbarLayout, UnknownReturnValue>) -> napi::Result<Self> {
        let tsfn = callback
            .build_threadsafe_function::<JsTaskbarLayout>()
            .build_callback(|ctx| Ok(ctx.value))?;

        let requests = Arc::new(Requests::default());
        let queue = Arc::clone(&requests);
        let worker = LAYOUT_WORKER.start(move |worker| worker_loop(&queue, &tsfn, worker));

        Ok(Self { requests, worker })
    }

    /// 嵌入窗口到任务栏
    /// @param hwnd_ptr - Electron 窗口的原生句柄
    #[napi]
    pub fn embed_window_by_ptr(&self, hwnd_ptr: f64) {
        self.requests.post(|p| p.hwnd = Some(hwnd_ptr as usize));
    }

    /// 请求重算可用空间
    /// @param lyric_width - 歌词显示宽度
    #[napi]
    pub fn update(&self, lyric_width: i32) {
        self.requests.post(|p| p.width = Some(lyric_width));
    }

    /// Explorer 重启后重建策略并恢复窗口嵌入
    #[napi]
    pub fn reinit(&self) {
        self.requests.post(|p| p.reinit = true);
    }

    /// 停止服务并恢复任务栏原始状态
    #[napi]
    pub fn stop(&self) {
        self.worker.stop();
        self.requests.post(|p| p.stop = true);
    }
}

impl Drop for TaskbarService {
    /// JS 未显式停止时也取消在途扫描的回调
    fn drop(&mut self) {
        self.stop();
    }
}

/// 处理布局命令，窗口关闭后丢弃在途查询结果
/// @param requests - 当前窗口的待处理请求
/// @param tsfn - 布局结果回调
/// @param worker - 当前窗口的停止状态
fn worker_loop(requests: &Requests, tsfn: &LayoutTsfn, worker: &Worker) {
    const RETRY_MS: [u64; 4] = [50, 150, 300, 600];
    let Some(_com_guard) = ComApartmentGuard::try_init() else {
        return;
    };

    let mut strategy = create_strategy();
    let mut last_hwnd = None;
    let mut last_width = None;
    let mut retries = 0;

    while !worker.stopped() {
        let delay = if retries > 0 {
            Duration::from_millis(RETRY_MS[retries - 1])
        } else {
            Z_ORDER_SYNC_INTERVAL
        };
        let batch = requests.take(delay);
        if batch.stop || worker.stopped() {
            break;
        }
        if batch.reinit {
            // 先还原旧任务栏，再获取新一轮窗口和布局
            drop(strategy.take());
            strategy = create_strategy();
            retries = 0;
        }
        last_hwnd = batch.hwnd.or(last_hwnd);
        last_width = batch.width.or(last_width);
        let Some(strategy) = strategy.as_mut() else {
            continue;
        };
        if (batch.hwnd.is_some() || batch.reinit)
            && let Some(hwnd) = last_hwnd.and_then(take_valid_hwnd)
        {
            strategy.embed_window(hwnd);
        }
        if batch.width.is_none() && !batch.reinit && retries == 0 {
            if batch.hwnd.is_none()
                && let Some(hwnd) = last_hwnd.and_then(take_valid_hwnd)
            {
                sync_z_order(hwnd, strategy.taskbar_hwnd());
            }
            continue;
        }

        let Some(lyric_width) = last_width else {
            continue;
        };
        let layout = strategy.update_layout(LayoutParams { lyric_width });
        if worker.stopped() {
            break;
        }
        // 空间为零仍是有效结果，只有 UIA 扫描失败时才重试
        if let Some(layout) = layout {
            retries = 0;
            tsfn.call(layout.into(), ThreadsafeFunctionCallMode::NonBlocking);
        } else if retries < RETRY_MS.len() {
            retries += 1;
        } else {
            retries = 0;
        }
    }

    if let Some(s) = strategy.as_ref() {
        s.restore();
    }
}

fn create_strategy() -> Option<Box<dyn TaskbarStrategy>> {
    let build_num = get_windows_build_number();

    let (mut primary, mut secondary): (Box<dyn TaskbarStrategy>, Box<dyn TaskbarStrategy>) =
        if build_num >= 22000 {
            (
                Box::new(Win11Strategy::new()),
                Box::new(LegacyStrategy::new()),
            )
        } else {
            (
                Box::new(LegacyStrategy::new()),
                Box::new(Win11Strategy::new()),
            )
        };

    if primary.init() {
        return Some(primary);
    }

    if secondary.init() {
        return Some(secondary);
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 跨进程查询期间收到大量布局变化时，只消费最新尺寸并保留重建请求
    #[test]
    fn coalesces_layout_requests_without_losing_restart_or_stop() {
        let requests = Requests::default();
        requests.post(|p| p.hwnd = Some(101));
        requests.post(|p| p.reinit = true);
        for width in 1..=10_000 {
            requests.post(|p| p.width = Some(width));
        }
        requests.post(|p| p.hwnd = Some(102));
        let batch = requests.take(Duration::ZERO);
        assert_eq!(batch.hwnd, Some(102));
        assert_eq!(batch.width, Some(10_000));
        assert!(batch.reinit);

        requests.post(|p| p.stop = true);
        requests.post(|p| p.width = Some(300));
        let batch = requests.take(Duration::ZERO);
        assert!(batch.stop);
        assert!(!batch.reinit);
        assert!(batch.hwnd.is_none());
    }
}
