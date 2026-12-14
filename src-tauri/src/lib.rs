use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(any(target_os = "macos", target_os = "ios"))]
use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;

/// Files the app was asked to open (double-clicked .mprezi / .mpsab files), waiting for the window to pick them up
/// (as in Matekos Doksi). `listener_ready`: a window has asked for them once, so later requests (macOS) can be sent
/// to a window directly instead of waiting here.
struct OpenedFilesState {
    queue: Vec<String>,
    #[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
    listener_ready: bool,
}

impl OpenedFilesState {
    fn new(initial: Vec<String>) -> Self {
        Self { queue: initial, listener_ready: false }
    }

    fn take(&mut self) -> Vec<String> {
        self.listener_ready = true;
        std::mem::take(&mut self.queue)
    }

    #[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
    fn enqueue(&mut self, paths: &[String]) {
        self.queue.extend(paths.iter().cloned());
        if self.queue.len() > 32 {
            let drain = self.queue.len() - 32;
            self.queue.drain(..drain);
        }
    }
}

struct OpenedFiles(Mutex<OpenedFilesState>);

/// The number of the next extra window (`win-1`, `win-2`, …; the first window is `main`).
static NEXT_WIN: AtomicU64 = AtomicU64::new(1);

#[tauri::command]
fn take_opened_files(state: tauri::State<OpenedFiles>) -> Vec<String> {
    state.0.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// The page a new window loads: the app itself, with `?action=new` (a new presentation) or `?open=<path>` (a file).
/// Anything else is ignored, so the window can never load another page.
fn new_window_url(query: Option<&str>) -> String {
    match query {
        Some(q) if q == "?action=new" || (q.starts_with("?open=") && q.len() > 6 && !q.contains('#')) => format!("index.html{q}"),
        _ => "index.html".to_string(),
    }
}

/// Opens another, independent window of the app (File menu: a new presentation, or a presentation from the open
/// submenu), as in Matekos Doksi. It must be `async`: Tauri then builds the window off the Windows WebView2 main
/// thread (a synchronous command would deadlock in `build()`).
#[tauri::command]
async fn open_new_window(app: tauri::AppHandle, query: Option<String>) -> Result<String, String> {
    let label = format!("win-{}", NEXT_WIN.fetch_add(1, Ordering::Relaxed));
    tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App(new_window_url(query.as_deref()).into()))
        .title("Matekos Prezi")
        .inner_size(1440.0, 900.0)
        .min_inner_size(640.0, 520.0)
        .theme(Some(tauri::Theme::Dark))
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(label)
}

/// Writes a file so that a crash, a power cut or a full disk in the middle of saving can never ruin the previous
/// version: the new content goes into a temporary file next to it (a name of its own, so two windows never share
/// it), is flushed to the disk, and then takes the place of the old file in one step (on Windows too: `rename`
/// replaces an existing file).
fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let dir = match path.parent() {
        Some(d) if !d.as_os_str().is_empty() => d.to_path_buf(),
        _ => PathBuf::from("."),
    };
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "hiányzó fájlnév"))?
        .to_string_lossy()
        .to_string();
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let tmp = dir.join(format!(".{name}.{stamp}.tmp"));
    let result = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);
        // OneDrive, an antivirus or the search indexer may hold the old file for a moment: a few tries
        let mut tries = 0;
        loop {
            match fs::rename(&tmp, path) {
                Ok(()) => return Ok(()),
                Err(e) if tries < 5 && e.kind() == io::ErrorKind::PermissionDenied => {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(150));
                }
                Err(e) => return Err(e),
            }
        }
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result?;
    #[cfg(unix)]
    if let Ok(d) = fs::File::open(&dir) {
        let _ = d.sync_all(); // the new directory entry is on the disk too
    }
    Ok(())
}

/// Splits the raw body of `save_file`: 4 bytes (little endian) path length, the path (UTF-8), then the file.
fn split_body(body: &[u8]) -> Result<(String, &[u8]), String> {
    if body.len() < 4 {
        return Err("hibás mentési kérés".into());
    }
    let n = u32::from_le_bytes([body[0], body[1], body[2], body[3]]) as usize;
    if body.len() < 4 + n {
        return Err("hibás mentési kérés".into());
    }
    let path = String::from_utf8(body[4..4 + n].to_vec()).map_err(|_| "hibás fájlnév".to_string())?;
    Ok((path, &body[4 + n..]))
}

