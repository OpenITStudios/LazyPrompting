// The workspaces are tabs in one browser profile, separate from the app shell.
// Ordinary persistent chat is the default; Temporary Chat is not a supported workspace mode.
const ORDINARY_CHAT_HOME: &str = "https://chatgpt.com/";
use serde::Serialize;
use tauri::webview::WebviewBuilder;
use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl, Window};

// Compare the live WebView2 memory target instead of caching it in Rust.
// Failed COM reads retain the old best-effort write behavior; no stale state
// can survive a view close/recreate or an unsupported runtime.
#[cfg(windows)]
fn memory_target_needs_update(
    current: Option<webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL>,
    requested: webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL,
) -> bool {
    current != Some(requested)
}

pub(crate) fn set_memory_saving(view: &tauri::Webview, enabled: bool) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        // This is a best-effort hint. Older runtimes can still show and hide views.
        let _ = view.with_webview(move |platform| unsafe {
            if let Ok(webview) = platform
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_19>())
            {
                let level = if enabled {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                };
                let mut observed = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL;
                // If this getter is unavailable or fails, retain the old
                // write attempt rather than remembering an unverified level.
                let actual = webview
                    .MemoryUsageTargetLevel(&mut observed)
                    .ok()
                    .map(|_| observed);
                if memory_target_needs_update(actual, level) {
                    let _ = webview.SetMemoryUsageTargetLevel(level);
                }
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (view, enabled);
}

pub(crate) fn label_for(workspace_id: &str) -> Result<String, String> {
    let number = crate::workspace_id::validate(workspace_id)?;
    Ok(format!("browser-{number}"))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedViewSnapshot {
    pub workspace_id: String,
    pub view_label: String,
    pub mounted: bool,
    pub source: &'static str,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
pub(crate) fn validated_bounds(
    bounds: &ViewBounds,
) -> Result<(LogicalPosition<f64>, LogicalSize<f64>), String> {
    if ![bounds.x, bounds.y, bounds.width, bounds.height]
        .iter()
        .all(|v| v.is_finite())
        || bounds.x < 0.0
        || bounds.y < 0.0
        || bounds.width < 160.0
        || bounds.height < 120.0
        || bounds.x > 10000.0
        || bounds.y > 10000.0
        || bounds.width > 10000.0
        || bounds.height > 10000.0
    {
        return Err("INVALID_VIEW_BOUNDS".into());
    }
    Ok((
        LogicalPosition::new(bounds.x, bounds.y),
        LogicalSize::new(bounds.width, bounds.height),
    ))
}
// One WebView bounds call, preserving the validated logical coordinates.
pub(crate) fn logical_view_rect(
    position: LogicalPosition<f64>,
    size: LogicalSize<f64>,
) -> tauri::Rect {
    tauri::Rect {
        position: position.into(),
        size: size.into(),
    }
}
fn is_selected_provider_temporary_chat_url(url: &tauri::Url) -> bool {
    matches!(
        url.host_str(),
        Some("chatgpt.com" | "www.chatgpt.com" | "chat.openai.com")
    ) && url.query_pairs().any(|(key, _)| {
        key.eq_ignore_ascii_case("temporary-chat")
            || key.eq_ignore_ascii_case("temporary_chat")
            || key.eq_ignore_ascii_case("temporarychat")
    })
}

fn allowed_browser_navigation(url: &tauri::Url) -> bool {
    url.as_str() == "about:blank"
        || (matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some_and(|host| {
                !host.trim_end_matches('.').ends_with(".localhost")
                    && !(cfg!(dev)
                        && matches!(host, "localhost" | "127.0.0.1")
                        && url.port() == Some(1425))
            })
            && url.username().is_empty()
            && url.password().is_none()
            && !is_selected_provider_temporary_chat_url(url))
}
// Host-commanded navigation of the protected chat tab only accepts
// ordinary selected chat service HTTPS addresses. Site-initiated auth redirects keep
// their existing separate WebView navigation callback contract.
fn existing_main_open_would_replace(current: &tauri::Url, requested: Option<&tauri::Url>) -> bool {
    requested.is_some_and(|url| url != current)
}
pub(crate) fn main_chat_target(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && matches!(
            url.host_str(),
            Some("chatgpt.com" | "www.chatgpt.com" | "chat.openai.com")
        )
        && url.port_or_known_default() == Some(443)
        && allowed_browser_navigation(url)
}
pub(crate) fn browser_address(address: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(address.trim()).map_err(|_| "INVALID_BROWSER_ADDRESS")?;
    if address.len() > 2048
        || !matches!(url.scheme(), "http" | "https")
        || !allowed_browser_navigation(&url)
    {
        return Err("INVALID_BROWSER_ADDRESS".into());
    }
    Ok(url)
}

// The operator-approved Companion bundle extends the original composer path.
// Every executable and style asset is byte-pinned before WebView2 admission.
// One extension in the shared normal profile; never a second competing loader.
#[cfg(windows)]
fn verify_operator_composer_assets(extension: &std::path::Path) -> Result<(), &'static str> {
    for (filename, expected) in [
        (
            "manifest.json",
            include_bytes!("../../browser-extension/extension/manifest.json").as_slice(),
        ),
        (
            "companion/core.js",
            include_bytes!("../../browser-extension/extension/companion/core.js").as_slice(),
        ),
        (
            "companion/history-visibility.js",
            include_bytes!("../../browser-extension/extension/companion/history-visibility.js").as_slice(),
        ),
        (
            "companion/usage-meter-signal.js",
            include_bytes!("../../browser-extension/extension/companion/usage-meter-signal.js").as_slice(),
        ),
        (
            "companion/limit-notice.js",
            include_bytes!("../../browser-extension/extension/companion/limit-notice.js").as_slice(),
        ),
        (
            "companion/new-chat.js",
            include_bytes!("../../browser-extension/extension/companion/new-chat.js").as_slice(),
        ),
        (
            "companion/status-resolver.js",
            include_bytes!("../../browser-extension/extension/companion/status-resolver.js").as_slice(),
        ),
        (
            "companion/toolbar.js",
            include_bytes!("../../browser-extension/extension/companion/toolbar.js").as_slice(),
        ),
        (
            "companion/toolbar.css",
            include_bytes!("../../browser-extension/extension/companion/toolbar.css").as_slice(),
        ),
    ] {
        let actual = std::fs::read(extension.join(filename))
            .map_err(|_| "OPERATOR_COMPOSER_ASSET_MISSING")?;
        if actual.as_slice() != expected {
            return Err("OPERATOR_COMPOSER_INTEGRITY_MISMATCH");
        }
    }
    Ok(())
}

// Do not silently redirect an old fixture invocation into the signed-in profile.
#[cfg(windows)]
fn reject_retired_fixture_config() -> Result<(), String> {
    validate_fixture_config(
        std::env::var_os("LAZY_FIXTURE_BRIDGE_ENABLE").as_deref(),
        std::env::var_os("LAZY_FIXTURE_EXTENSION_DIR").as_deref(),
    )
}

#[cfg(windows)]
fn validate_fixture_config(enable: Option<&std::ffi::OsStr>, path: Option<&std::ffi::OsStr>)
    -> Result<(), String> {
    if enable == Some(std::ffi::OsStr::new("1")) || path.is_some() {
        return Err("HELIUM_LEGACY_FIXTURE_UNAVAILABLE".into());
    }
    Ok(())
}

pub(crate) fn create_workspace_view(
    window: &Window,
    label: &str,
    position: LogicalPosition<f64>,
    size: LogicalSize<f64>,
    target: Option<tauri::Url>,
) -> Result<tauri::Webview, String> {
    #[cfg(windows)]
    reject_retired_fixture_config()?;
    let profile = window
        .app_handle()
        .path()
        .app_local_data_dir()
        .map_err(|_| "BROWSER_PROFILE_UNAVAILABLE")?
        .join("browser-profiles")
        .join("browser-01");
    let popup_app = window.app_handle().clone();
    let popup_label = label.to_owned();
    // Existing mounted workspaces are never navigated by tab switching.
    let builder = WebviewBuilder::new(
        label.to_owned(),
        WebviewUrl::External(
            target.unwrap_or_else(|| ORDINARY_CHAT_HOME.parse().expect("valid default URL")),
        ),
    )
    .data_directory(profile)
    .on_permission_request(|view, kind| {
        use tauri::Manager;
        view.app_handle()
            .state::<crate::browser_site_permissions::BrowserSitePermissions>()
            .respond(view.label(), kind)
    })
    .on_download(|view, event| {
        use tauri::Manager;
        let app = view.app_handle().clone();
        app.state::<crate::browser_downloads::DownloadGate>()
            .request(&app, &view, event)
    })
    .focused(false)
    .devtools(false);
    // The normal profile can load the exact source-shipped operator composer
    // only after explicit opt-in. This never dispatches a prompt by itself.
    // All child WebViews share one WebView2 browser profile.
    #[cfg(windows)]
    let operator_composer_enabled = std::env::var("LAZY_OPERATOR_COMPOSER_ENABLE")
            .ok()
            .as_deref()
            == Some("1");
    #[cfg(windows)]
    let builder = if operator_composer_enabled {
        // The NSIS package ships the same byte-verified Companion files.
        // Explicit directory override remains available for source/dev use.
        let path = std::env::var_os("LAZY_OPERATOR_COMPOSER_DIR")
            .map(std::path::PathBuf::from)
            .or_else(|| window.app_handle().path().resource_dir().ok()
                .map(|directory| directory.join("companion")))
            .ok_or("OPERATOR_COMPOSER_PATH_UNAVAILABLE")?;
        let extension =
            std::fs::canonicalize(path).map_err(|_| "OPERATOR_COMPOSER_PATH_INVALID")?;
        if !extension.is_dir() {
            return Err("OPERATOR_COMPOSER_DIRECTORY_REQUIRED".into());
        }
        // Reject substituted or partial bundles before granting extension
        // capabilities in the profile that also holds the user's login.
        verify_operator_composer_assets(&extension).map_err(str::to_owned)?;
        builder
            .browser_extensions_enabled(true)
            .extensions_path(extension)
    } else {
        builder
    };
    let navigation_app = window.app_handle().clone();
    let navigation_label = label.to_owned();
    let builder = builder
        .on_new_window(move |url, _| {
            // New-window requests cannot overwrite the protected chat tab.
            // Offer the allowed URL to the main UI for a separate supporting tab.
            if matches!(url.scheme(), "http" | "https") && allowed_browser_navigation(&url) {
                use tauri::Emitter;
                let workspace=popup_label.get(..10).unwrap_or("")
                    .replacen("browser-","workspace-",1);
                if popup_app.state::<crate::browser_support_tabs::BrowserSupportTabs>()
                    .queue_offer(&workspace,&url,"WEBVIEW_POPUP").is_ok(){
                    if let Some(main)=popup_app.get_webview("main"){
                        // The native registry remains authoritative if the
                        // frontend listener has not mounted yet.
                        let _=main.emit_to(tauri::EventTarget::webview("main"),
                          "browser-new-tab-request",
                          serde_json::json!({"workspaceId":workspace}));
                    }
                }
            }
            tauri::webview::NewWindowResponse::Deny
        })
        .on_page_load(|view, page| {
            use tauri::{Emitter,webview::PageLoadEvent};
            #[cfg(windows)]
            if matches!(page.event(),PageLoadEvent::Started){
                let workspace=view.label().get(..10).unwrap_or("")
                    .replacen("browser-","workspace-",1);
                view.app_handle()
                    .state::<crate::browser_observation::BrowserObservation>()
                    .invalidate_tab(&workspace,view.label());
            }
            #[cfg(windows)]
            if matches!(page.event(),PageLoadEvent::Finished){
                view.app_handle()
                    .state::<crate::browser_observation::BrowserObservation>()
                    .mark_load_finished(view.label());
            }
            if let Some(main) = view.app_handle().get_webview("main") {
                let raw=view.label();
                let workspace=raw.get(..10).unwrap_or("").replacen("browser-","workspace-",1);
                let tab_id=raw.strip_prefix(&format!("{}-tab-",raw.get(..10).unwrap_or("")))
                    .map(|n|format!("tab-{n}")).unwrap_or_else(||"main".into());
                let state=match page.event(){
                    PageLoadEvent::Started=>"LOADING",
                    PageLoadEvent::Finished=>"LOAD_FINISHED_UNVERIFIED",
                };
                let _=main.emit_to(tauri::EventTarget::webview("main"),
                    "browser-load-state",
                    serde_json::json!({"workspaceId":workspace,"tabId":tab_id,"state":state}));

                use tauri::Emitter;
                let workspace = view.label().get(0..10).unwrap_or("")
                    .replacen("browser-", "workspace-", 1);
                let tab_id = view.label().strip_prefix(&format!("{}-tab-", &view.label()[..10]))
                    .map(|s|format!("tab-{s}")).unwrap_or_else(||"main".into());
                let _ = main.emit_to(
                    tauri::EventTarget::webview("main"),
                    "browser-address",
                    serde_json::json!({"workspaceId":workspace,"tabId":tab_id,"url":page.url().as_str()}),
                );
            }
        })
        .on_navigation(move |url|{
            let allowed=allowed_browser_navigation(&url);
            if !allowed{
                use tauri::Emitter;
                let raw=&navigation_label;
                let workspace=raw.get(..10).unwrap_or("").replacen("browser-","workspace-",1);
                let tab_id=raw.strip_prefix(&format!("{}-tab-",raw.get(..10).unwrap_or("")))
                    .map(|n|format!("tab-{n}")).unwrap_or_else(||"main".into());
                if let Some(main)=navigation_app.get_webview("main"){
                    let _=main.emit_to(tauri::EventTarget::webview("main"),
                        "browser-load-state",
                        serde_json::json!({"workspaceId":workspace,"tabId":tab_id,"state":"BLOCKED_BY_POLICY"}));
                }
            }
            allowed
        });
    let view = window
        .add_child(builder, position, size)
        .map_err(|_| "NATIVE_WEBVIEW_MOUNT_FAILED".to_owned())?;
    #[cfg(windows)]
    {
        // NavigationCompleted.IsSuccess=false means an unsuccessful
        // navigation, which can also be an intentional cancellation. Do not
        // claim a DNS/TLS/network cause from this flag alone.
        // Keep every event free of page URLs, response codes and text.
        use tauri::Emitter;
        use webview2_com::NavigationCompletedEventHandler;
        use windows_core::BOOL;
        let app = window.app_handle().clone();
        let name = label.to_owned();
        let registered = view.with_webview(move |platform| unsafe {
            let core = match platform.controller().CoreWebView2() {
                Ok(v) => v,
                Err(_) => return,
            };
            let callback =
                NavigationCompletedEventHandler::create(Box::new(move |_sender, args| {
                    if let Some(args) = args {
                        let mut success = BOOL(0);
                        let outcome = if args.IsSuccess(&mut success).is_ok() {
                            if success.as_bool() {
                                "NAVIGATION_COMPLETED_UNVERIFIED"
                            } else {
                                "NAVIGATION_FAILED_UNCLASSIFIED"
                            }
                        } else {
                            "NAVIGATION_STATUS_UNKNOWN"
                        };
                        let workspace =
                            name.get(..10)
                                .unwrap_or("")
                                .replacen("browser-", "workspace-", 1);
                        let tab = name
                            .strip_prefix(&format!("{}-tab-", name.get(..10).unwrap_or("")))
                            .map(|n| format!("tab-{n}"))
                            .unwrap_or_else(|| "main".into());
                        if let Some(main) = app.get_webview("main") {
                            let _ = main.emit_to(
                                tauri::EventTarget::webview("main"),
                                "browser-network-state",
                                serde_json::json!({
                                    "workspaceId":workspace,"tabId":tab,
                                    "state":outcome
                                }),
                            );
                        }
                    }
                    Ok(())
                }));
            let mut token = 0;
            let _ = core.add_NavigationCompleted(&callback, &mut token);
        });
        if registered.is_err() {
            // A runtime that cannot supply the native completion observer
            // retains the existing unverified lifecycle UI, never fake PASS.
        }
    }
    Ok(view)
}

fn open_workspace_from_mcp(
    app: &tauri::AppHandle,
    workspace: &str,
    label: &str,
    address: Option<&str>,
) -> Result<serde_json::Value, String> {
    use tauri::Emitter;
    let target = address.map(browser_address).transpose()?;
    // A client may ask to open a public URL, but it cannot replace the
    // protected chat WebView with another website. Reuse the desktop's
    // existing human-approved supporting-tab offer instead.
    let external_offer = target.as_ref().filter(|url| !main_chat_target(url));
    let main_target = target.as_ref().filter(|url| main_chat_target(url)).cloned();
    let main = app.get_webview("main").ok_or("MAIN_WEBVIEW_MISSING")?;
    if let Some(view) = app.get_webview(label) {
        if let Some(url) = main_target.as_ref() {
            // An installed client cannot replace an existing selected chat service
            // conversation, even with another ordinary chat URL.
            // Reopening a saved conversation remains a user-owned UI action.
            let current = view.url().map_err(|_| "BROWSER_ADDRESS_UNAVAILABLE")?;
            if existing_main_open_would_replace(&current, Some(url)) {
                return Err("BROWSER_MAIN_TAB_PROTECTED".into());
            }
        }
    } else {
        // Create offscreen so opening a background workspace cannot obscure
        // the operator-selected view. Never launch an external URL in main.
        let view = create_workspace_view(
            &main.window(),
            label,
            LogicalPosition::new(-10000.0, -10000.0),
            LogicalSize::new(320.0, 240.0),
            main_target,
        )?;
        if view.hide().is_err() {
            let _ = view.close();
            return Err("NATIVE_VIEW_HIDE_FAILED".into());
        }
        set_memory_saving(&view, true);
    }
    // Native tab ownership and queued offers are the result. Events are
    // hints only: a frontend that has not mounted its listener can recover
    // the current state with browser_tabs_snapshot/browser_pending_tab_offer.
    if let Some(url) = external_offer {
        main.state::<crate::browser_support_tabs::BrowserSupportTabs>()
            .queue_offer(workspace, url, "MCP_OPEN")?;
    }
    let _ = main.emit_to(
        tauri::EventTarget::webview("main"),
        "browser-opened",
        serde_json::json!({"workspaceId":workspace}),
    );
    if external_offer.is_some() {
        let _ = main.emit_to(
            tauri::EventTarget::webview("main"),
            "browser-new-tab-request",
            serde_json::json!({"workspaceId":workspace}),
        );
    }
    Ok(serde_json::json!({
        "workspaceId":workspace,"open":true,
        "status":if external_offer.is_some(){"OPERATOR_TAB_OFFER_PENDING"}
                 else{"MAIN_CHAT_OPEN_REQUESTED"},
        "navigationVerified":false,"nextPromptAllowed":false
    }))
}
pub(crate) fn control_browser(
    app: &tauri::AppHandle,
    workspace: &str,
    action: &str,
    address: Option<&str>,
) -> Result<serde_json::Value, String> {
    let label = label_for(workspace)?;
    if action == "open" {
        return open_workspace_from_mcp(app, workspace, &label, address);
    }
    let view = app.get_webview(&label).ok_or("BROWSER_CLOSED")?;
    match (action, address) {
        ("navigate", Some(address)) => {
            let target = browser_address(address)?;
            if !main_chat_target(&target) {
                return Err("BROWSER_MAIN_TAB_PROTECTED".into());
            }
            view.navigate(target)
                .map_err(|_| "BROWSER_NAVIGATION_FAILED")?;
            return Ok(serde_json::json!({"workspaceId":workspace,"navigationRequested":true}));
        }
        ("location", None) => {
            let mut url = view.url().map_err(|_| "BROWSER_ADDRESS_UNAVAILABLE")?;
            url.set_query(None);
            url.set_fragment(None);
            return Ok(serde_json::json!({"workspaceId":workspace,"url":url.as_str()}));
        }
        ("back", None) => view.eval("history.back()"),
        ("forward", None) => view.eval("history.forward()"),
        ("reload", None) => view.reload(),
        _ => return Err("INVALID_BROWSER_ACTION".into()),
    }
    .map_err(|_| "BROWSER_NAVIGATION_FAILED")?;
    Ok(serde_json::json!({"workspaceId":workspace,"navigationRequested":true}))
}

#[tauri::command]
pub async fn browser_action(
    webview: tauri::Webview,
    workspace_id: String,
    action: String,
    address: Option<String>,
) -> Result<serde_json::Value, String> {
    ensure_main(&webview)?;
    control_browser(
        webview.app_handle(),
        &workspace_id,
        &action,
        address.as_deref(),
    )
}
fn ensure_main(webview: &tauri::Webview) -> Result<(), String> {
    if webview.label() != "main" {
        Err("INVALID_PARENT_WINDOW".into())
    } else {
        Ok(())
    }
}
#[tauri::command]
pub async fn embedded_view_snapshot(
    webview: tauri::Webview,
    window: Window,
    workspace_id: String,
) -> Result<EmbeddedViewSnapshot, String> {
    ensure_main(&webview)?;
    let label = label_for(&workspace_id)?;
    Ok(EmbeddedViewSnapshot {
        workspace_id,
        mounted: window.get_webview(&label).is_some(),
        view_label: label,
        source: "NATIVE_TAURI_WINDOW_REGISTRY",
    })
}
#[tauri::command]
pub async fn mount_embedded_view(
    webview: tauri::Webview,
    window: Window,
    workspace_id: String,
    bounds: ViewBounds,
    address: Option<String>,
) -> Result<EmbeddedViewSnapshot, String> {
    ensure_main(&webview)?;
    let label = label_for(&workspace_id)?;
    let (position, size) = validated_bounds(&bounds)?;
    let target = address.as_deref().map(browser_address).transpose()?;
    // Hide supporting tabs as well as protected main tabs of other workspaces.
    let tabs = window.state::<crate::browser_support_tabs::BrowserSupportTabs>();
    for n in 1..=10 {
        let id = format!("workspace-{n:02}");
        if id != workspace_id {
            crate::browser_support_tabs::revoke_workspace_grants(window.app_handle(), &id);
        }
        tabs.hide(&window, &id)?;
        let other = format!("browser-{n:02}");
        if other != label {
            if let Some(child) = window.get_webview(&other) {
                child
                    .hide()
                    .map_err(|_| "NATIVE_VIEW_HIDE_FAILED".to_string())?;
                set_memory_saving(&child, true);
            }
        }
    }
    if window.get_webview(&label).is_none() {
        create_workspace_view(&window, &label, position, size, target)?;
    } else if let Some(url) = target {
        window
            .get_webview(&label)
            .ok_or("NATIVE_WEBVIEW_MOUNT_FAILED")?
            .navigate(url)
            .map_err(|_| "BROWSER_NAVIGATION_FAILED")?;
    }
    let view = window
        .get_webview(&label)
        .ok_or("NATIVE_WEBVIEW_MOUNT_FAILED")?;
    view.set_bounds(logical_view_rect(position, size))
        .map_err(|_| "NATIVE_VIEW_BOUNDS_FAILED".to_string())?;
    view.show()
        .map_err(|_| "NATIVE_VIEW_SHOW_FAILED".to_string())?;
    set_memory_saving(&view, false);
    tabs.restore(&window, &workspace_id, position, size)?;
    Ok(EmbeddedViewSnapshot {
        workspace_id,
        view_label: label,
        mounted: true,
        source: "NATIVE_TAURI_WINDOW_REGISTRY",
    })
}

// Resize only the current native view; never navigate, show or change grants.
#[tauri::command]
pub async fn resize_embedded_view(
    webview: tauri::Webview,
    window: Window,
    workspace_id: String,
    bounds: ViewBounds,
) -> Result<EmbeddedViewSnapshot, String> {
    ensure_main(&webview)?;
    let label = label_for(&workspace_id)?;
    let (position, size) = validated_bounds(&bounds)?;
    let main = window.get_webview(&label).ok_or("BROWSER_CLOSED")?;
    let active_label = window
        .state::<crate::browser_support_tabs::BrowserSupportTabs>()
        .active_view_label(&workspace_id)?;
    let support = if active_label != label {
        Some(window.get_webview(&active_label).ok_or("SUPPORT_TAB_MISSING")?)
    } else {
        None
    };
    let rect = logical_view_rect(position, size);
    main.set_bounds(rect)
        .map_err(|_| "NATIVE_VIEW_BOUNDS_FAILED".to_owned())?;
    if let Some(view) = support {
        view.set_bounds(rect)
            .map_err(|_| "SUPPORT_TAB_BOUNDS_FAILED".to_owned())?;
    }
    Ok(EmbeddedViewSnapshot {
        workspace_id, view_label: label, mounted: true,
        source: "NATIVE_TAURI_WINDOW_REGISTRY",
    })
}

#[tauri::command]
pub async fn close_embedded_view(
    webview: tauri::Webview,
    window: Window,
    workspace_id: String,
) -> Result<(), String> {
    ensure_main(&webview)?;
    window
        .state::<crate::browser_support_tabs::BrowserSupportTabs>()
        .close_workspace(&window, &workspace_id)?;
    if let Some(view) = window.get_webview(&label_for(&workspace_id)?) {
        view.close()
            .map_err(|_| "NATIVE_VIEW_CLOSE_FAILED".to_string())?;
    }
    Ok(())
}
#[tauri::command]
pub async fn hide_embedded_views(
    webview: tauri::Webview,
    window: Window,
    next_workspace: Option<String>,
) -> Result<(), String> {
    ensure_main(&webview)?;
    let next_label = next_workspace.as_deref().map(label_for).transpose()?;
    for n in 1..=10 {
        let id = format!("workspace-{n:02}");
        if next_workspace.as_deref() != Some(id.as_str()) {
            crate::browser_support_tabs::revoke_workspace_grants(window.app_handle(), &id);
        }
        window
            .state::<crate::browser_support_tabs::BrowserSupportTabs>()
            .hide(&window, &id)?;
        let label = format!("browser-{n:02}");
        if let Some(view) = window.get_webview(&label) {
            view.hide()
                .map_err(|_| "NATIVE_VIEW_HIDE_FAILED".to_string())?;
            if next_label.as_deref() != Some(label.as_str()) {
                set_memory_saving(&view, true);
            }
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::{
        allowed_browser_navigation, browser_address, label_for, main_chat_target,
        ORDINARY_CHAT_HOME,
    };
    use tauri::Url;
    #[test]
    fn rect_preserves_validated_logical_bounds() {
        let input = super::ViewBounds {
            x: 15.0,
            y: 25.0,
            width: 640.0,
            height: 480.0,
        };
        let (position, size) = super::validated_bounds(&input).unwrap();
        let rect = super::logical_view_rect(position, size);
        match (rect.position, rect.size) {
            (tauri::Position::Logical(p), tauri::Size::Logical(s)) => {
                assert_eq!(p.x, 15.0);
                assert_eq!(p.y, 25.0);
                assert_eq!(s.width, 640.0);
                assert_eq!(s.height, 480.0);
            }
            _ => panic!("view bounds must remain in logical units"),
        }
    }
    #[cfg(windows)]
    #[test]
    fn memory_hint_skips_only_a_confirmed_matching_level() {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW as LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL as NORMAL,
        };
        assert!(!super::memory_target_needs_update(Some(LOW), LOW));
        assert!(!super::memory_target_needs_update(Some(NORMAL), NORMAL));
        assert!(super::memory_target_needs_update(Some(LOW), NORMAL));
        assert!(super::memory_target_needs_update(Some(NORMAL), LOW));
        assert!(super::memory_target_needs_update(None, LOW));
        assert!(super::memory_target_needs_update(None, NORMAL));
    }

    #[test]
    fn installed_open_does_not_replace_an_existing_chat() {
        let current = Url::parse("https://chatgpt.com/c/first").unwrap();
        let same = Url::parse("https://chatgpt.com/c/first").unwrap();
        let different = Url::parse("https://chatgpt.com/c/second").unwrap();
        assert!(!super::existing_main_open_would_replace(&current, None));
        assert!(!super::existing_main_open_would_replace(
            &current,
            Some(&same)
        ));
        assert!(super::existing_main_open_would_replace(
            &current,
            Some(&different)
        ));
    }
    #[test]
    fn host_commanded_main_tab_never_loads_external_sites() {
        for target in [
            "https://example.com/",
            "https://auth.openai.com/",
            "https://chatgpt.com:8443/",
            "http://chatgpt.com/",
        ] {
            let url = Url::parse(target).unwrap();
            assert!(!main_chat_target(&url), "{target}");
        }
        for target in [
            "https://chatgpt.com/",
            "https://chatgpt.com/c/1234abcd-1234-abcd-1234-1234abcd1234",
            "https://chat.openai.com/",
        ] {
            assert!(main_chat_target(&Url::parse(target).unwrap()), "{target}");
        }
    }
    #[test]
    fn workspace_navigation_rejects_shell_and_unsafe_schemes() {
        for url in [
            "tauri://localhost/",
            "https://tauri.localhost/browser-preview.html",
            "https://ipc.localhost/",
            "file:///browser-preview.html",
            "javascript:alert(1)",
            "https://user:password@example.com/",
        ] {
            assert!(!allowed_browser_navigation(&Url::parse(url).unwrap()));
        }
        assert!(allowed_browser_navigation(
            &Url::parse("https://example.com/").unwrap()
        ));
    }
    #[test]
    fn ordinary_chat_default_and_temporary_navigation_are_separate() {
        assert_eq!(ORDINARY_CHAT_HOME, "https://chatgpt.com/");
        for ordinary in [
            "https://chatgpt.com/",
            "https://chatgpt.com/c/1234abcd-1234-abcd-1234-1234abcd1234",
            "https://chatgpt.com/?model=auto",
        ] {
            let url = Url::parse(ordinary).unwrap();
            assert!(
                allowed_browser_navigation(&url),
                "ordinary URL blocked: {ordinary}"
            );
            assert!(browser_address(ordinary).is_ok());
        }
        for temporary in [
            "https://chatgpt.com/?temporary-chat=true",
            "https://chatgpt.com/?model=auto&Temporary-Chat=false",
            "https://www.chatgpt.com/?temporary_chat=1",
            "https://chat.openai.com/?temporaryChat=true",
            "https://chatgpt.com/?temporary%2Dchat=true",
        ] {
            let url = Url::parse(temporary).unwrap();
            assert!(
                !allowed_browser_navigation(&url),
                "Temporary Chat URL allowed: {temporary}"
            );
            assert!(browser_address(temporary).is_err());
        }
        // This guard is specific to the selected provider. It must not change ordinary browsing elsewhere.
        assert!(allowed_browser_navigation(
            &Url::parse("https://example.com/?temporary-chat=true").unwrap()
        ));
    }

    #[cfg(windows)]
    #[test]
    fn retired_fixture_settings_never_select_the_normal_profile() {
        use std::ffi::OsStr;
        assert_eq!(super::validate_fixture_config(None, None), Ok(()));
        assert_eq!(super::validate_fixture_config(Some(OsStr::new("0")), None), Ok(()));
        for (enable, path) in [
            (Some(OsStr::new("1")), None),
            (None, Some(OsStr::new("old-fixture"))),
            (Some(OsStr::new("0")), Some(OsStr::new("old-fixture"))),
        ] {
            assert_eq!(super::validate_fixture_config(enable, path),
                Err("HELIUM_LEGACY_FIXTURE_UNAVAILABLE".into()));
        }
    }

    #[test]
    fn only_ten_canonical_slots() {
        for n in 1..=10 {
            assert_eq!(
                label_for(&format!("workspace-{n:02}")).unwrap(),
                format!("browser-{n:02}")
            );
        }
        for bad in [
            "workspace-00",
            "workspace-11",
            "workspace-1",
            "workspace-01x",
            "other-01",
            "workspace-99",
        ] {
            assert!(label_for(bad).is_err());
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires a Windows desktop session with WebView2"]
    fn webview2_shares_one_browser_profile_and_saves_background_memory() {
        use super::{create_workspace_view, hide_embedded_views, mount_embedded_view, ViewBounds};
        use std::{sync::mpsc, time::Duration};
        use tauri::Manager;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        fn level(view: &tauri::Webview) -> Result<COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL, String> {
            let (tx, rx) = mpsc::channel();
            view.with_webview(move |platform| unsafe {
                let result = platform.controller().CoreWebView2().and_then(|core| {
                    let core = core.cast::<ICoreWebView2_19>()?;
                    let mut level = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL::default();
                    core.MemoryUsageTargetLevel(&mut level)?;
                    Ok(level)
                });
                let _ = tx.send(result.map_err(|e| e.to_string()));
            })
            .map_err(|e| e.to_string())?;
            rx.recv_timeout(Duration::from_secs(5))
                .map_err(|e| e.to_string())?
        }

        let mut context = tauri::generate_context!();
        context.config_mut().identifier =
            format!("com.openitstudios.browsertest-{}", std::process::id());
        context.config_mut().app.windows[0].visible = false;
        let (tx, rx) = mpsc::channel();
        let app = tauri::Builder::default()
            .any_thread()
            .manage(crate::browser_support_tabs::BrowserSupportTabs::default())
            .manage(crate::browser_downloads::DownloadGate::default())
            .manage(crate::browser_site_permissions::BrowserSitePermissions::default())
            .manage(crate::browser_observation::BrowserObservation::default())
            .setup(move |app| {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let result = async {
                        let main = handle.get_webview("main").ok_or("MAIN_WEBVIEW_MISSING")?;
                        let window = main.window();
                        let workspace = "workspace-01".to_owned();
                        let bounds = || ViewBounds {
                            x: 0.0,
                            y: 0.0,
                            width: 320.0,
                            height: 240.0,
                        };
                        let (position, size) = super::validated_bounds(&bounds())?;
                        let blank = Url::parse("about:blank").unwrap();
                        let browser = create_workspace_view(&window, "browser-01",
                            position, size, Some(blank.clone()))?;
                        let origin = Url::parse("https://profile-check.invalid/").unwrap();
                        let cookie =
                            tauri::webview::Cookie::build(("lp_profile_check", "synthetic"))
                                .domain("profile-check.invalid")
                                .path("/")
                                .secure(true)
                                .http_only(true)
                                .build();
                        browser.set_cookie(cookie).map_err(|e| e.to_string())?;
                        for n in 2..=10 {
                            let workspace = format!("workspace-{n:02}");
                            let (position, size) = super::validated_bounds(&bounds())?;
                            create_workspace_view(&window, &super::label_for(&workspace)?,
                                position, size, Some(blank.clone()))?;
                            let tab = handle
                                .get_webview(&format!("browser-{n:02}"))
                                .ok_or("BROWSER_MISSING")?;
                            if !tab
                                .cookies_for_url(origin.clone())
                                .map_err(|e| e.to_string())?
                                .iter()
                                .any(|cookie| {
                                    cookie.name_value() == ("lp_profile_check", "synthetic")
                                })
                            {
                                return Err(format!(
                                    "Browser {n:02} did not share the synthetic login cookie"
                                ));
                            }
                        }
                        if !main
                            .cookies_for_url(origin)
                            .map_err(|e| e.to_string())?
                            .is_empty()
                        {
                            return Err("Shell WebView shared browser data".into());
                        }
                        if crate::goal_runs::approval_owner(&handle)? == 0 {
                            return Err("Goal confirmation has no owner with browser tabs open".into());
                        }
                        hide_embedded_views(main.clone(), window.clone(), None).await?;
                        let background = level(&browser)?;
                        mount_embedded_view(main, window, workspace, bounds(), None).await?;
                        Ok::<_, String>((background, level(&browser)?))
                    }
                    .await;
                    let _ = tx.send(result);
                    handle.exit(0);
                });
                Ok(())
            })
            .build(context)
            .expect("build hidden Windows test window");
        app.run_return(|_, _| {});
        let (background, foreground) = rx.recv().unwrap().unwrap();
        assert_eq!(background, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
        assert_eq!(foreground, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
    }
}
