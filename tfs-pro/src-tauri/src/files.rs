//! Project files and auto-save. Media files are never copied: projects store paths only.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const KEEP_AUTOSAVES: usize = 30;

/// Write through a temp file and rename, so a crash never leaves a half-written project.
fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text(path: String, contents: String) -> Result<(), String> {
    write_atomic(Path::new(&path), &contents)
}

#[tauri::command]
pub fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

fn autosave_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("autosave"))
}

fn safe_id(id: &str) -> String {
    id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(64).collect()
}

#[tauri::command]
pub fn autosave(app: AppHandle, id: String, json: String) -> Result<(), String> {
    let dir = autosave_dir(&app)?;
    let id = safe_id(&id);
    if id.is_empty() {
        return Err("bad project id".into());
    }
    write_atomic(&dir.join(format!("{id}.tfsproj")), &json)?;
    prune(&dir);
    Ok(())
}

fn newest_first(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x == "tfsproj"))
                .filter_map(|p| fs::metadata(&p).and_then(|m| m.modified()).ok().map(|t| (t, p)))
                .collect()
        })
        .unwrap_or_default();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.into_iter().map(|(_, p)| p).collect()
}

fn prune(dir: &Path) {
    for old in newest_first(dir).into_iter().skip(KEEP_AUTOSAVES) {
        let _ = fs::remove_file(old);
    }
}

#[tauri::command]
pub fn latest_autosave(app: AppHandle) -> Result<Option<String>, String> {
    let dir = autosave_dir(&app)?;
    Ok(newest_first(&dir).first().and_then(|p| fs::read_to_string(p).ok()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_cannot_escape_the_folder() {
        assert_eq!(safe_id("../../etc/passwd"), "etcpasswd");
        assert_eq!(safe_id("prj_abc-1"), "prj_abc-1");
    }

    #[test]
    fn atomic_write_round_trip() {
        let dir = std::env::temp_dir().join(format!("tfs-test-{}", std::process::id()));
        let p = dir.join("a.tfsproj");
        write_atomic(&p, "{\"v\":1}").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "{\"v\":1}");
        assert_eq!(newest_first(&dir), vec![p]);
        let _ = fs::remove_dir_all(dir);
    }
}
