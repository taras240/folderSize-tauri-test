#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod modules;
use modules::disks::*;
use modules::metadata::*;
use modules::net::*;
use modules::rahashes::*;
use modules::yt::*;
use std::collections::HashMap;
use std::{
    env, fs,
    ffi::OsStr,
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::UNIX_EPOCH,
};
use tauri::{Emitter, Manager};
#[cfg(target_os = "windows")]
use winreg::{
    enums::HKEY_CURRENT_USER,
    RegKey,
};
use trash::delete;

use windows::{
    core::HSTRING,
    Win32::{
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
            SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
            FOFX_SHOWELEVATIONPROMPT, FOF_ALLOWUNDO, FOF_WANTNUKEWARNING,
        },
    },
};

#[derive(serde::Serialize)]
struct DirEntry {
    name: String,
    is_dir: bool,
    is_file: bool,
    is_symlink: bool,
    size: Option<u64>,
    modified: Option<u128>, // timestamp
    created: Option<u128>,
    readonly: bool,
    hidden: bool,
    path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PlaylistInfo {
    name: String,
    path: String,
    track_count: usize,
}

fn playlists_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let documents = app.path().document_dir().map_err(|e| e.to_string())?;
    Ok(documents.join("xartPlayer").join("playlists"))
}

fn normalized_playlist_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty()
        || name == "."
        || name == ".."
        || name
            .chars()
            .any(|character| character.is_control() || matches!(character, '/' | '\\' | ':'))
    {
        return Err("Некоректна назва плейлиста".into());
    }

    let name = if name
        .get(name.len().saturating_sub(4)..)
        .map(|extension| extension.eq_ignore_ascii_case(".m3u"))
        .unwrap_or(false)
    {
        &name[..name.len() - 4]
    } else {
        name
    };
    if name.trim().is_empty() {
        return Err("Некоректна назва плейлиста".into());
    }
    Ok(name.to_string())
}

#[tauri::command]
fn list_playlists(app: tauri::AppHandle) -> Result<Vec<PlaylistInfo>, String> {
    let directory = playlists_dir(&app)?;
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let mut playlists = Vec::new();

    for entry in fs::read_dir(&directory).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_file()
            || !path
                .extension()
                .and_then(|extension| extension.to_str())
                .map(|extension| extension.eq_ignore_ascii_case("m3u"))
                .unwrap_or(false)
        {
            continue;
        }

        let name = path
            .file_stem()
            .and_then(|name| name.to_str())
            .ok_or_else(|| "Некоректне ім'я файлу плейлиста".to_string())?
            .to_string();
        let track_count = fs::read_to_string(&path)
            .map_err(|e| e.to_string())?
            .lines()
            .filter(|line| !line.trim().is_empty() && !line.trim().starts_with('#'))
            .count();

        playlists.push(PlaylistInfo {
            name,
            path: path.to_string_lossy().into_owned(),
            track_count,
        });
    }

    playlists.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    Ok(playlists)
}

#[tauri::command]
fn rename_playlist(
    app: tauri::AppHandle,
    name: String,
    new_name: String,
) -> Result<PlaylistInfo, String> {
    let name = normalized_playlist_name(&name)?;
    let new_name = normalized_playlist_name(&new_name)?;
    let directory = playlists_dir(&app)?;
    let old_path = directory.join(format!("{name}.m3u"));
    let new_path = directory.join(format!("{new_name}.m3u"));

    if !old_path.is_file() {
        return Err(format!("Плейлист «{name}» не знайдено"));
    }
    if old_path != new_path && new_path.exists() {
        return Err(format!("Плейлист «{new_name}» вже існує"));
    }

    let track_count = fs::read_to_string(&old_path)
        .map_err(|e| e.to_string())?
        .lines()
        .filter(|line| !line.trim().is_empty() && !line.trim().starts_with('#'))
        .count();

    if old_path != new_path {
        fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
    }

    Ok(PlaylistInfo {
        name: new_name,
        path: new_path.to_string_lossy().into_owned(),
        track_count,
    })
}

