#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

#[cfg(target_os = "linux")]
mod desktop_entry;
mod engine;
mod external;
mod file_manager;
mod formportal_paths;
mod instance;
mod launch;
mod opens;
mod packaged;
mod reveal;
#[cfg(target_os = "linux")]
mod system_wayland;
mod text_edit;
mod titlebar;
mod traffic_lights;
mod ui_scale;
mod updater;
mod window_state;
mod window_store;

const FALLBACK_SIZE: (f64, f64) = (1323.0, 860.0);
const MIN_SIZE: (f64, f64) = (980.0, 640.0);
const SCREEN_FRACTION: f64 = 0.9;

#[cfg(target_os = "linux")]
const DESKTOP: desktop_entry::Spec = desktop_entry::Spec {
    id: "ai.nodemode.formcraft",
    name: "FormCraft",
    comment: "FormCraft is a generation studio for images, video, audio, 3D and worlds: canvases, 3D scenes, moodboards and a multi-track timeline, on your own keys.",
    categories: "Graphics;2DGraphics;3DGraphics;",
};

#[cfg(target_os = "linux")]
#[tauri::command]
fn desktop_entry_status(app: tauri::AppHandle, state: tauri::State<'_, desktop_entry::DesktopEntry>) -> desktop_entry::Status {
    desktop_entry::status(&app, &state, &DESKTOP)
}

#[cfg(target_os = "linux")]
#[tauri::command]
fn desktop_entry_set(app: tauri::AppHandle, state: tauri::State<'_, desktop_entry::DesktopEntry>, on: bool) -> Result<desktop_entry::Status, String> {
    desktop_entry::set_enabled(&app, &DESKTOP, on)?;
    Ok(desktop_entry::status(&app, &state, &DESKTOP))
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn desktop_entry_status() -> serde_json::Value {
    serde_json::json!({ "outcome": "none", "appimage": false, "enabled": false, "path": "" })
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn desktop_entry_set(on: bool) -> serde_json::Value {
    let _ = on;
    desktop_entry_status()
}

fn close_splash(handle: &tauri::AppHandle) {
    if let Some(splash) = handle.get_webview_window("splash") {
        let _ = splash.close();
    }
}

fn fail(handle: &tauri::AppHandle, message: String) {
    eprintln!("formcraft: {message}");
    if let Some(splash) = handle.get_webview_window("splash") {
        let _ = splash.hide();
    }
    handle
        .dialog()
        .message(message)
        .title("FormCraft")
        .kind(MessageDialogKind::Error)
        .blocking_show();
    close_splash(handle);
    engine::stop(handle);
    handle.exit(1);
}

fn window_size(handle: &tauri::AppHandle, place: &window_state::Place) -> (f64, f64) {
    if place.width > 0.0 {
        return (place.width, place.height);
    }
    handle
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| {
            let logical = monitor.size().to_logical::<f64>(monitor.scale_factor());
            (logical.width * SCREEN_FRACTION, logical.height * SCREEN_FRACTION)
        })
        .unwrap_or(FALLBACK_SIZE)
}

fn open_main(handle: &tauri::AppHandle, port: u16) {
    let Ok(url) = format!("http://127.0.0.1:{port}/").parse::<tauri::Url>() else {
        return fail(handle, "The formcraft engine reported an address the window cannot open.".to_string());
    };
    let place = window_state::load(handle);
    let (width, height) = window_size(handle, &place);
    let bar = titlebar::mode(&engine::data_dir(handle));
    let builder = WebviewWindowBuilder::new(handle, "main", WebviewUrl::External(url))
        .title("FormCraft")
        .decorations(bar != "own")
        .initialization_script(window_store::script(handle, &format!("http://127.0.0.1:{port}")))
        .initialization_script(&titlebar::script(bar))
        .visible(reveal::BUILD_VISIBLE)
        .background_color(reveal::BACKGROUND)
        .inner_size(width, height)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .disable_drag_drop_handler()
        .on_navigation(move |target| {
            target.scheme() == "http" && target.host_str() == Some("127.0.0.1") && target.port() == Some(port)
        });
    let builder = if place.width > 0.0 { builder.position(place.x, place.y) } else { builder.center() };
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    let builder = builder.on_page_load(|window, payload| {
        ui_scale::apply(window.as_ref());
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
            opens::hold(window.app_handle());
        }
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            traffic_lights::place(&window.as_ref().window());
        }
    });
    match builder.build() {
        Ok(window) => {
            reveal::conceal(&window);
            traffic_lights::place(&window.as_ref().window());
            window_state::restore(&window, &place);
        }
        Err(_) => fail(handle, "The formcraft window could not be opened. Please relaunch the app.".to_string()),
    }
}

fn boot(handle: tauri::AppHandle) {
    match engine::start(&handle) {
        Ok(port) => open_main(&handle, port),
        Err(reason) => fail(&handle, format!("The formcraft engine failed to start. Please relaunch the app.\n\n{reason}")),
    }
}

fn main() {
    let argv: Vec<String> = std::env::args().collect();
    if let Some(rest) = packaged::mcp_words(&argv[1.min(argv.len())..]) {
        std::process::exit(packaged::run_mcp(rest));
    }
    #[cfg(target_os = "linux")]
    system_wayland::use_system_wayland();
    reveal::mark_launch();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "linux")]
    let builder = builder.manage(desktop_entry::DesktopEntry::default());
    let app = builder
        .plugin(instance::plugin())
        .manage(engine::Engine::default())
        .manage(opens::Queue::default())
        .manage(window_state::Memory::default())
        .on_window_event(|window, event| {
            window_state::track(window, event);
            if window.label() == "main"
                && matches!(event, WindowEvent::Resized(_) | WindowEvent::Focused(_) | WindowEvent::ThemeChanged(_) | WindowEvent::ScaleFactorChanged { .. })
            {
                traffic_lights::place(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            reveal::app_ready,
            traffic_lights::set_window_title,
            text_edit::text_edit,
            engine::engine_info,
            file_manager::reveal_path,
            external::open_url,
            external::pick_folder,
            external::pick_save_path,
            external::pick_open_path,
            launch::find_family_app,
            launch::launch_app_with_path,
            opens::take_open_paths,
            updater::app_restart,
            updater::updater_ready,
            desktop_entry_status,
            desktop_entry_set,
            ui_scale::ui_scale_get,
            ui_scale::ui_scale_set,
            window_store::window_store_set
        ])
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            desktop_entry::sync(app.handle(), &DESKTOP);
            let handle = app.handle().clone();
            reveal::round_splash(&handle);
            opens::push(&handle, opens::from_args(&std::env::args().collect::<Vec<_>>(), None));
            std::thread::spawn(move || boot(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the formcraft app");

    app.run(|handle, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            opens::push(handle, opens::from_urls(urls));
            opens::bring_forward(handle);
        }
        if let RunEvent::ExitRequested { code: None, api, .. } = &event {
            if let Some(main) = handle.get_webview_window("main").filter(|w| w.is_visible().unwrap_or(false)) {
                api.prevent_exit();
                let _ = main.close();
            }
        }
        if let RunEvent::Exit = event {
            window_state::flush(handle);
            engine::stop(handle);
        }
    });
}
