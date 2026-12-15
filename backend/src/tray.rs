//! Bandeja del sistema (System Tray) nativa de Windows para MON-RED 2.0.
//! Permite iniciar sin consola negra, abrir el Panel de Control / Web / Widget,
//! verificar migraciones, activar/desactivar inicio con Windows y cerrar el servidor.

#[cfg(windows)]
mod win_tray {
    use crate::local_control::{is_autostart_enabled, toggle_autostart};
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::OnceLock;
    use tokio::sync::watch;

    const WM_USER: u32 = 0x0400;
    const WM_TRAYICON: u32 = WM_USER + 1;
    const WM_COMMAND: u32 = 0x0111;
    const WM_DESTROY: u32 = 0x0002;
    const WM_RBUTTONUP: u32 = 0x0205;
    const WM_LBUTTONDBLCLK: u32 = 0x0203;
    const WM_LBUTTONUP: u32 = 0x0202;

    const NIM_ADD: u32 = 0x00000000;
    const NIM_DELETE: u32 = 0x00000002;
    const NIF_MESSAGE: u32 = 0x00000001;
    const NIF_ICON: u32 = 0x00000002;
    const NIF_TIP: u32 = 0x00000004;

    const MF_STRING: u32 = 0x00000000;
    const MF_SEPARATOR: u32 = 0x00000800;
    const MF_CHECKED: u32 = 0x00000008;
    const MF_UNCHECKED: u32 = 0x00000000;
    const TPM_RIGHTALIGN: u32 = 0x0008;
    const TPM_BOTTOMALIGN: u32 = 0x0020;

    const IDM_OPEN_CONTROL: usize = 1000;
    const IDM_OPEN_PANEL: usize = 1001;
    const IDM_OPEN_WIDGET: usize = 1002;
    const IDM_AUTOSTART: usize = 1003;
    const IDM_EXIT: usize = 1004;
    const IDM_PREFLIGHT: usize = 1005;

    type HWND = isize;
    type HINSTANCE = isize;
    type HICON = isize;
    type HMENU = isize;
    type WPARAM = usize;
    type LPARAM = isize;
    type LRESULT = isize;

    #[repr(C)]
    struct POINT {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct MSG {
        hwnd: HWND,
        message: u32,
        w_param: WPARAM,
        l_param: LPARAM,
        time: u32,
        pt: POINT,
    }

    #[repr(C)]
    struct WNDCLASSW {
        style: u32,
        lpfn_wnd_proc: Option<unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT>,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: HINSTANCE,
        h_icon: HICON,
        h_cursor: isize,
        hbr_background: isize,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
    }

    #[repr(C)]
    struct NOTIFYICONDATAW {
        cb_size: u32,
        h_wnd: HWND,
        u_id: u32,
        u_flags: u32,
        u_callback_message: u32,
        h_icon: HICON,
        sz_tip: [u16; 128],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> HINSTANCE;
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassW(lp_wnd_class: *const WNDCLASSW) -> u16;
        fn CreateWindowExW(
            dw_ex_style: u32,
            lp_class_name: *const u16,
            lp_window_name: *const u16,
            dw_style: u32,
            x: i32,
            y: i32,
            n_width: i32,
            n_height: i32,
            h_wnd_parent: HWND,
            h_menu: HMENU,
            h_instance: HINSTANCE,
            lp_param: *mut std::ffi::c_void,
        ) -> HWND;
        fn DefWindowProcW(h_wnd: HWND, msg: u32, w_param: WPARAM, l_param: LPARAM) -> LRESULT;
        fn GetMessageW(lp_msg: *mut MSG, h_wnd: HWND, min: u32, max: u32) -> i32;
        fn TranslateMessage(lp_msg: *const MSG) -> i32;
        fn DispatchMessageW(lp_msg: *const MSG) -> LRESULT;
        fn PostQuitMessage(n_exit_code: i32);
        fn LoadIconW(h_instance: HINSTANCE, lp_icon_name: *const u16) -> HICON;
        fn CreatePopupMenu() -> HMENU;
        fn AppendMenuW(h_menu: HMENU, u_flags: u32, u_id_new_item: usize, lp_new_item: *const u16) -> i32;
        fn TrackPopupMenu(
            h_menu: HMENU,
            u_flags: u32,
            x: i32,
            y: i32,
            n_reserved: i32,
            h_wnd: HWND,
            prc_rect: *const std::ffi::c_void,
        ) -> i32;
        fn DestroyMenu(h_menu: HMENU) -> i32;
        fn GetCursorPos(lp_point: *mut POINT) -> i32;
        fn SetForegroundWindow(h_wnd: HWND) -> i32;
        fn DestroyWindow(h_wnd: HWND) -> i32;
        fn MessageBoxW(h_wnd: HWND, lp_text: *const u16, lp_caption: *const u16, u_type: u32) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn Shell_NotifyIconW(dw_message: u32, lp_data: *mut NOTIFYICONDATAW) -> i32;
        fn ShellExecuteW(
            hwnd: HWND,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    struct TrayContext {
        port: u16,
        shutdown_tx: watch::Sender<bool>,
    }

    static TRAY_CTX: OnceLock<TrayContext> = OnceLock::new();

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn open_url(url: &str) {
        let op = to_wide("open");
        let target = to_wide(url);
        unsafe {
            ShellExecuteW(0, op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), 1);
        }
    }

