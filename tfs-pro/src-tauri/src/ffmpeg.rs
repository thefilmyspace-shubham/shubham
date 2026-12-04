//! Finding and running FFmpeg: media probing, encoder detection and exports.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// Run tools without flashing a console window on Windows.
pub fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}

fn exe(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

/// Look for a tool: $TFS_FFMPEG folder, the app's bundled bin/, next to the exe, then PATH.
pub fn locate(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let file = exe(name);
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = std::env::var("TFS_FFMPEG") {
        dirs.push(PathBuf::from(dir));
    }
    if let Ok(res) = app.path().resource_dir() {
        dirs.push(res.join("bin"));
    }
    if let Ok(cur) = std::env::current_exe() {
        if let Some(parent) = cur.parent() {
            dirs.push(parent.to_path_buf());
            dirs.push(parent.join("bin"));
        }
    }
    for d in dirs {
        let p = d.join(&file);
        if p.is_file() {
            return Some(p);
        }
    }
    // Fall back to PATH: only accept it if it actually runs.
    let p = PathBuf::from(&file);
    match command(&p).arg("-version").stdout(Stdio::null()).stderr(Stdio::null()).status() {
        Ok(s) if s.success() => Some(p),
        _ => None,
    }
}

#[derive(Serialize, Default)]
pub struct Probe {
    duration: f64,
    width: u32,
    height: u32,
    fps: f64,
    has_audio: bool,
    has_video: bool,
}

fn parse_rate(r: &str) -> f64 {
    let mut it = r.split('/');
    let n: f64 = it.next().and_then(|x| x.parse().ok()).unwrap_or(0.0);
    let d: f64 = it.next().and_then(|x| x.parse().ok()).unwrap_or(1.0);
    if d == 0.0 { 0.0 } else { n / d }
}

#[tauri::command]
pub fn probe_media(app: AppHandle, path: String) -> Result<Probe, String> {
    let ffprobe = locate(&app, "ffprobe").ok_or("ffprobe nahi mila")?;
    let out = command(&ffprobe)
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(&path)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let mut p = Probe::default();
    p.duration = v["format"]["duration"].as_str().and_then(|d| d.parse().ok()).unwrap_or(0.0);
    for s in v["streams"].as_array().cloned().unwrap_or_default() {
        match s["codec_type"].as_str() {
            Some("video") if !p.has_video => {
                // Cover art inside audio files is a video stream with one frame: ignore it.
                if s["disposition"]["attached_pic"].as_i64() == Some(1) {
                    continue;
                }
                p.has_video = true;
                p.width = s["width"].as_u64().unwrap_or(0) as u32;
                p.height = s["height"].as_u64().unwrap_or(0) as u32;
                p.fps = parse_rate(s["avg_frame_rate"].as_str().unwrap_or("0/1"));
                // Phones record portrait video as landscape plus a rotation flag.
                let rot = s["side_data_list"]
                    .as_array()
                    .and_then(|l| l.iter().find_map(|d| d["rotation"].as_i64()))
                    .or_else(|| s["tags"]["rotate"].as_str().and_then(|r| r.parse().ok()))
                    .unwrap_or(0);
                if rot.abs() % 180 == 90 {
                    std::mem::swap(&mut p.width, &mut p.height);
                }
            }
            Some("audio") => p.has_audio = true,
            _ => {}
        }
    }
    Ok(p)
}

#[derive(Serialize)]
pub struct FfmpegInfo {
    found: bool,
    path: String,
    version: String,
    encoders: Vec<String>,
}

/// Which hardware encoders really work on this PC (listing them is not enough: the driver must accept a frame).
#[tauri::command]
pub fn ffmpeg_info(app: AppHandle) -> FfmpegInfo {
    let Some(ff) = locate(&app, "ffmpeg") else {
        return FfmpegInfo { found: false, path: String::new(), version: String::new(), encoders: vec![] };
    };
    let version = command(&ff)
        .arg("-version")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().next().unwrap_or("").to_string())
        .unwrap_or_default();
    let mut encoders = vec!["libx264".to_string()];
    for enc in ["h264_nvenc", "hevc_nvenc", "h264_qsv", "h264_amf"] {
        let ok = command(&ff)
            .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1", "-frames:v", "1", "-c:v", enc, "-f", "null", "-"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            encoders.push(enc.to_string());
        }
    }
    FfmpegInfo { found: true, path: ff.to_string_lossy().to_string(), version, encoders }
}