#[tauri::command]
fn delete_playlist(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let name = normalized_playlist_name(&name)?;
    let path = playlists_dir(&app)?.join(format!("{name}.m3u"));
    fs::remove_file(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_playlist(
    app: tauri::AppHandle,
    name: String,
    paths: Vec<String>,
) -> Result<PlaylistInfo, String> {
    let name = normalized_playlist_name(&name)?;
    let mut unique_paths = Vec::new();
    for path in paths {
        let path = fs::canonicalize(path).map_err(|e| e.to_string())?;
        if !path.is_file() {
            return Err(format!("Файл не знайдено: {}", path.display()));
        }
        let path = path.to_string_lossy().into_owned();
        if !unique_paths.contains(&path) {
            unique_paths.push(path);
        }
    }

    let directory = playlists_dir(&app)?;
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let path = directory.join(format!("{name}.m3u"));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                format!("Плейлист «{name}» вже існує")
            } else {
                e.to_string()
            }
        })?;

    let mut content = "#EXTM3U\r\n".to_string();
    if !unique_paths.is_empty() {
        content.push_str(&unique_paths.join("\r\n"));
        content.push_str("\r\n");
    }
    if let Err(error) = file.write_all(content.as_bytes()) {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(error.to_string());
    }

    Ok(PlaylistInfo {
        name,
        path: path.to_string_lossy().into_owned(),
        track_count: unique_paths.len(),
    })
}

#[tauri::command]
fn update_playlist_track(
    app: tauri::AppHandle,
    name: String,
    track_path: String,
    add: bool,
) -> Result<PlaylistInfo, String> {
    let name = normalized_playlist_name(&name)?;
    let directory = playlists_dir(&app)?;
    let playlist_path = directory.join(format!("{name}.m3u"));
    let content = fs::read_to_string(&playlist_path).map_err(|e| e.to_string())?;
    let track_path = fs::canonicalize(track_path).map_err(|e| e.to_string())?;
    if !track_path.is_file() {
        return Err(format!("Файл не знайдено: {}", track_path.display()));
    }
    let track_path = track_path.to_string_lossy().into_owned();
    let mut found = false;
    let mut lines = Vec::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            let existing_path = PathBuf::from(trimmed);
            let existing_path = if existing_path.is_absolute() {
                existing_path
            } else {
                directory.join(existing_path)
            };
            if fs::canonicalize(existing_path)
                .map(|path| path.to_string_lossy().eq_ignore_ascii_case(&track_path))
                .unwrap_or(false)
            {
                found = true;
                if !add {
                    continue;
                }
            }
        }
        lines.push(line);
    }

    if add && !found {
        lines.push(&track_path);
    }
    if !add && !found {
        return Err("Файл відсутній у плейлисті".into());
    }

    let updated_content = format!("{}\r\n", lines.join("\r\n"));
    fs::write(&playlist_path, updated_content.as_bytes()).map_err(|e| e.to_string())?;
    let track_count = lines
        .iter()
        .filter(|line| !line.trim().is_empty() && !line.trim().starts_with('#'))
        .count();

    Ok(PlaylistInfo {
        name,
        path: playlist_path.to_string_lossy().into_owned(),
        track_count,
    })
}

#[tauri::command]
fn read_playlist(app: tauri::AppHandle, name: String) -> Result<Vec<String>, String> {
    let name = normalized_playlist_name(&name)?;
    let path = playlists_dir(&app)?.join(format!("{name}.m3u"));
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let directory = playlists_dir(&app)?;

    content
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let track_path = PathBuf::from(line);
            let track_path = if track_path.is_absolute() {
                track_path
            } else {
                directory.join(track_path)
            };
            Ok(track_path.to_string_lossy().into_owned())
        })
        .collect()
}