/// Save a presentation or template file (raw bytes) – only a file the user chose (save / open dialog, double-click)
/// may be written.
#[tauri::command]
fn save_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("hibás mentési kérés".into());
    };
    let (path, data) = split_body(body)?;
    let p = PathBuf::from(&path);
    if !app.fs_scope().is_allowed(&p) {
        return Err("Ehhez a fájlhoz a programnak nincs hozzáférése. Mentsd a „Mentés másként” paranccsal.".into());
    }
    write_atomic(&p, data).map_err(|e| e.to_string())
}

/// Rename the presentation's own file (the title box): only to a new name in the same folder, with the same extension.
#[tauri::command]
fn rename_document(app: tauri::AppHandle, from: String, to: String) -> Result<(), String> {
    let (f, t) = (PathBuf::from(&from), PathBuf::from(&to));
    if !app.fs_scope().is_allowed(&f) {
        return Err("Ehhez a fájlhoz a programnak nincs hozzáférése.".into());
    }
    let ext = |p: &Path| p.extension().map(|e| e.to_string_lossy().to_lowercase());
    if f.parent() != t.parent() || ext(&f) != ext(&t) || t.file_name().is_none() {
        return Err("A fájl csak ugyanabban a mappában nevezhető át.".into());
    }
    if t.exists() {
        return Err(format!(
            "Ebben a mappában már van „{}” nevű fájl.",
            t.file_name().unwrap().to_string_lossy()
        ));
    }
    fs::rename(&f, &t).map_err(|e| e.to_string())?;
    app.fs_scope().allow_file(&t).map_err(|e| e.to_string())?;
    Ok(())
}

/// Is this the app's own kind of file (a presentation or a template) that exists on the disk?
fn own_file(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase());
    matches!(ext.as_deref(), Some("mprezi") | Some("mpsab")) && p.is_file()
}

/// A presentation or template file the app itself remembers (recent list, the one being edited, a template in use)
/// but may not reach any more – a file from before the update, when the app could read anything: it is allowed again
/// (and remembered by the persisted scope). Only existing .mprezi / .mpsab files, nothing else on the disk.
#[tauri::command]
fn allow_own_file(app: tauri::AppHandle, path: String) -> bool {
    let p = PathBuf::from(&path);
    if app.fs_scope().is_allowed(&p) {
        return true;
    }
    own_file(&p) && app.fs_scope().allow_file(&p).is_ok()
}

/// When the file was last changed (milliseconds), to notice that another window or program changed it since it was
/// opened or saved here. None when it cannot be read.
#[tauri::command]
fn file_stamp(app: tauri::AppHandle, path: String) -> Option<u64> {
    let p = PathBuf::from(&path);
    if !app.fs_scope().is_allowed(&p) {
        return None;
    }
    let m = fs::metadata(&p).ok()?.modified().ok()?;
    Some(m.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// The clipboard as RTF (empty when there is none). Word puts MathType equations on the clipboard only as embedded
/// objects: their data is in the RTF version of the copied text, which the webview does not show to the page on the
/// Mac (and not always on Windows). Pasting reads it from here and turns the equations into formulas.
#[tauri::command]
async fn clipboard_rtf() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(o) = std::process::Command::new("pbpaste").args(["-Prefer", "rtf"]).output() {
            let s = String::from_utf8_lossy(&o.stdout).to_string();
            if s.starts_with("{\\rtf") {
                return s;
            }
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(o) = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Format Text -TextFormatType Rtf -Raw"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let s = String::from_utf8_lossy(&o.stdout).to_string();
            if s.starts_with("{\\rtf") {
                return s;
            }
        }
    }
    String::new()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Windows / Linux: a double-clicked document arrives as a command-line argument
    let files: Vec<String> = std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .collect();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // the files the user chose stay usable after a restart (recent presentations, the one being edited)
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_opener::init())
        .manage(OpenedFiles(Mutex::new(OpenedFilesState::new(files.clone()))))
        .invoke_handler(tauri::generate_handler![take_opened_files, save_file, rename_document, file_stamp, allow_own_file, clipboard_rtf, open_new_window])
        .build(tauri::generate_context!())
        .expect("error while running Matekos Prezi");

    // the program may read (and save) exactly the files it was asked to open – nothing else on the disk
    for f in &files {
        let _ = app.fs_scope().allow_file(f);
    }

    app.run(|handle, event| {
        // macOS: documents arrive as an "open files" event (also while the app is already running)
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &event {
            let paths: Vec<String> = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| p.to_string_lossy().to_string())
                .collect();
            for p in &paths {
                let _ = handle.fs_scope().allow_file(p);
            }
            // one window gets the files (the one in front, or else the first one) – not every open window
            if let Some(state) = handle.try_state::<OpenedFiles>() {
                let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
                let wins = handle.webview_windows();
                let target = if guard.listener_ready {
                    wins.values()
                        .find(|w| w.is_focused().unwrap_or(false))
                        .cloned()
                        .or_else(|| handle.get_webview_window("main"))
                        .or_else(|| wins.values().next().cloned())
                } else {
                    None
                };
                match target {
                    Some(win) if !paths.is_empty() => {
                        drop(guard);
                        let _ = win.set_focus();
                        let _ = handle.emit_to(win.label(), "open-files", paths);
                    }
                    _ => guard.enqueue(&paths),
                }
            }
        }
        let _ = (&handle, &event);
    });
}

