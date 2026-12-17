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
    /// e.g. "h264", "hevc", "prores".
    codec: String,
    /// e.g. "yuv420p", "yuv420p10le".
    pix_fmt: String,
    /// "hlg" (DJI / iPhone HDR), "pq", or "" for normal video.
    hdr: String,
}

/// HDR → normal colour (BT.709). Same filters as TONE_MAP in src/model/export.ts.
pub fn tone_map(hdr: &str) -> Option<&'static str> {
    match hdr {
        "hlg" => Some("zscale=tin=arib-std-b67:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=1000,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.7:peak=1.8:desat=0,zscale=t=bt709:m=bt709:r=tv"),
        "pq" => Some("zscale=tin=smpte2084:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv"),
        _ => None,
    }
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
                p.codec = s["codec_name"].as_str().unwrap_or("").to_string();
                p.pix_fmt = s["pix_fmt"].as_str().unwrap_or("").to_string();
                p.hdr = match s["color_transfer"].as_str() {
                    Some("arib-std-b67") => "hlg",
                    Some("smpte2084") => "pq",
                    _ => "",
                }
                .to_string();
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

/// True when this encoder accepts a frame on this PC (listing it in -encoders is not enough).
fn encoder_works(ff: &Path, enc: &str) -> bool {
    command(ff)
        .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1", "-frames:v", "1", "-c:v", enc, "-f", "null", "-"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// Fastest working H.264 encoder for proxies: NVIDIA, Intel, AMD, then CPU. Checked once.
fn proxy_encoder(ff: &Path) -> &'static str {
    static ENC: std::sync::OnceLock<&'static str> = std::sync::OnceLock::new();
    ENC.get_or_init(|| ["h264_nvenc", "h264_qsv", "h264_amf"].into_iter().find(|e| encoder_works(ff, e)).unwrap_or("libx264"))
}

#[derive(Serialize, Clone)]
struct ProxyProgress {
    path: String,
    pct: f64,
}

/// Make (or reuse) a light 720p H.264 copy for smooth preview. Exports always use the original.
/// Proxies live in the app cache, keyed by path + size + modified time, so edits to the file make a new one.
#[tauri::command(async)]
pub fn make_proxy(app: AppHandle, path: String, duration: f64, team: Option<String>) -> Result<String, String> {
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let key = cache_key(&path)?;
    let dir = cache_dir(&app, "proxies")?;
    let team = team.filter(|t| !t.is_empty());
    // Already made on this computer: answer at once, without ffprobe, so a big project opens fast.
    let sdr = dir.join(format!("{key}-sdr.mp4"));
    let plain = dir.join(format!("{key}.mp4"));
    let checked = dir.join(format!("{key}.ok"));
    let quick = if sdr.is_file() { Some((sdr.clone(), true)) } else if plain.is_file() && checked.is_file() { Some((plain.clone(), false)) } else { None };
    if let Some((out, hdr)) = quick {
        if let Some(sh) = team.as_ref().and_then(|t| crate::team::team_proxy(t, Path::new(&path), hdr).ok()) {
            crate::team::share_proxy(&out, &sh);
        }
        return Ok(out.to_string_lossy().to_string());
    }
    // HDR footage gets a colour-corrected proxy (older proxies of it looked dull, so the name changed).
    let hdr = probe_media(app.clone(), path.clone()).map(|p| p.hdr).unwrap_or_default();
    let tone = tone_map(&hdr);
    let out = if tone.is_some() { sdr } else { plain };
    // Not HDR: remember that, so next time the plain proxy is used without asking ffprobe.
    let mark = || {
        if tone.is_none() {
            let _ = std::fs::write(&checked, b"");
        }
    };
    // Team folder: a teammate may already have made this proxy (same footage, any path).
    let shared = team.and_then(|t| crate::team::team_proxy(&t, Path::new(&path), tone.is_some()).ok());
    if out.is_file() {
        mark();
        if let Some(sh) = &shared {
            crate::team::share_proxy(&out, sh);
        }
        return Ok(out.to_string_lossy().to_string());
    }
    if let Some(sh) = shared.as_ref().filter(|sh| sh.is_file()) {
        return Ok(sh.to_string_lossy().to_string());
    }
    static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dir.join(format!("{key}.{}-{n}.part.mp4", std::process::id()));
    let report = |pct: f64| {
        let _ = app.emit("proxy-progress", ProxyProgress { path: path.clone(), pct });
    };
    // DJI cameras record a small H.264 copy next to each clip (same name, .LRF). Re-using it takes a second.
    let mut result = Err(String::new());
    let enc = proxy_encoder(&ff);
    if let Some(lrf) = dji_lrf(Path::new(&path)) {
        if let Ok(p) = probe_media(app.clone(), lrf.to_string_lossy().to_string()) {
            let same_length = duration <= 0.0 || (p.duration - duration).abs() < 1.0;
            let h264 = p.codec == "h264" && (p.pix_fmt == "yuv420p" || p.pix_fmt == "yuvj420p");
            if same_length && h264 && tone_map(&p.hdr).is_none() {
                result = remux_proxy(&ff, &lrf, &tmp);
            } else if same_length && tone_map(&p.hdr).is_some() {
                // HLG low-res copy: still far quicker to colour-correct than the 4K original.
                result = encode_proxy(&ff, &lrf, &tmp, enc, false, duration, tone_map(&p.hdr), &report);
            }
        }
    }
    if result.is_err() {
        // GPU decode (NVIDIA / Intel / AMD, picked by FFmpeg) + GPU encode: several times faster than CPU for HEVC 10-bit.
        result = encode_proxy(&ff, Path::new(&path), &tmp, enc, true, duration, tone, &report);
    }
    if result.is_err() {
        // Driver trouble or GPU busy: plain CPU always works.
        result = encode_proxy(&ff, Path::new(&path), &tmp, "libx264", false, duration, tone, &report);
    }
    if result.is_err() && tone.is_some() {
        // FFmpeg without zscale: a proxy with dull colour is still better than none.
        result = encode_proxy(&ff, Path::new(&path), &tmp, "libx264", false, duration, None, &report);
    }
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if !out.is_file() {
        std::fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    } else {
        let _ = std::fs::remove_file(&tmp);
    }
    mark();
    if let Some(sh) = &shared {
        crate::team::share_proxy(&out, sh);
    }
    Ok(out.to_string_lossy().to_string())
}