#[tauri::command]
fn reorder_playlist_tracks(
    app: tauri::AppHandle,
    name: String,
    paths: Vec<String>,
) -> Result<(), String> {
    let name = normalized_playlist_name(&name)?;
    let directory = playlists_dir(&app)?;
    let playlist_path = directory.join(format!("{name}.m3u"));
    let content = fs::read_to_string(&playlist_path).map_err(|e| e.to_string())?;
    let original_tracks: Vec<PathBuf> = content
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| {
            let path = PathBuf::from(line);
            let path = if path.is_absolute() {
                path
            } else {
                directory.join(path)
            };
            fs::canonicalize(path).map_err(|e| e.to_string())
        })
        .collect::<Result<_, _>>()?;
    let requested_tracks: Vec<PathBuf> = paths
        .into_iter()
        .map(|path| fs::canonicalize(path).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;

    if original_tracks.len() != requested_tracks.len() {
        return Err("Склад треків плейлиста змінився".into());
    }

    let mut remaining: HashMap<String, usize> = HashMap::new();
    for path in original_tracks {
        *remaining
            .entry(path.to_string_lossy().to_lowercase())
            .or_default() += 1;
    }
    for path in &requested_tracks {
        let key = path.to_string_lossy().to_lowercase();
        let Some(count) = remaining.get_mut(&key) else {
            return Err("Склад треків плейлиста змінився".into());
        };
        if *count == 0 {
            return Err("Склад треків плейлиста змінився".into());
        }
        *count -= 1;
    }
    if remaining.values().any(|count| *count != 0) {
        return Err("Склад треків плейлиста змінився".into());
    }

    let mut updated_content = "#EXTM3U\r\n".to_string();
    for path in requested_tracks {
        updated_content.push_str(&path.to_string_lossy());
        updated_content.push_str("\r\n");
    }
    fs::write(playlist_path, updated_content.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
fn parse_env_path(path: &str) -> String {
    let mut result = path.to_string();

    for (key, value) in env::vars() {
        let needle = format!("%{}%", key);
        if result.contains(&needle) {
            result = result.replace(&needle, &value);
        }
    }

    result
}

#[tauri::command]
async fn calc_folder_sizes(path: String) -> Result<HashMap<String, u64>, String> {
    let mut sizes: HashMap<String, u64> = HashMap::new();
    calc_recursive(&path, &mut sizes)
        .await
        .map_err(|e| e.to_string())?;
    Ok(sizes)
}

async fn calc_recursive(
    path: &str,
    sizes: &mut HashMap<String, u64>,
) -> Result<u64, Box<dyn std::error::Error>> {
    // Викликаємо вашу наявну функцію
    let entries = list_dir(path.to_owned()).await?;
    let mut total_size: u64 = 0;

    for entry in entries {
        if entry.is_dir {
            // Рекурсивно обчислюємо розмір підпапки
            let subfolder_size = Box::pin(calc_recursive(&entry.path, sizes)).await?;
            total_size += subfolder_size;
        } else if let Some(file_size) = entry.size {
            // Додаємо розмір файлу
            total_size += file_size;
        }
    }

    // Зберігаємо розмір цієї папки
    sizes.insert(path.to_string(), total_size);
    Ok(total_size)
}

#[tauri::command]
async fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let real_path = parse_env_path(&path);
    let entries = match fs::read_dir(real_path) {
        Ok(e) => e,
        Err(_) => return Ok(vec![]), // ❗ нема доступу → порожній список
    };

    let mut result = Vec::new();

    for entry in entries {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        let full_path = fs::canonicalize(entry.path())
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace(r"\\?\", "");

        result.push(DirEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            is_dir: meta.is_dir(),
            is_file: meta.is_file(),
            size: meta.is_file().then(|| meta.len()),
            modified: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis()),
            created: meta
                .created()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis()),
            readonly: meta.permissions().readonly(),
            hidden: meta.is_symlink(),
            is_symlink: meta.is_symlink(),
            path: full_path,
        });
    }

    Ok(result)
}