/// FFmpeg 7+ prefers `-/filter_complex file`; older builds use `-filter_complex_script`.
fn filter_script_flag(version: &str) -> &'static str {
    let major = version
        .split_whitespace()
        .nth(2)
        .map(|v| v.trim_start_matches('n'))
        .and_then(|v| v.split('.').next())
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(0);
    if major >= 7 { "-/filter_complex" } else { "-filter_complex_script" }
}

#[derive(Deserialize)]
pub struct FontRequest {
    families: Vec<String>,
    bold: bool,
    /// Every character the font must contain.
    #[serde(default)]
    sample: String,
}

/// All installed fonts (Windows Fonts folder, per-user fonts, Linux/macOS system fonts). Loaded once.
fn font_db() -> &'static fontdb::Database {
    static DB: std::sync::OnceLock<fontdb::Database> = std::sync::OnceLock::new();
    DB.get_or_init(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        db
    })
}

/// True when the face has a glyph for every character of `sample`.
fn covers(db: &fontdb::Database, id: fontdb::ID, sample: &str) -> bool {
    db.with_face_data(id, |data, index| {
        ttf_parser::Face::parse(data, index)
            .map(|f| sample.chars().all(|c| c.is_whitespace() || f.glyph_index(c).is_some()))
            .unwrap_or(false)
    })
    .unwrap_or(false)
}

fn face_path(db: &fontdb::Database, id: fontdb::ID) -> Option<PathBuf> {
    match db.face_source(id)?.0 {
        fontdb::Source::File(p) | fontdb::Source::SharedFile(p, _) => Some(p),
        fontdb::Source::Binary(_) => None,
    }
}

