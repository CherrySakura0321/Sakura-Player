use windows::Win32::{
    Foundation::HWND,
    UI::WindowsAndMessaging::{
        GW_HWNDPREV, GWL_EXSTYLE, GWL_STYLE, GetWindow, GetWindowLongPtrW, HWND_TOPMOST, IsWindow,
        SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos, WINDOW_EX_STYLE,
        WINDOW_STYLE, WS_CAPTION, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_SYSMENU, WS_THICKFRAME,
    },
};

use crate::utils::modify_window_long;

mod win10;
mod win11;

/// 将歌词配置为独立的无焦点工具窗口，跨进程设置父窗口或所有者都会关联输入队列
/// @param lyric - 播放器的歌词窗口
/// @param taskbar - 仅用于比对层级的任务栏窗口
/// @returns 任务栏存在且已请求同步层级时返回真
pub(super) fn embed_child_window(lyric: HWND, taskbar: HWND) -> bool {
    if !unsafe { IsWindow(Some(taskbar)) }.as_bool() {
        return false;
    }

    // SAFETY: 只修改调用方验证过的播放器窗口，不写入 Explorer 的窗口属性
    unsafe {
        modify_window_long(lyric, GWL_STYLE, |raw_style| {
            let style = WINDOW_STYLE(raw_style);
            let mask = WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU;
            (style & !mask).0
        });

        modify_window_long(lyric, GWL_EXSTYLE, |raw_style| {
            let ex_style = WINDOW_EX_STYLE(raw_style);
            (ex_style | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE).0
        });
    }
    sync_z_order(lyric, taskbar);
    true
}

/// 异步跟随任务栏的置顶状态，全屏应用前台时让歌词一起退到下层
/// @param child_wnd - 独立的歌词窗口
/// @param taskbar - 当前任务栏窗口
pub fn sync_z_order(child_wnd: HWND, taskbar: HWND) {
    // SAFETY: Explorer 重建期间不使用失效的任务栏作为层级参照
    unsafe {
        if !IsWindow(Some(taskbar)).as_bool() {
            return;
        }
        let is_topmost =
            |hwnd: HWND| GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
        let taskbar_topmost = is_topmost(taskbar);
        let in_place = if taskbar_topmost {
            // 置顶层窗口很少，从任务栏往上找歌词窗口代价可忽略
            let mut above = GetWindow(taskbar, GW_HWNDPREV);
            loop {
                match above {
                    Ok(hwnd) if hwnd == child_wnd => break true,
                    Ok(hwnd) => above = GetWindow(hwnd, GW_HWNDPREV),
                    Err(_) => break false,
                }
            }
        } else {
            !is_topmost(child_wnd)
        };
        if in_place {
            return;
        }
        let insert_after = if taskbar_topmost {
            HWND_TOPMOST
        } else {
            taskbar
        };
        let _ = SetWindowPos(
            child_wnd,
            Some(insert_after),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        );
    }
}

pub use win10::LegacyStrategy;
pub use win11::Win11Strategy;

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, GW_OWNER, HWND_NOTOPMOST, WS_POPUP,
        },
        core::w,
    };

    /// 使用隐藏的测试窗口模拟任务栏重建与全屏切换，不接触桌面外壳
    #[test]
    fn lyrics_follow_topmost_without_sharing_an_owner() {
        // SAFETY: 窗口由测试线程创建并在同一线程释放
        unsafe {
            let window = |style| {
                CreateWindowExW(
                    style,
                    w!("STATIC"),
                    None,
                    WS_POPUP,
                    0,
                    0,
                    1,
                    1,
                    None,
                    None,
                    None,
                    None,
                )
                .unwrap()
            };
            let mut bar = window(WS_EX_TOPMOST);
            let lyric = window(WINDOW_EX_STYLE::default());
            for restart in [false, true] {
                if restart {
                    bar = window(WS_EX_TOPMOST);
                }
                assert!(embed_child_window(lyric, bar));
                assert!(GetWindow(lyric, GW_OWNER).is_err());
                for (order, expected) in [(HWND_TOPMOST, true), (HWND_NOTOPMOST, false)] {
                    SetWindowPos(
                        bar,
                        Some(order),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                    )
                    .unwrap();
                    sync_z_order(lyric, bar);
                    let style = WINDOW_EX_STYLE(GetWindowLongPtrW(lyric, GWL_EXSTYLE) as u32);
                    assert_eq!(style.contains(WS_EX_TOPMOST), expected);
                    assert!(style.contains(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE));
                }
                DestroyWindow(bar).unwrap();
                assert!(IsWindow(Some(lyric)).as_bool());
            }
            DestroyWindow(lyric).unwrap();
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct LayoutParams {
    pub lyric_width: i32,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn union(&mut self, other: &Self) {
        if self.width == 0 && self.height == 0 {
            *self = *other;
            return;
        }
        if other.width == 0 && other.height == 0 {
            return;
        }

        let my_right = self.x + self.width;
        let my_bottom = self.y + self.height;
        let other_right = other.x + other.width;
        let other_bottom = other.y + other.height;

        let new_left = self.x.min(other.x);
        let new_top = self.y.min(other.y);
        let new_right = my_right.max(other_right);
        let new_bottom = my_bottom.max(other_bottom);

        self.x = new_left;
        self.y = new_top;
        self.width = new_right - new_left;
        self.height = new_bottom - new_top;
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct AvailableSpace {
    pub left: Rect,
    pub right: Rect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemType {
    Win10,
    Win11,
}

#[derive(Debug, Clone, Copy)]
pub struct ExtraLayoutInfo {
    pub system_type: SystemType,
    pub is_centered: bool,
    /// 任务栏是否为浅色主题（读自 `SystemUsesLightTheme`）
    pub is_light: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct TaskbarLayout {
    pub space: AvailableSpace,
    pub extra: ExtraLayoutInfo,
}

pub trait TaskbarStrategy {
    fn init(&mut self) -> bool;
    fn embed_window(&self, child_hwnd: HWND) -> bool;
    fn taskbar_hwnd(&self) -> HWND;
    fn update_layout(&mut self, params: LayoutParams) -> Option<TaskbarLayout>;
    fn restore(&self);
}