#[tauri::command]
fn full_files_list(path: String) -> Result<Vec<DirEntry>, String> {
    let real_path = parse_env_path(&path);

    let entries = match fs::read_dir(real_path) {
        Ok(e) => e,
        Err(_) => return Ok(vec![]),
    };

    let mut result = Vec::new();

    for entry in entries.flatten() {
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        let full_path = fs::canonicalize(entry.path())
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace(r"\\?\", "");

        if meta.is_dir() {
            if let Ok(inner) = full_files_list(full_path.clone()) {
                result.extend(inner);
            }
        } else {
            result.push(DirEntry {
                name: entry.file_name().to_string_lossy().to_string(),
                is_dir: false,
                is_file: true,
                size: Some(meta.len()),
                modified: meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis()),
                created: meta
                    .created()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis()),
                readonly: meta.permissions().readonly(),
                hidden: meta.is_symlink(), // ⚠️ сумнівна логіка
                is_symlink: meta.is_symlink(),
                path: full_path,
            });
        }
    }

    Ok(result)
}

#[tauri::command]
async fn get_file_details(path: String) -> Result<DirEntry, String> {
    let real_path = std::path::PathBuf::from(parse_env_path(&path));

    let meta = fs::metadata(&real_path).map_err(|e| e.to_string())?;

    let full_path = fs::canonicalize(&real_path)
        .unwrap_or(real_path.clone())
        .to_string_lossy()
        .replace(r"\\?\", "");

    Ok(DirEntry {
        name: real_path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default(),

        is_dir: meta.is_dir(),
        is_file: meta.is_file(),

        size: meta.is_file().then(|| meta.len()),

        modified: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis()),

        created: meta
            .created()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis()),

        readonly: meta.permissions().readonly(),

        hidden: meta.is_symlink(),
        is_symlink: meta.is_symlink(),

        path: full_path,
    })
}
#[tauri::command]
fn delete_path(path: String, permanent: bool) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("Шлях не існує".into());
    }

    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;

        let result = (|| -> windows::core::Result<()> {
            let file_op: IFileOperation =
                CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;

            let mut flags = FOF_WANTNUKEWARNING | FOFX_SHOWELEVATIONPROMPT.into();

            if !permanent {
                flags |= FOF_ALLOWUNDO;
            }

            file_op.SetOperationFlags(flags)?;

            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;

            file_op.DeleteItem(&item, None)?;
            file_op.PerformOperations()?;

            Ok(())
        })();

        CoUninitialize();

        result.map_err(|e| e.to_string())?;
    }

    Ok(())
}

#[tauri::command]
fn move_file(source_path: String, target_path: String) -> Result<(), String> {
    let source_path = fs::canonicalize(source_path).map_err(|e| e.to_string())?;
    let target_path = fs::canonicalize(target_path).map_err(|e| e.to_string())?;

    if !source_path.is_file() {
        return Err("Шлях джерела не є файлом".into());
    }
    if !target_path.is_dir() {
        return Err("Шлях призначення не є папкою".into());
    }
    if source_path.parent() == Some(target_path.as_path()) {
        return Ok(());
    }

    let file_name = source_path
        .file_name()
        .ok_or_else(|| "Не вдалося визначити ім'я файлу".to_string())?;
    let destination_path = target_path.join(file_name);
    if destination_path.exists() {
        return Err(format!(
            "Файл уже існує в папці призначення: {}",
            destination_path.display()
        ));
    }

    let shell_path = |path: &Path| {
        let path = path.to_string_lossy();
        path.strip_prefix(r"\\?\").map_or_else(
            || path.to_string(),
            |path| {
                path.strip_prefix("UNC\\")
                    .map_or_else(|| path.to_string(), |path| format!(r"\\{}", path))
            },
        )
    };

    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;

        let result = (|| -> windows::core::Result<()> {
            let file_op: IFileOperation =
                CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
            let source_path = shell_path(&source_path);
            let target_path = shell_path(&target_path);
            let source: IShellItem =
                SHCreateItemFromParsingName(&HSTRING::from(source_path), None)?;
            let destination: IShellItem =
                SHCreateItemFromParsingName(&HSTRING::from(target_path), None)?;

            file_op.MoveItem(&source, &destination, None, None)?;
            file_op.PerformOperations()?;
            Ok(())
        })();

        CoUninitialize();
        if let Err(error) = result {
            if source_path.exists() && !destination_path.exists() {
                fs::rename(&source_path, &destination_path).map_err(|rename_error| {
                    format!(
                        "Windows Shell: {error}; стандартне переміщення: {rename_error}"
                    )
                })?;
            } else {
                return Err(error.to_string());
            }
        }
    }

    Ok(())
}

