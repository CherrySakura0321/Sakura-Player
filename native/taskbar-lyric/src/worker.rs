//! 同一任务栏窗口重开时，等待上一次跨进程调用退出，只启动最新的一代

use std::sync::{
    Arc, Mutex, Weak,
    atomic::{AtomicBool, Ordering},
};
use std::thread;

type Job = Box<dyn FnOnce(&Worker) + Send>;

struct State {
    running: bool,
    next: Weak<Worker>,
}

pub(crate) struct WorkerSlot {
    name: &'static str,
    state: Mutex<State>,
}

pub(crate) struct Worker {
    stopped: AtomicBool,
    job: Mutex<Option<Job>>,
}

impl WorkerSlot {
    /// 为任务栏的一类跨进程操作保留独立的执行位置
    /// @param name - 可在系统句柄跟踪中识别的线程名
    pub(crate) const fn new(name: &'static str) -> Self {
        Self {
            name,
            state: Mutex::new(State {
                running: false,
                next: Weak::new(),
            }),
        }
    }

    /// 安排一次窗口任务，旧线程阻塞时替换待启动的任务，不阻塞主线程
    /// @param job - 在独立线程中执行的工作
    /// @returns 本次任务的停止句柄
    pub(crate) fn start(&'static self, job: impl FnOnce(&Worker) + Send + 'static) -> Arc<Worker> {
        let worker = Arc::new(Worker {
            stopped: AtomicBool::new(false),
            job: Mutex::new(Some(Box::new(job))),
        });
        let mut state = self.state.lock().unwrap();
        if state.running {
            let superseded = state.next.upgrade();
            state.next = Arc::downgrade(&worker);
            drop(state);
            if let Some(previous) = superseded {
                previous.stop();
            }
        } else {
            state.running = true;
            drop(state);
            self.launch(Arc::clone(&worker));
        }
        worker
    }

    /// 使用新线程隔离本轮 COM 环境与可能残留的退出消息
    /// @param worker - 可以在启动前被取消的任务
    fn launch(&'static self, worker: Arc<Worker>) {
        let release = Release(self);
        thread::Builder::new()
            .name(self.name.to_owned())
            .spawn(move || {
                let _release = release;
                let job = worker.job.lock().unwrap().take();
                if let Some(job) = job
                    && !worker.stopped()
                {
                    job(&worker);
                }
            })
            .expect("启动任务栏线程失败");
    }
}

struct Release(&'static WorkerSlot);

impl Drop for Release {
    /// 旧调用返回或异常退出后移交执行权，已销毁的窗口不再启动
    fn drop(&mut self) {
        let mut state = self.0.state.lock().unwrap();
        if let Some(next) = std::mem::take(&mut state.next).upgrade()
            && !next.stopped()
        {
            drop(state);
            self.0.launch(next);
        } else {
            state.running = false;
        }
    }
}

impl Worker {
    /// 立即释放尚未启动的闭包及其回调，在途调用返回后可检查停止标志
    pub(crate) fn stop(&self) {
        self.stopped.store(true, Ordering::Release);
        self.job.lock().unwrap().take();
    }

    /// 判断当前窗口是否已请求停止
    pub(crate) fn stopped(&self) -> bool {
        self.stopped.load(Ordering::Acquire)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::mpsc, time::Duration};

    /// 模拟旧窗口卡在 UIA 调用，新窗口只允许最后一个有效任务接手
    #[test]
    fn blocked_worker_releases_only_the_latest_request() {
        static SLOT: WorkerSlot = WorkerSlot::new("taskbar-test-handoff");
        let (started, ready) = mpsc::channel();
        let (resume, blocked) = mpsc::channel();
        let (send, recv) = mpsc::channel();
        let (exited, stopped) = mpsc::channel();
        let old = SLOT.start(move |worker| {
            started.send(()).unwrap();
            blocked.recv().unwrap();
            exited.send(worker.stopped()).unwrap();
        });
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        old.stop();

        let mut retained = Vec::new();
        for n in 0..32 {
            let callback = send.clone();
            retained.push(SLOT.start(move |_| callback.send(n).unwrap()));
        }
        let _latest = SLOT.start(move |_| send.send(32).unwrap());
        assert!(retained.iter().all(|worker| worker.stopped()));
        assert!(recv.try_recv().is_err());
        resume.send(()).unwrap();
        assert!(stopped.recv_timeout(Duration::from_secs(5)).unwrap());
        assert_eq!(recv.recv_timeout(Duration::from_secs(5)).unwrap(), 32);
        assert_eq!(
            recv.recv_timeout(Duration::from_secs(5)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }

    /// 取消尚未执行的窗口时应立即释放回调，不必等待前一轮的跨进程调用
    #[test]
    fn stop_drops_pending_callback_before_unblock() {
        static SLOT: WorkerSlot = WorkerSlot::new("taskbar-test-stop");
        let (resume, blocked) = mpsc::channel();
        let _old = SLOT.start(move |_| blocked.recv().unwrap());
        let (send, recv) = mpsc::channel();
        let pending = SLOT.start(move |_| send.send(()).unwrap());
        pending.stop();
        pending.stop();
        assert_eq!(recv.try_recv(), Err(mpsc::TryRecvError::Disconnected));
        resume.send(()).unwrap();
    }
}
