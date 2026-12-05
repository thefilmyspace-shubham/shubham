//! Timeline pictures: filmstrip thumbnails for video and waveform peaks for audio, cached on disk.
//! Also tells which media files are missing (moved or deleted) so the editor can offer to relink them.

use crate::ffmpeg::{cache_dir, cache_key, command, locate};
use serde::Serialize;
use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use tauri::AppHandle;

/// Waveform resolution: peaks per second of audio.
pub const PEAKS_PER_SEC: u32 = 50;

#[derive(Serialize)]
pub struct Filmstrip {
    /// JPEG with `frames` thumbnails side by side, evenly spread over the whole file.
    path: String,
    frames: u32,
}

/// How many thumbnails a strip gets: about one per second, at least 4, at most 120.
fn strip_frames(duration: f64) -> u32 {
    (duration.round() as u32).clamp(4, 120)
}

fn run_strip(ff: &Path, input: &Path, out: &Path, frames: u32, duration: f64, keyframes_only: bool) -> bool {
    let mut cmd = command(ff);
    cmd.args(["-y", "-hide_banner", "-loglevel", "error"]);
    if keyframes_only {
        // Decoding only keyframes makes even 4K HEVC strips quick.
        cmd.args(["-skip_frame", "nokey"]);
    }
    let vf = format!("fps={frames}/{duration:.3},scale=-2:80,tile={frames}x1");
    cmd.arg("-i")
        .arg(input)
        .args(["-map", "0:v:0", "-an", "-sn", "-vf", &vf, "-frames:v", "1", "-q:v", "6", "-f", "image2"])
        .arg(out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
        && out.is_file()
}

#[tauri::command(async)]
pub fn make_filmstrip(app: AppHandle, path: String, duration: f64) -> Result<Filmstrip, String> {
    if duration <= 0.0 {
        return Err("duration unknown".into());
    }
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let frames = strip_frames(duration);
    let out = cache_dir(&app, "strips")?.join(format!("{}-{frames}.jpg", cache_key(&path)?));
    if !out.is_file() && !run_strip(&ff, Path::new(&path), &out, frames, duration, true) && !run_strip(&ff, Path::new(&path), &out, frames, duration, false) {
        return Err("filmstrip fail".into());
    }
    Ok(Filmstrip { path: out.to_string_lossy().to_string(), frames })
}

/// Loudest sample in each block of 16-bit mono PCM, scaled to 0..=255.
fn peaks(pcm: &[u8], block: usize) -> Vec<u8> {
    pcm.chunks(block * 2)
        .map(|c| {
            let m = c.chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]).unsigned_abs()).max().unwrap_or(0);
            ((m as u32 * 255) / 32768) as u8
        })
        .collect()
}

/// Waveform of the first audio track: one 0-255 peak per 1/50 s.
#[tauri::command(async)]
pub fn make_waveform(app: AppHandle, path: String) -> Result<Vec<u8>, String> {
    let file = cache_dir(&app, "waves")?.join(format!("{}.peaks", cache_key(&path)?));
    if let Ok(v) = std::fs::read(&file) {
        return Ok(v);
    }
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let rate = 4000;
    let mut child = command(&ff)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(&path)
        .args(["-map", "0:a:0", "-vn", "-ac", "1", "-ar", &rate.to_string(), "-f", "s16le", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut pcm = Vec::new();
    child.stdout.take().ok_or("no output")?.read_to_end(&mut pcm).map_err(|e| e.to_string())?;
    if !child.wait().map_err(|e| e.to_string())?.success() || pcm.is_empty() {
        return Err("Is file mein audio nahi mila".into());
    }
    let v = peaks(&pcm, (rate / PEAKS_PER_SEC) as usize);
    let _ = std::fs::write(&file, &v);
    Ok(v)
}

/// For each path: true when the file is not there any more.
#[tauri::command]
pub fn missing_files(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| !Path::new(p).is_file()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peaks_take_the_loudest_sample() {
        let pcm: Vec<u8> = [0i16, 100, -32768, 5, 16384, 0].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(peaks(&pcm, 3), vec![255, 127]);
    }

    #[test]
    fn strip_density() {
        assert_eq!(strip_frames(1.2), 4);
        assert_eq!(strip_frames(30.4), 30);
        assert_eq!(strip_frames(3600.0), 120);
    }

    #[test]
    fn builds_a_filmstrip_from_hevc() {
        let ff = Path::new("ffmpeg");
        let dir = std::env::temp_dir().join(format!("tfs-strip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("clip.mp4");
        let ok = command(ff)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=6", "-c:v", "libx265", "-g", "30", "-x265-params", "log-level=error"])
            .arg(&src)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            eprintln!("skipped: no ffmpeg with libx265");
            return;
        }
        let out = dir.join("strip.jpg");
        assert!(run_strip(ff, &src, &out, 6, 6.0, true));
        let size = command(Path::new("ffprobe"))
            .args(["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0"])
            .arg(&out)
            .output()
            .unwrap();
        // 6 thumbnails of 46×80 (1080×1920 scaled to 80 px tall, width rounded to even).
        assert_eq!(String::from_utf8_lossy(&size.stdout).trim(), "276,80");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reports_missing_files() {
        let here = std::env::current_exe().unwrap().to_string_lossy().to_string();
        assert_eq!(missing_files(vec![here, "/nope/x.mp4".into()]), vec![false, true]);
    }
}