#[tauri::command]
fn delete_path_to_trash(path: String) -> Result<(), String> {
    let path = Path::new(&path);

    if !path.exists() {
        return Err("Шлях не існує".into());
    }

    delete(path).map_err(|e| e.to_string())?;
    Ok(())
}
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
};

use blake3::Hasher;

#[tauri::command]
fn hash_file(path: &str) -> Result<String, String> {
    const CHUNK: usize = 64 * 1024;

    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();

    let mut hasher = Hasher::new();
    hasher.update(&size.to_le_bytes());

    let mut buf = vec![0u8; CHUNK];

    // Початок
    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
    hasher.update(&buf[..n]);

    // Середина
    if size > CHUNK as u64 * 2 {
        file.seek(SeekFrom::Start(size / 2))
            .map_err(|e| e.to_string())?;
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        hasher.update(&buf[..n]);
    }

    // Кінець
    if size > CHUNK as u64 {
        file.seek(SeekFrom::End(-(CHUNK as i64)))
            .map_err(|e| e.to_string())?;
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        hasher.update(&buf[..n]);
    }

    let hash = hasher.finalize().to_hex();
    Ok(hash[..32].to_string())
}

static PENDING_AUDIO_PATHS: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn find_audio_argument<I, T>(args: I) -> Option<String>
where
    I: IntoIterator<Item = T>,
    T: AsRef<OsStr>,
{
    for arg in args {
        let path = PathBuf::from(arg.as_ref());
        let extension = path
            .extension()
            .and_then(|extension| extension.to_str())
            .unwrap_or_default()
            .to_lowercase();
        if matches!(
            extension.as_str(),
            "mp3" | "flac" | "m4a" | "wav" | "ogg" | "opus" | "aac" | "wma"
        ) {
            if let Ok(path) = fs::canonicalize(path) {
                if path.is_file() {
                    let path = path.to_string_lossy();
                    let path = path.strip_prefix(r"\\?\").map_or_else(
                        || path.to_string(),
                        |path| {
                            path.strip_prefix("UNC\\").map_or_else(
                                || path.to_string(),
                                |unc_path| format!(r"\\{}", unc_path),
                            )
                        },
                    );
                    return Some(path);
                }
            }
        }
    }
    None
}

#[tauri::command]
fn take_pending_audio_paths() -> Result<Vec<String>, String> {
    PENDING_AUDIO_PATHS
        .get_or_init(|| Mutex::new(Vec::new()))
        .lock()
        .map(|mut paths| std::mem::take(&mut *paths))
        .map_err(|error| error.to_string())
}

fn queue_audio_path(path: String) {
    let paths = PENDING_AUDIO_PATHS.get_or_init(|| Mutex::new(Vec::new()));
    if let Ok(mut pending_paths) = paths.lock() {
        pending_paths.push(path);
    }
}