/// Pick a font file: the first wanted family that has every character, then any installed
/// font that does (so Hinglish never shows boxes), then the first wanted family anyway.
fn resolve_font(req: &FontRequest) -> Option<PathBuf> {
    let db = font_db();
    let weight = if req.bold { fontdb::Weight::BOLD } else { fontdb::Weight::NORMAL };
    let query = |families: &[fontdb::Family]| {
        db.query(&fontdb::Query { families, weight, stretch: fontdb::Stretch::Normal, style: fontdb::Style::Normal })
    };
    let wanted: Vec<fontdb::ID> = req.families.iter().filter_map(|f| query(&[fontdb::Family::Name(f)])).collect();
    if let Some(id) = wanted.iter().copied().find(|&id| covers(db, id, &req.sample)) {
        return face_path(db, id);
    }
    // Any installed face with full coverage, closest weight first.
    let mut any: Vec<&fontdb::FaceInfo> = db.faces().filter(|f| f.style == fontdb::Style::Normal).collect();
    any.sort_by_key(|f| (f.weight.0 as i32 - weight.0 as i32).abs());
    if let Some(f) = any.into_iter().find(|f| covers(db, f.id, &req.sample)) {
        return face_path(db, f.id);
    }
    let id = wanted.first().copied().or_else(|| query(&[fontdb::Family::SansSerif])).or_else(|| db.faces().next().map(|f| f.id))?;
    face_path(db, id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportJob {
    inputs: Vec<String>,
    fonts: Vec<FontRequest>,
    filter: String,
    text_files: Vec<String>,
    output: Vec<String>,
    duration: f64,
}

#[derive(Serialize, Clone)]
struct Progress {
    seconds: f64,
    done: bool,
    error: Option<String>,
    output: String,
}

#[derive(Default)]
pub struct ExportState(pub Arc<Mutex<Option<Child>>>);

#[tauri::command]
pub fn export_video(app: AppHandle, state: tauri::State<'_, ExportState>, job: ExportJob, output: String) -> Result<(), String> {
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    if state.0.lock().map_err(|e| e.to_string())?.is_some() {
        return Err("Ek export pehle se chal raha hai".into());
    }
    // Work folder for the filter graph and text files, so the graph can use short relative names.
    let work = std::env::temp_dir().join(format!(
        "tfs-export-{}",
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
    ));
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    std::fs::write(work.join("graph.txt"), &job.filter).map_err(|e| e.to_string())?;
    for (i, t) in job.text_files.iter().enumerate() {
        std::fs::write(work.join(format!("t{i}.txt")), t).map_err(|e| e.to_string())?;
    }
    // Copy each font in under a short name so the filter graph never has to escape Windows paths.
    for (i, req) in job.fonts.iter().enumerate() {
        let src = resolve_font(req).ok_or_else(|| format!("Font nahi mila: {}", req.families.join(", ")))?;
        std::fs::copy(&src, work.join(format!("f{i}.font"))).map_err(|e| format!("Font copy nahi hua ({}): {e}", src.display()))?;
    }
    let version = command(&ff)
        .arg("-version")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().next().unwrap_or("").to_string())
        .unwrap_or_default();

    let mut cmd = command(&ff);
    cmd.current_dir(&work)
        .args(["-y", "-hide_banner", "-nostats", "-loglevel", "error", "-progress", "pipe:1"])
        .args(&job.inputs)
        .args([filter_script_flag(&version), "graph.txt"])
        .args(&job.output)
        .arg(&output)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("FFmpeg start nahi hua: {e}"))?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    *state.0.lock().map_err(|e| e.to_string())? = Some(child);

    let slot = state.0.clone();
    let send = move |app: &AppHandle, p: Progress| {
        let _ = app.emit("export-progress", p);
    };
    let errors = Arc::new(Mutex::new(Vec::<String>::new()));
    let err_lines = errors.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let mut e = err_lines.lock().unwrap();
            e.push(line);
            if e.len() > 40 {
                e.remove(0);
            }
        }
    });
    let out_path = output.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(v) = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms=")) {
                if let Ok(us) = v.trim().parse::<f64>() {
                    let seconds = (us / 1_000_000.0).min(job.duration);
                    send(&app, Progress { seconds, done: false, error: None, output: out_path.clone() });
                }
            }
        }
        // stdout closed: FFmpeg finished or was cancelled.
        let status = loop {
            let mut guard = slot.lock().unwrap();
            match guard.as_mut() {
                None => break None,
                Some(c) => match c.try_wait() {
                    Ok(Some(s)) => {
                        *guard = None;
                        break Some(s);
                    }
                    Ok(None) => {}
                    Err(_) => {
                        *guard = None;
                        break None;
                    }
                },
            }
            drop(guard);
            std::thread::sleep(std::time::Duration::from_millis(100));
        };
        std::thread::sleep(std::time::Duration::from_millis(100));
        let error = match status {
            Some(s) if s.success() => None,
            Some(_) => {
                let log = errors.lock().unwrap().join("\n");
                Some(if log.is_empty() { "FFmpeg ne error diya".into() } else { log })
            }
            None => Some("Export cancel hua".into()),
        };
        if error.is_some() {
            let _ = std::fs::remove_file(&out_path);
        }
        let _ = std::fs::remove_dir_all(&work);
        send(&app, Progress { seconds: if error.is_none() { job.duration } else { 0.0 }, done: true, error, output: out_path });
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_export(state: tauri::State<'_, ExportState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_filter_flag_by_version() {
        assert_eq!(filter_script_flag("ffmpeg version 6.1.1-3ubuntu5 Copyright"), "-filter_complex_script");
        assert_eq!(filter_script_flag("ffmpeg version 7.1-full_build-www.gyan.dev"), "-/filter_complex");
        assert_eq!(filter_script_flag("ffmpeg version n8.0 Copyright"), "-/filter_complex");
        assert_eq!(filter_script_flag("ffmpeg version N-118000-gabc"), "-filter_complex_script");
    }

    #[test]
    fn finds_some_font() {
        let req = FontRequest { families: vec!["Definitely Not A Font".into()], bold: true, sample: "Ab".into() };
        // Falls back to an installed sans-serif when the family is missing.
        if !font_db().is_empty() {
            assert!(resolve_font(&req).is_some());
        }
    }

    #[test]
    fn parses_rates() {
        assert!((parse_rate("30000/1001") - 29.97).abs() < 0.01);
        assert_eq!(parse_rate("0/0"), 0.0);
    }
}