/// Stable cache name for a file: changes when the file is replaced or edited (size or modified time).
/// FNV-1a, so the same file keeps the same name across app updates.
pub fn cache_key(path: &str) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("File nahi mili: {e}"))?;
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
    let mut h: u64 = 0xcbf29ce484222325;
    for b in path.as_bytes().iter().chain(&meta.len().to_le_bytes()).chain(&modified.to_le_bytes()) {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    Ok(format!("{h:016x}"))
}

pub fn cache_dir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(name);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// The DJI low-resolution copy of a clip, if the camera wrote one.
fn dji_lrf(path: &Path) -> Option<PathBuf> {
    ["LRF", "lrf"].iter().map(|e| path.with_extension(e)).find(|p| p.is_file())
}

/// Copy the video as is (already light H.264) into an .mp4 the webview can open.
fn remux_proxy(ff: &Path, input: &Path, tmp: &Path) -> Result<(), String> {
    let out = command(ff)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(input)
        .args(["-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-f", "mp4"])
        .arg(tmp)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).to_string()) }
}

/// One proxy encode: short side 720 px, 8-bit 4:2:0 H.264 (every webview decodes it), keyframe every 0.5 s for fast scrubbing.
#[allow(clippy::too_many_arguments)]
fn encode_proxy(ff: &Path, input: &Path, tmp: &Path, enc: &str, hw_decode: bool, duration: f64, tone: Option<&str>, report: &dyn Fn(f64)) -> Result<(), String> {
    // Scale first (cheap), then tone map the small picture. Lanczos keeps the preview sharp.
    let scale = "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)':flags=lanczos";
    let vf = match tone {
        Some(t) => format!("{scale},{t},format=yuv420p"),
        None => format!("{scale},format=yuv420p"),
    };
    let quality: &[&str] = match enc {
        "libx264" => &["-preset", "superfast", "-crf", "21"],
        "h264_nvenc" => &["-preset", "p2", "-rc", "vbr", "-cq", "23", "-b:v", "0"],
        "h264_qsv" => &["-preset", "veryfast", "-global_quality", "23"],
        _ => &["-quality", "speed", "-rc", "cqp", "-qp_i", "22", "-qp_p", "24"],
    };
    let mut cmd = command(ff);
    cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1"]);
    if hw_decode {
        cmd.args(["-hwaccel", "auto"]);
    }
    let mut child = cmd
        .arg("-i")
        .arg(input)
        .args(["-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn"])
        .args(["-vf", &vf, "-c:v", enc])
        .args(quality)
        .args(["-g", "15", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4"])
        .arg(tmp)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Read stderr on its own thread so a chatty FFmpeg can never block on a full pipe.
    let stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        let mut s = String::new();
        if let Some(mut e) = stderr {
            use std::io::Read;
            let _ = e.read_to_string(&mut s);
        }
        s
    });
    if let Some(stdout) = child.stdout.take() {
        let mut last = -1.0;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(v) = line.strip_prefix("out_time_us=") {
                if let (Ok(us), true) = (v.trim().parse::<f64>(), duration > 0.0) {
                    let pct = (us / 1e6 / duration * 100.0).clamp(0.0, 99.0).floor();
                    if pct != last {
                        last = pct;
                        report(pct);
                    }
                }
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let err = errors.join().unwrap_or_default();
    if status.success() {
        Ok(())
    } else {
        Err(err.lines().last().unwrap_or("proxy fail").to_string())
    }
}

/// A small JPEG of one frame (about a third in, at most 1.5 s), as a data: URL. Works for every codec FFmpeg reads,
/// so HEVC / 10-bit clips get a thumbnail long before their proxy is ready.
#[tauri::command(async)]
pub fn make_thumb(app: AppHandle, path: String, duration: f64) -> Result<String, String> {
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let at = if duration > 0.0 { (duration / 3.0).min(1.5) } else { 0.0 };
    let out = command(&ff)
        .args(["-hide_banner", "-loglevel", "error", "-ss", &format!("{at:.3}"), "-i"])
        .arg(&path)
        .args(["-frames:v", "1", "-vf", "scale='if(gt(iw,ih),320,-2)':'if(gt(iw,ih),-2,320)',format=yuvj420p", "-q:v", "5", "-f", "image2pipe", "-c:v", "mjpeg", "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err(String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("thumb fail").to_string());
    }
    Ok(format!("data:image/jpeg;base64,{}", base64(&out.stdout)))
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                s.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                s.push('=');
            }
        }
    }
    s
}

