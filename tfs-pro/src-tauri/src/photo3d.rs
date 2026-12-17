//! 3D Photo: the depth model file (downloaded once) and turning the frames the webview renders
//! into a video. The camera move itself is drawn in the webview (WebGL); frames come here as JPEGs
//! (00000.jpg, 00001.jpg … in the app cache), FFmpeg joins them into an H.264 clip in
//! Downloads/TFS Pro/3D Photo, and the frames are deleted.

use crate::ffmpeg::{cache_dir, cache_key, command, locate};
use crate::web::{safe_name, save_dir};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{AppHandle, Emitter, Manager};

/// Depth Anything V2 Small (Apache-2.0), ONNX export by onnx-community.
const MODEL_URL: &str = "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_fp16.onnx";
const MODEL_FILE: &str = "depth-anything-v2-small-fp16.onnx";
const MODEL_SIZE: u64 = 49_642_442;
const MODEL_SHA256: &str = "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04";

fn sha256_of(path: &Path) -> Result<String, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// The model file is there and is exactly the one expected.
fn model_ok(path: &Path) -> bool {
    std::fs::metadata(path).map(|m| m.len() == MODEL_SIZE).unwrap_or(false) && sha256_of(path).map(|s| s == MODEL_SHA256).unwrap_or(false)
}

#[derive(Clone, serde::Serialize)]
struct Progress {
    pct: f64,
}

/// Path of the depth model, downloading it the first time (about 50 MB, with progress events).
#[tauri::command(async)]
pub fn depth_model(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("models");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(MODEL_FILE);
    let checked = dest.with_extension("ok");
    if dest.is_file() && (checked.is_file() || model_ok(&dest)) {
        let _ = std::fs::write(&checked, b"");
        return Ok(dest.to_string_lossy().into_owned());
    }
    let res = ureq::get(MODEL_URL).call().map_err(|e| format!("3D model download nahi hua (internet?): {e}"))?;
    let part = dest.with_extension("part");
    let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut reader = res.into_reader().take(MODEL_SIZE + 1);
    let mut buf = vec![0u8; 1 << 16];
    let (mut done, mut last) = (0u64, -1.0);
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("Download beech mein ruk gaya: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        let pct = (done as f64 / MODEL_SIZE as f64 * 100.0).floor();
        if pct != last {
            last = pct;
            let _ = app.emit("depth-progress", Progress { pct });
        }
    }
    out.flush().map_err(|e| e.to_string())?;
    drop(out);
    if !model_ok(&part) {
        let _ = std::fs::remove_file(&part);
        return Err("3D model ki file sahi nahi aayi, dobara try karo".into());
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    let _ = std::fs::write(&checked, b"");
    Ok(dest.to_string_lossy().into_owned())
}

/// The model file's bytes (raw, not JSON), so the webview needs no file URL for it.
#[tauri::command(async)]
pub fn depth_model_bytes(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let path = depth_model(app)?;
    std::fs::read(path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// Only letters, digits, dot and dash in a folder name.
fn clean_tag(tag: &str) -> String {
    tag.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' }).take(60).collect()
}

/// The folder must be a direct child of the 3D cache (nothing else is written or deleted).
fn inside(root: &Path, dir: &Path) -> bool {
    dir.parent() == Some(root) && dir.file_name().is_some_and(|n| n.to_string_lossy().chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_'))
}

fn frames_dir(app: &AppHandle, dir: &str) -> Result<PathBuf, String> {
    let root = cache_dir(app, "photo3d")?;
    let dir = PathBuf::from(dir);
    if !inside(&root, &dir) {
        return Err("3D folder galat hai".into());
    }
    Ok(dir)
}

/// A fresh, empty folder for the frames of one 3D clip of the photo at `path`.
#[tauri::command]
pub fn photo3d_start(app: AppHandle, path: String, tag: String) -> Result<String, String> {
    let dir = cache_dir(&app, "photo3d")?.join(format!("{}-{}", cache_key(&path)?, clean_tag(&tag)));
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// One frame (base64 JPEG) into a folder made by photo3d_start.
#[tauri::command]
pub fn photo3d_frame(app: AppHandle, dir: String, index: u32, jpg: String) -> Result<(), String> {
    use base64::Engine;
    let dir = frames_dir(&app, &dir)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(jpg).map_err(|e| e.to_string())?;
    if !bytes.starts_with(&[0xff, 0xd8]) {
        return Err("Frame JPEG nahi hai".into());
    }
    std::fs::write(dir.join(format!("{index:05}.jpg")), bytes).map_err(|e| e.to_string())
}

/// Join the frames into an H.264 video (high quality: it is a master for the edit, not the final export).
pub fn encode_frames(ff: &Path, dir: &Path, fps: f64, out: &Path) -> Result<(), String> {
    let tmp = out.with_extension("part.mp4");
    let res = command(ff)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-framerate", &format!("{fps}"), "-i"])
        .arg(dir.join("%05d.jpg"))
        .args(["-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-f", "mp4"])
        .arg(&tmp)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !res.status.success() {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("3D video nahi bani: {}", String::from_utf8_lossy(&res.stderr).trim()));
    }
    std::fs::rename(&tmp, out).map_err(|e| e.to_string())
}

/// Make the video from the frames, delete the frames, return the video's path.
#[tauri::command(async)]
pub fn photo3d_finish(app: AppHandle, dir: String, fps: f64, name: String) -> Result<String, String> {
    let dir = frames_dir(&app, &dir)?;
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let out = save_dir(&app, "3D Photo")?.join(safe_name(&format!("{name}.mp4")));
    let res = encode_frames(&ff, &dir, fps.clamp(1.0, 120.0), &out);
    let _ = std::fs::remove_dir_all(&dir);
    res.map(|_| out.to_string_lossy().into_owned())
}

/// Throw away the frames of a cancelled render.
#[tauri::command]
pub fn photo3d_cancel(app: AppHandle, dir: String) -> Result<(), String> {
    let dir = frames_dir(&app, &dir)?;
    std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_files() {
        let f = std::env::temp_dir().join(format!("tfs-sha-{}", std::process::id()));
        std::fs::write(&f, b"abc").unwrap();
        assert_eq!(sha256_of(&f).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        std::fs::remove_file(&f).unwrap();
    }

    #[test]
    fn only_direct_children() {
        let root = Path::new("/c/photo3d");
        assert!(inside(root, Path::new("/c/photo3d/abc-push_1_0.6")));
        assert!(!inside(root, Path::new("/c/photo3d/../x")));
        assert!(!inside(root, Path::new("/c/other/abc")));
        assert_eq!(clean_tag("push 1.2/../x"), "push_1.2_.._x");
    }

    #[test]
    fn joins_frames_into_a_video() {
        let Some(ff) = std::env::var_os("PATH").and_then(|p| std::env::split_paths(&p).map(|d| d.join("ffmpeg")).find(|f| f.is_file())) else {
            eprintln!("ffmpeg not installed, skipped");
            return;
        };
        let dir = std::env::temp_dir().join(format!("tfs-3d-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let made = command(&ff)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x568:rate=30", "-frames:v", "12"])
            .arg(dir.join("%05d.jpg"))
            .status()
            .unwrap();
        assert!(made.success());
        let out = dir.join("out.mp4");
        encode_frames(&ff, &dir, 30.0, &out).unwrap();
        let probe = command(&ff).args(["-hide_banner", "-i"]).arg(&out).output().unwrap();
        let info = String::from_utf8_lossy(&probe.stderr);
        assert!(info.contains("h264") && info.contains("320x568"), "{info}");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