    fn open_control(port: u16) {
        open_url(&format!("http://localhost:{}/?mode=control", port));
    }

    fn open_panel(port: u16) {
        open_url(&format!("http://localhost:{}", port));
    }

    fn run_preflight_cli() {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        let body = match Command::new(&exe)
            .arg("--preflight")
            .creation_flags(0x08000000)
            .output()
        {
            Ok(o) if o.status.success() => {
                "Preflight OK: migraciones y esquema al día.".to_string()
            }
            Ok(o) => {
                let stderr = String::from_utf8_lossy(&o.stderr);
                let stdout = String::from_utf8_lossy(&o.stdout);
                if !stderr.trim().is_empty() {
                    stderr.trim().to_string()
                } else if !stdout.trim().is_empty() {
                    stdout.trim().to_string()
                } else {
                    "Preflight FALLÓ. Revisa data/preflight-last.json".to_string()
                }
            }
            Err(_) => "No se pudo ejecutar la verificación de migraciones.".to_string(),
        };
        let t = to_wide("MON-RED — Migraciones");
        let b = to_wide(&body);
        unsafe {
            MessageBoxW(0, b.as_ptr(), t.as_ptr(), 0x40);
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_TRAYICON => {
                let ev = (l_param & 0xFFFF) as u32;
                if ev == WM_RBUTTONUP {
                    let hmenu = CreatePopupMenu();
                    if hmenu != 0 {
                        let s_control = to_wide("Abrir panel de control");
                        let s_open = to_wide("Abrir MON-RED (Panel Web)");
                        let s_widget = to_wide("Abrir Widget de Estado de Red");
                        let s_preflight = to_wide("Verificar migraciones");
                        let s_auto = to_wide("Iniciar automaticamente con Windows");
                        let s_exit = to_wide("Detener y Salir de MON-RED");

                        AppendMenuW(hmenu, MF_STRING, IDM_OPEN_CONTROL, s_control.as_ptr());
                        AppendMenuW(hmenu, MF_STRING, IDM_OPEN_PANEL, s_open.as_ptr());
                        AppendMenuW(hmenu, MF_STRING, IDM_OPEN_WIDGET, s_widget.as_ptr());
                        AppendMenuW(hmenu, MF_STRING, IDM_PREFLIGHT, s_preflight.as_ptr());
                        AppendMenuW(hmenu, MF_SEPARATOR, 0, std::ptr::null());
                        let auto_flag = if is_autostart_enabled() {
                            MF_CHECKED
                        } else {
                            MF_UNCHECKED
                        };
                        AppendMenuW(hmenu, MF_STRING | auto_flag, IDM_AUTOSTART, s_auto.as_ptr());
                        AppendMenuW(hmenu, MF_SEPARATOR, 0, std::ptr::null());
                        AppendMenuW(hmenu, MF_STRING, IDM_EXIT, s_exit.as_ptr());

                        let mut pt = POINT { x: 0, y: 0 };
                        GetCursorPos(&mut pt);
                        SetForegroundWindow(hwnd);
                        TrackPopupMenu(
                            hmenu,
                            TPM_RIGHTALIGN | TPM_BOTTOMALIGN,
                            pt.x,
                            pt.y,
                            0,
                            hwnd,
                            std::ptr::null(),
                        );
                        DestroyMenu(hmenu);
                    }
                    return 0;
                } else if ev == WM_LBUTTONUP {
                    // Click izquierdo → panel principal (login / app)
                    if let Some(ctx) = TRAY_CTX.get() {
                        open_panel(ctx.port);
                    }
                    return 0;
                } else if ev == WM_LBUTTONDBLCLK {
                    if let Some(ctx) = TRAY_CTX.get() {
                        open_panel(ctx.port);
                    }
                    return 0;
                }
            }
            WM_COMMAND => {
                let cmd = w_param & 0xFFFF;
                if let Some(ctx) = TRAY_CTX.get() {
                    match cmd {
                        IDM_OPEN_CONTROL => open_control(ctx.port),
                        IDM_OPEN_PANEL => open_panel(ctx.port),
                        IDM_OPEN_WIDGET => {
                            open_url(&format!("http://localhost:{}/?mode=widget", ctx.port))
                        }
                        IDM_PREFLIGHT => run_preflight_cli(),
                        IDM_AUTOSTART => {
                            let _ = toggle_autostart();
                        }
                        IDM_EXIT => {
                            let _ = ctx.shutdown_tx.send(true);
                            DestroyWindow(hwnd);
                        }
                        _ => {}
                    }
                }
                return 0;
            }
            WM_DESTROY => {
                let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
                nid.cb_size = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
                nid.h_wnd = hwnd;
                nid.u_id = 1;
                Shell_NotifyIconW(NIM_DELETE, &mut nid);
                PostQuitMessage(0);
                return 0;
            }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, w_param, l_param)
    }

