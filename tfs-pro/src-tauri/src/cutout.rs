//! AI person cutout: the webview finds the person in each frame (MediaPipe) and sends the mask
//! pictures here; they are kept as 00000.png, 00001.png … in the app cache, one folder per clip range.

use std::path::{Path, PathBuf};
use tauri::AppHandle;

use crate::ffmpeg::{cache_dir, cache_key};

/// Only letters, digits, dot and dash in a folder name.
fn clean_tag(tag: &str) -> String {
    tag.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' }).take(60).collect()
}

/// The folder must be a direct child of the cutout cache (nothing else is written).
fn inside(root: &Path, dir: &Path) -> bool {
    dir.parent() == Some(root) && dir.file_name().is_some_and(|n| n.to_string_lossy().chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_'))
}

/// A fresh, empty folder for the mask frames of `path` (tag: the clip range and frame rate).
#[tauri::command]
pub fn cutout_start(app: AppHandle, path: String, tag: String) -> Result<String, String> {
    let dir = cache_dir(&app, "cutout")?.join(format!("{}-{}", cache_key(&path)?, clean_tag(&tag)));
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// One mask frame (base64 PNG) into a folder made by cutout_start.
#[tauri::command]
pub fn cutout_frame(app: AppHandle, dir: String, index: u32, png: String) -> Result<(), String> {
    use base64::Engine;
    let root = cache_dir(&app, "cutout")?;
    let dir = PathBuf::from(dir);
    if !inside(&root, &dir) {
        return Err("Cutout folder galat hai".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(png).map_err(|e| e.to_string())?;
    if !bytes.starts_with(b"\x89PNG") {
        return Err("Mask PNG nahi hai".into());
    }
    std::fs::write(dir.join(format!("{index:05}.png")), bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_tags() {
        assert_eq!(clean_tag("1.50-3.25@24/../x"), "1.50-3.25_24_.._x");
    }

    #[test]
    fn only_direct_children() {
        let root = Path::new("/c/cutout");
        assert!(inside(root, Path::new("/c/cutout/abc-1.0-2.0_24")));
        assert!(!inside(root, Path::new("/c/cutout/../x")));
        assert!(!inside(root, Path::new("/c/other/abc")));
        assert!(!inside(root, Path::new("/c/cutout/a/b")));
    }
}