#[cfg(target_os = "windows")]
fn set_registry_string_if_changed(key: &RegKey, name: &str, value: &str) -> Result<bool, String> {
    match key.get_value::<String, _>(name) {
        Ok(current) if current == value => Ok(false),
        Ok(_) => {
            key.set_value(name, &value)
                .map_err(|error| error.to_string())?;
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            key.set_value(name, &value)
                .map_err(|error| error.to_string())?;
            Ok(true)
        }
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "windows")]
fn register_portable_audio_associations() -> Result<(), String> {
    const PROGRAM_ID: &str = "TestApp.Audio";
    const EXTENSIONS: [&str; 8] =
        ["mp3", "flac", "m4a", "wav", "ogg", "opus", "aac", "wma"];

    let exe = env::current_exe().map_err(|error| error.to_string())?;
    let exe = fs::canonicalize(exe).map_err(|error| error.to_string())?;
    let exe = exe.to_string_lossy();
    let exe = exe.strip_prefix(r"\\?\").map_or_else(
        || exe.to_string(),
        |path| {
            path.strip_prefix("UNC\\")
                .map_or_else(|| path.to_string(), |unc_path| format!(r"\\{}", unc_path))
        },
    );
    let command = format!("\"{}\" \"%1\"", exe);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (classes, _) = hkcu.create_subkey(r"Software\Classes")
        .map_err(|error| error.to_string())?;
    let (program, _) = classes.create_subkey(PROGRAM_ID)
        .map_err(|error| error.to_string())?;
    let mut changed = set_registry_string_if_changed(&program, "", "Аудіофайл")?;

    let (icon, _) = classes.create_subkey(format!(r"{}\DefaultIcon", PROGRAM_ID))
        .map_err(|error| error.to_string())?;
    changed |= set_registry_string_if_changed(&icon, "", &format!("\"{}\",0", exe))?;

    let (open_command, _) = classes.create_subkey(format!(r"{}\shell\open\command", PROGRAM_ID))
        .map_err(|error| error.to_string())?;
    changed |= set_registry_string_if_changed(&open_command, "", &command)?;

    for extension in EXTENSIONS {
        let (extension_key, _) = classes.create_subkey(format!(".{}", extension))
            .map_err(|error| error.to_string())?;
        match extension_key.get_value::<String, _>("") {
            Ok(current) if current == PROGRAM_ID => {}
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                changed |= set_registry_string_if_changed(&extension_key, "", PROGRAM_ID)?;
            }
            Err(error) => return Err(error.to_string()),
        }
        let (open_with, _) = extension_key.create_subkey("OpenWithProgids")
            .map_err(|error| error.to_string())?;
        changed |= set_registry_string_if_changed(&open_with, PROGRAM_ID, "")?;
    }

    if changed {
        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        }
    }

    Ok(())
}

fn main() {
    #[cfg(target_os = "windows")]
    if let Err(error) = register_portable_audio_associations() {
        eprintln!("Не вдалося зареєструвати асоціації аудіофайлів: {error}");
    }

    let startup_audio_path = find_audio_argument(env::args_os().skip(1));
    if let Some(path) = startup_audio_path {
        queue_audio_path(path);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(path) = find_audio_argument(args.iter().skip(1).map(String::as_str)) {
                queue_audio_path(path);
                let _ = app.emit("open-audio-file", ());
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["tags"])
                .build(),
        )
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            list_dir,
            full_files_list,
            get_file_details,
            list_disks,
            delete_path,
            move_file,
            delete_path_to_trash,
            fetch_site,
            download_file,
            lookup_online_metadata,
            get_metadata,
            set_metadata,
            parse_env_path,
            calc_folder_sizes,
            get_ra_hash,
            get_zip_file_extension,
            launch_retroarch,
            hash_file,
            youtube_search,
            youtube_audio_url,
            list_playlists,
            rename_playlist,
            delete_playlist,
            create_playlist,
            read_playlist,
            update_playlist_track,
            reorder_playlist_tracks,
            take_pending_audio_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