/// Extensions TFS Pro can import.
const MEDIA_EXT: &[&str] = &[
    "mp4", "mov", "mkv", "webm", "m4v", "avi", "mxf", "mts", "m2ts", "3gp", "mp3", "wav", "aac", "m4a", "flac", "ogg", "opus",
    "png", "jpg", "jpeg", "webp", "gif", "bmp",
];

fn collect(path: &Path, depth: u32, out: &mut Vec<String>) {
    if path.is_dir() {
        if depth > 6 {
            return;
        }
        let mut entries: Vec<PathBuf> = std::fs::read_dir(path)
            .map(|rd| rd.filter_map(Result::ok).map(|e| e.path()).collect())
            .unwrap_or_default();
        entries.sort();
        for e in entries {
            let hidden = e.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with('.'));
            if !hidden {
                collect(&e, depth + 1, out);
            }
        }
    } else if path
        .extension()
        .and_then(|x| x.to_str())
        .is_some_and(|x| MEDIA_EXT.contains(&x.to_ascii_lowercase().as_str()))
    {
        out.push(path.to_string_lossy().to_string());
    }
}

/// Expand folders (with sub-folders) into the media files inside them, in name order.
#[tauri::command]
pub fn list_media(paths: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for p in paths {
        collect(Path::new(&p), 0, &mut out);
    }
    out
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
        if encoder_works(&ff, enc) {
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

/// The app's own fonts folder (Baloo 2, Poppins...), set once at start.
static APP_FONTS: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

pub fn set_app_fonts(dir: PathBuf) {
    let _ = APP_FONTS.set(dir);
}

/// The fonts that ship with the app, then all installed fonts (Windows Fonts folder,
/// per-user fonts, Linux/macOS system fonts). Loaded once.
fn font_db() -> &'static fontdb::Database {
    static DB: std::sync::OnceLock<fontdb::Database> = std::sync::OnceLock::new();
    DB.get_or_init(|| {
        let mut db = fontdb::Database::new();
        if let Some(dir) = APP_FONTS.get() {
            db.load_fonts_dir(dir);
        }
        // Running from the source tree (dev, tests).
        if cfg!(debug_assertions) {
            db.load_fonts_dir(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../public/fonts"));
        }
        db.load_system_fonts();
        db
    })
}

/// Font families on this computer (and the app's own), for the Font Finder.
#[tauri::command(async)]
pub fn font_families() -> Vec<String> {
    let mut names: Vec<String> = font_db()
        .faces()
        .filter_map(|f| f.families.first().map(|(n, _)| n.trim().to_string()))
        .filter(|n| !n.is_empty() && !n.starts_with('.'))
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    names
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
    #[serde(default)]
    lut_files: Vec<String>,
    /// Base64 PNG of each clip mask.
    #[serde(default)]
    mask_files: Vec<String>,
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
    for (i, l) in job.lut_files.iter().enumerate() {
        std::fs::write(work.join(format!("l{i}.cube")), l).map_err(|e| e.to_string())?;
    }
    for (i, m) in job.mask_files.iter().enumerate() {
        use base64::Engine;
        let png = base64::engine::general_purpose::STANDARD.decode(m).map_err(|e| format!("mask {i}: {e}"))?;
        std::fs::write(work.join(format!("m{i}.png")), png).map_err(|e| e.to_string())?;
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
    fn uses_the_bundled_fonts() {
        let req = |f: &str, bold: bool, sample: &str| FontRequest { families: vec![f.into()], bold, sample: sample.into() };
        let name = |r: FontRequest| resolve_font(&r).unwrap().file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(name(req("Baloo 2", true, "Kya बात hai")), "Baloo2-ExtraBold.ttf");
        assert_eq!(name(req("Baloo 2", false, "kya baat")), "Baloo2-Regular.ttf");
        assert_eq!(name(req("Poppins", true, "Sale")), "Poppins-ExtraBold.ttf");
        assert_eq!(name(req("Montserrat", true, "Sale")), "Montserrat-ExtraBold.ttf");
        assert_eq!(name(req("Anton", false, "SALE")), "Anton-Regular.ttf");
        assert_eq!(name(req("Bebas Neue", false, "SALE")), "BebasNeue-Regular.ttf");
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
    fn lists_media_in_folders() {
        let dir = std::env::temp_dir().join(format!("tfs-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::create_dir_all(dir.join(".hidden")).unwrap();
        for f in ["a.MP4", "sub/b.mov", "notes.txt", ".hidden/c.mp4", "sub/d.jpg"] {
            std::fs::write(dir.join(f), b"x").unwrap();
        }
        let found = list_media(vec![dir.to_string_lossy().to_string()]);
        let names: Vec<String> = found.iter().map(|p| Path::new(p).file_name().unwrap().to_string_lossy().to_string()).collect();
        assert_eq!(names, vec!["a.MP4", "b.mov", "d.jpg"]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn proxies_hevc_10bit_to_8bit_h264() {
        let ff = Path::new("ffmpeg");
        let dir = std::env::temp_dir().join(format!("tfs-proxy-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("dji.mp4");
        // A small stand-in for a DJI D-Log clip: HEVC Main10, 4K-ish, with sound.
        let made = command(ff)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=2160x3840:r=30:d=1", "-f", "lavfi", "-i", "sine=d=1"])
            .args(["-c:v", "libx265", "-pix_fmt", "yuv420p10le", "-x265-params", "log-level=error", "-c:a", "aac", "-shortest"])
            .arg(&src)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !made {
            eprintln!("skipped: no ffmpeg with libx265 here");
            return;
        }
        let out = dir.join("proxy.mp4");
        let seen = std::sync::Mutex::new(Vec::new());
        encode_proxy(ff, &src, &out, "libx264", true, 1.0, None, &|p| seen.lock().unwrap().push(p)).unwrap();
        let probe = command(Path::new("ffprobe"))
            .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,pix_fmt,width,height", "-of", "csv=p=0"])
            .arg(&out)
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&probe.stdout).trim(), "h264,720,1280,yuv420p");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Average saturation of the first frame (FFmpeg signalstats SATAVG).
    fn saturation(file: &Path) -> f64 {
        let out = command(Path::new("ffmpeg"))
            .args(["-v", "error", "-i"])
            .arg(file)
            .args(["-frames:v", "1", "-vf", "signalstats,metadata=print:key=lavfi.signalstats.SATAVG:file=-", "-f", "null", "-"])
            .output()
            .unwrap();
        let s = String::from_utf8_lossy(&out.stdout);
        s.split("SATAVG=").nth(1).and_then(|v| v.lines().next()).and_then(|v| v.trim().parse().ok()).unwrap_or(0.0)
    }

    #[test]
    fn hlg_proxy_keeps_its_colour() {
        let ff = Path::new("ffmpeg");
        let dir = std::env::temp_dir().join(format!("tfs-hlg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("hlg.mp4");
        // Colour bars turned into HLG the way cameras record it (BT.2020, 10-bit, tagged).
        let made = command(ff)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "smptehdbars=s=1280x720:d=1"])
            .args(["-vf", "zscale=tin=bt709:min=bt709:pin=bt709:rin=tv:t=arib-std-b67:m=bt2020nc:p=bt2020:r=tv:npl=1000,format=yuv420p10le"])
            .args(["-c:v", "libx265", "-x265-params", "log-level=error", "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc"])
            .arg(&src)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !made {
            eprintln!("skipped: no ffmpeg with zscale + libx265 here");
            return;
        }
        let none = |_: f64| {};
        let (dull, fixed) = (dir.join("dull.mp4"), dir.join("fixed.mp4"));
        encode_proxy(ff, &src, &dull, "libx264", false, 1.0, None, &none).unwrap();
        encode_proxy(ff, &src, &fixed, "libx264", false, 1.0, tone_map("hlg"), &none).unwrap();
        let bars = dir.join("bars.mp4");
        command(ff).args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "smptehdbars=s=1280x720:d=1", "-pix_fmt", "yuv420p"]).arg(&bars).status().unwrap();
        let (a, b, orig) = (saturation(&dull), saturation(&fixed), saturation(&bars));
        eprintln!("saturation: original {orig:.1}, plain proxy {a:.1}, tone mapped {b:.1}");
        assert!(b > a * 1.3, "tone mapped proxy should be clearly more colourful");
        assert!((b - orig).abs() / orig < 0.25, "and close to the original colours");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn encodes_base64() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn finds_dji_low_res_copy() {
        let dir = std::env::temp_dir().join(format!("tfs-lrf-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let clip = dir.join("DJI_0571_D.MP4");
        std::fs::write(&clip, b"").unwrap();
        assert_eq!(dji_lrf(&clip), None);
        std::fs::write(dir.join("DJI_0571_D.LRF"), b"").unwrap();
        assert_eq!(dji_lrf(&clip), Some(dir.join("DJI_0571_D.LRF")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_rates() {
        assert!((parse_rate("30000/1001") - 29.97).abs() < 0.01);
        assert_eq!(parse_rate("0/0"), 0.0);
    }
}

/// Times (seconds) where the picture changes shot: FFmpeg's scene score over a small copy of the video.
pub fn parse_scene_times(stderr: &str) -> Vec<f64> {
    let mut out: Vec<f64> = stderr
        .lines()
        .filter(|l| l.contains("Parsed_showinfo"))
        .filter_map(|l| l.split("pts_time:").nth(1))
        .filter_map(|r| r.split_whitespace().next())
        .filter_map(|v| v.parse::<f64>().ok())
        .collect();
    out.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    // Two cuts closer than 0.2 s are one cut (flashes, fades).
    out.dedup_by(|b, a| *b - *a < 0.2);
    out
}

/// Reference video → its cut times, so an edit can copy its rhythm.
#[tauri::command(async)]
pub fn scene_cuts(app: AppHandle, path: String, threshold: Option<f64>) -> Result<Vec<f64>, String> {
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let t = threshold.unwrap_or(0.3).clamp(0.05, 0.9);
    let out = command(&ff)
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(&path)
        .args(["-an", "-sn", "-vf", &format!("scale=240:-2,select='gt(scene,{t:.3})',showinfo"), "-f", "null", "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    let err = String::from_utf8_lossy(&out.stderr);
    if !out.status.success() {
        return Err(err.lines().last().unwrap_or("scene detect fail").to_string());
    }
    Ok(parse_scene_times(&err))
}

#[cfg(test)]
mod scene_tests {
    use super::parse_scene_times;
    #[test]
    fn reads_cut_times() {
        let log = "[Parsed_showinfo_2 @ 0x1] n:   0 pts:  3000 pts_time:1.5     duration: 1\n\
                   [Parsed_showinfo_2 @ 0x1] n:   1 pts:  3100 pts_time:1.55    duration: 1\n\
                   other line pts_time:9\n\
                   [Parsed_showinfo_2 @ 0x1] n:   2 pts:  8000 pts_time:4       duration: 1\n";
        assert_eq!(parse_scene_times(log), vec![1.5, 4.0]);
    }
}