#[cfg(test)]
mod tests {
    use super::{new_window_url, own_file, split_body, write_atomic, OpenedFilesState};
    use std::fs;

    #[test]
    fn atomic_write_replaces_the_file_and_leaves_no_temporary_file() {
        let dir = std::env::temp_dir().join(format!("mprezi-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("próba bemutató.mprezi");
        write_atomic(&p, b"first").unwrap();
        write_atomic(&p, "második – ő ű".as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "második – ő ű");
        let left: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left.len(), 1, "temporary files left behind: {left:?}");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_write_keeps_the_old_file() {
        let dir = std::env::temp_dir().join(format!("mprezi-test2-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("a.mprezi");
        fs::write(&p, "old").unwrap();
        // the target is a directory now: the swap fails, the old content (here: the directory) is untouched
        let bad = dir.join("folder.mprezi");
        fs::create_dir_all(bad.join("inside")).unwrap();
        assert!(write_atomic(&bad, b"new").is_err());
        assert!(bad.join("inside").exists());
        assert_eq!(fs::read_to_string(&p).unwrap(), "old");
        let tmp: Vec<_> = fs::read_dir(&dir).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(tmp.is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_existing_presentations_and_templates_are_allowed_again() {
        let dir = std::env::temp_dir().join(format!("mprezi-test3-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for f in ["óra.mprezi", "SABLON.MPSAB", "jelszavak.txt", "x.mprezi.exe"] {
            fs::write(dir.join(f), "x").unwrap();
        }
        assert!(own_file(&dir.join("óra.mprezi")));
        assert!(own_file(&dir.join("SABLON.MPSAB")));
        assert!(!own_file(&dir.join("jelszavak.txt")));
        assert!(!own_file(&dir.join("x.mprezi.exe")));
        assert!(!own_file(&dir.join("nincs.mprezi")));              // not on the disk
        fs::create_dir_all(dir.join("mappa.mprezi")).unwrap();
        assert!(!own_file(&dir.join("mappa.mprezi")));             // a folder
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_save_request_carries_path_and_bytes() {
        let path = "C:\\Tanár\\óra – 1.mprezi";
        let mut body = (path.len() as u32).to_le_bytes().to_vec();
        body.extend_from_slice(path.as_bytes());
        body.extend_from_slice(&[0, 1, 2, 255]);
        let (p, d) = split_body(&body).unwrap();
        assert_eq!(p, path);
        assert_eq!(d, &[0, 1, 2, 255]);
        assert!(split_body(&[9, 0, 0, 0, 1]).is_err());
    }

    #[test]
    fn a_new_window_loads_only_the_app_itself() {
        assert_eq!(new_window_url(None), "index.html");
        assert_eq!(new_window_url(Some("?action=new")), "index.html?action=new");
        assert_eq!(new_window_url(Some("?open=C%3A%5Ca.mprezi")), "index.html?open=C%3A%5Ca.mprezi");
        assert_eq!(new_window_url(Some("?open=")), "index.html");
        assert_eq!(new_window_url(Some("https://example.com")), "index.html");
        assert_eq!(new_window_url(Some("/../x.html")), "index.html");
        assert_eq!(new_window_url(Some("?open=a#b")), "index.html");
    }

    #[test]
    fn opened_files_wait_for_the_first_window_and_are_capped() {
        let mut st = OpenedFilesState::new(vec!["a.mprezi".into()]);
        assert!(!st.listener_ready);
        st.enqueue(&["b.mprezi".into()]);
        assert_eq!(st.take(), vec!["a.mprezi", "b.mprezi"]);
        assert!(st.listener_ready);
        assert!(st.take().is_empty());
        let many: Vec<String> = (0..40).map(|i| format!("{i}.mprezi")).collect();
        st.enqueue(&many);
        let capped = st.take();
        assert_eq!(capped.len(), 32);
        assert_eq!(capped[0], "8.mprezi");
    }
}