    pub fn spawn(port: u16, shutdown_tx: watch::Sender<bool>) {
        let _ = TRAY_CTX.set(TrayContext { port, shutdown_tx });
        std::thread::spawn(move || unsafe {
            let hinst = GetModuleHandleW(std::ptr::null());
            let class_name = to_wide("MON_RED_TRAY_CLASS");
            let wc = WNDCLASSW {
                style: 0,
                lpfn_wnd_proc: Some(wnd_proc),
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: 0,
                h_cursor: 0,
                hbr_background: 0,
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_name.as_ptr(),
            };
            RegisterClassW(&wc);

            let title = to_wide("MON-RED");
            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                title.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                hinst,
                std::ptr::null_mut(),
            );
            if hwnd == 0 {
                return;
            }

            // Recurso #1 del ejecutable (mon-red.ico incrustado via app.rc)
            let hicon = LoadIconW(hinst, 1usize as *const u16);

            let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
            nid.cb_size = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
            nid.h_wnd = hwnd;
            nid.u_id = 1;
            nid.u_flags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
            nid.u_callback_message = WM_TRAYICON;
            nid.h_icon = hicon;

            let tip = format!("MON-RED 2.0 — http://localhost:{}", port);
            for (i, ch) in tip.encode_utf16().take(127).enumerate() {
                nid.sz_tip[i] = ch;
            }

            Shell_NotifyIconW(NIM_ADD, &mut nid);

            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }
}

pub fn spawn_tray_icon(port: u16, shutdown_tx: tokio::sync::watch::Sender<bool>) {
    #[cfg(windows)]
    win_tray::spawn(port, shutdown_tx);
    #[cfg(not(windows))]
    {
        let _ = (port, shutdown_tx);
    }
}
