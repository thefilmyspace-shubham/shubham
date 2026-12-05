//! Auto Captions: speech to text with Whisper (whisper.cpp), all on the computer.
//! The model file is downloaded once (Hugging Face) into the app's data folder.
//! Audio never leaves the computer.

use crate::ffmpeg::{cache_dir, cache_key, command, locate};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

const RATE: usize = 16000;
const MODEL_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";

/// (id, file, label, approximate size in MB)
pub const MODELS: &[(&str, &str, &str, u32)] = &[
    ("best", "ggml-large-v3-turbo-q5_0.bin", "Best (Hindi ke liye sahi)", 548),
    ("fast", "ggml-small-q5_1.bin", "Tez (kam accurate)", 181),
];

#[derive(Serialize, Clone)]
pub struct ModelInfo {
    id: String,
    label: String,
    size_mb: u32,
    ready: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Word {
    /// Seconds from the start of the file.
    pub t0: f64,
    pub t1: f64,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Transcript {
    pub lang: String,
    pub words: Vec<Word>,
}

#[derive(Serialize, Clone)]
struct Progress {
    stage: &'static str,
    pct: f64,
}

static CANCEL: AtomicBool = AtomicBool::new(false);
/// The last model loaded, kept for the next clip (loading the big one takes a few seconds).
static LOADED: OnceLock<Mutex<Option<(PathBuf, Arc<WhisperContext>)>>> = OnceLock::new();

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("models");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn model_file(id: &str) -> Result<&'static str, String> {
    MODELS.iter().find(|m| m.0 == id).map(|m| m.1).ok_or_else(|| format!("Model '{id}' nahi pata"))
}

/// A whisper.cpp model starts with the ggml magic ("lmgg" on disk).
fn is_model(path: &Path) -> bool {
    let mut head = [0u8; 4];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"lmgg"
}

#[tauri::command]
pub fn captions_models(app: AppHandle) -> Result<Vec<ModelInfo>, String> {
    let dir = models_dir(&app)?;
    Ok(MODELS
        .iter()
        .map(|(id, file, label, mb)| ModelInfo { id: id.to_string(), label: label.to_string(), size_mb: *mb, ready: is_model(&dir.join(file)) })
        .collect())
}

#[tauri::command]
pub fn captions_cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// Download a model once, with progress. Written to a .part file and renamed when complete.
#[tauri::command(async)]
pub fn captions_download(app: AppHandle, model: String) -> Result<(), String> {
    let file = model_file(&model)?;
    let dest = models_dir(&app)?.join(file);
    if is_model(&dest) {
        return Ok(());
    }
    CANCEL.store(false, Ordering::SeqCst);
    let res = ureq::get(&format!("{MODEL_URL}{file}"))
        .call()
        .map_err(|e| format!("Model download nahi hua (internet?): {e}"))?;
    let total: u64 = res.header("Content-Length").and_then(|s| s.parse().ok()).unwrap_or(0);
    let part = dest.with_extension("part");
    let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut reader = res.into_reader();
    let mut buf = vec![0u8; 1 << 16];
    let (mut done, mut last) = (0u64, -1.0);
    loop {
        if CANCEL.load(Ordering::SeqCst) {
            drop(out);
            let _ = std::fs::remove_file(&part);
            return Err("Cancel".into());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("Download beech mein ruk gaya: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        if total > 0 {
            let pct = (done as f64 / total as f64 * 100.0).floor();
            if pct != last {
                last = pct;
                let _ = app.emit("captions-progress", Progress { stage: "download", pct });
            }
        }
    }
    out.flush().map_err(|e| e.to_string())?;
    drop(out);
    if (total > 0 && done != total) || !is_model(&part) {
        let _ = std::fs::remove_file(&part);
        return Err("Model file adhoori aayi, dobara try karo".into());
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    Ok(())
}

fn context(path: &Path) -> Result<Arc<WhisperContext>, String> {
    let slot = LOADED.get_or_init(|| Mutex::new(None));
    let mut guard = slot.lock().map_err(|_| "model lock")?;
    if let Some((p, ctx)) = guard.as_ref() {
        if p == path {
            return Ok(ctx.clone());
        }
    }
    *guard = None; // free the old model before loading another
    let ctx = WhisperContext::new_with_params(path, WhisperContextParameters::default()).map_err(|e| format!("Model load nahi hua: {e}"))?;
    let ctx = Arc::new(ctx);
    *guard = Some((path.to_path_buf(), ctx.clone()));
    Ok(ctx)
}

/// Words with timings from 16 kHz mono samples. `lang` is a Whisper code ("hi", "en") or "auto".
pub fn transcribe_samples(
    model: &Path,
    samples: &[f32],
    lang: &str,
    mut progress: impl FnMut(i32) + 'static,
) -> Result<Transcript, String> {
    let ctx = context(model)?;
    let mut state = ctx.create_state().map_err(|e| e.to_string())?;
    let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8);
    p.set_n_threads(threads as i32);
    p.set_language(Some(lang));
    p.set_translate(false);
    // One segment per word, so captions can be cut anywhere.
    p.set_token_timestamps(true);
    p.set_max_len(1);
    p.set_split_on_word(true);
    p.set_suppress_nst(true);
    p.set_print_progress(false);
    p.set_print_realtime(false);
    p.set_print_special(false);
    p.set_print_timestamps(false);
    p.set_progress_callback_safe(move |pct: i32| progress(pct));
    p.set_abort_callback_safe(|| CANCEL.load(Ordering::SeqCst));
    state.full(p, samples).map_err(|e| {
        if CANCEL.load(Ordering::SeqCst) {
            "Cancel".to_string()
        } else {
            format!("Captions nahi bane: {e}")
        }
    })?;
    if CANCEL.load(Ordering::SeqCst) {
        return Err("Cancel".into());
    }
    let mut words = Vec::new();
    for seg in state.as_iter() {
        let text = seg.to_str_lossy().map(|s| s.trim().to_string()).unwrap_or_default();
        // Skip empty segments and non-speech tags like [Music] or (applause).
        if text.is_empty() || text.starts_with('[') || text.starts_with('(') || text.chars().all(|c| !c.is_alphanumeric()) && text.chars().count() < 2 {
            continue;
        }
        let (t0, t1) = (seg.start_timestamp() as f64 / 100.0, seg.end_timestamp() as f64 / 100.0);
        words.push(Word { t0, t1: t1.max(t0 + 0.05), text });
    }
    let lang = if lang == "auto" {
        whisper_rs::get_lang_str(state.full_lang_id_from_state()).unwrap_or("auto").to_string()
    } else {
        lang.to_string()
    };
    Ok(Transcript { lang, words })
}

/// 16 kHz mono samples of `path`, optionally only `from..to` seconds.
fn read_audio(app: &AppHandle, path: &str, range: Option<(f64, f64)>) -> Result<Vec<f32>, String> {
    let ff = locate(app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let mut cmd = command(&ff);
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if let Some((from, to)) = range {
        cmd.args(["-ss", &format!("{from:.3}"), "-t", &format!("{:.3}", to - from)]);
    }
    let mut child = cmd
        .arg("-i")
        .arg(path)
        .args(["-map", "0:a:0", "-vn", "-ac", "1", "-ar", &RATE.to_string(), "-f", "f32le", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    child.stdout.take().ok_or("no output")?.read_to_end(&mut raw).map_err(|e| e.to_string())?;
    if !child.wait().map_err(|e| e.to_string())?.success() || raw.is_empty() {
        return Err("Is file mein awaaz nahi mili".into());
    }
    Ok(raw.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
}

/// Transcribe a media file, or just the part `from..to` the timeline uses (cached per file,
/// part, language and model). Word times are always seconds from the start of the file.
#[tauri::command(async)]
pub fn transcribe(app: AppHandle, path: String, lang: String, model: String, from: Option<f64>, to: Option<f64>) -> Result<Transcript, String> {
    let range = match (from, to) {
        (Some(a), Some(b)) if b > a => Some((a.max(0.0), b)),
        _ => None,
    };
    let part = range.map(|(a, b)| format!("-{}-{}", (a * 1000.0) as u64, (b * 1000.0) as u64)).unwrap_or_default();
    let cache = cache_dir(&app, "captions")?.join(format!("{}{part}-{lang}-{model}.json", cache_key(&path)?));
    if let Ok(s) = std::fs::read_to_string(&cache) {
        if let Ok(t) = serde_json::from_str::<Transcript>(&s) {
            return Ok(t);
        }
    }
    let file = models_dir(&app)?.join(model_file(&model)?);
    if !is_model(&file) {
        return Err("Pehle model download karo".into());
    }
    CANCEL.store(false, Ordering::SeqCst);
    let _ = app.emit("captions-progress", Progress { stage: "listen", pct: 0.0 });
    let samples = read_audio(&app, &path, range)?;
    let a = app.clone();
    let mut t = transcribe_samples(&file, &samples, &lang, move |pct| {
        let _ = a.emit("captions-progress", Progress { stage: "listen", pct: pct as f64 });
    })?;
    let offset = range.map(|r| r.0).unwrap_or(0.0);
    for w in &mut t.words {
        w.t0 += offset;
        w.t1 += offset;
    }
    let _ = std::fs::write(&cache, serde_json::to_string(&t).unwrap_or_default());
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Needs a model and speech; CI sets these (tiny model + FFmpeg's flite voice saying "hello world ...").
    #[test]
    fn transcribes_speech() {
        let (Ok(model), Ok(audio)) = (std::env::var("TFS_WHISPER_MODEL"), std::env::var("TFS_WHISPER_AUDIO")) else {
            eprintln!("skipped: TFS_WHISPER_MODEL / TFS_WHISPER_AUDIO not set");
            return;
        };
        let raw = std::fs::read(audio).unwrap();
        let samples: Vec<f32> = raw.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
        let t = transcribe_samples(Path::new(&model), &samples, "en", |_| {}).unwrap();
        let text = t.words.iter().map(|w| w.text.to_lowercase()).collect::<Vec<_>>().join(" ");
        eprintln!("{text} {:?}", t.words);
        assert!(text.contains("hello"), "got: {text}");
        assert!(t.words.len() >= 3);
        // Words come in order, with sensible times inside the audio.
        let len = samples.len() as f64 / RATE as f64;
        for w in t.words.windows(2) {
            assert!(w[0].t0 <= w[1].t0 + 1e-6);
        }
        assert!(t.words.iter().all(|w| w.t0 >= 0.0 && w.t1 <= len + 0.5));
    }

    #[test]
    fn rejects_files_that_are_not_models() {
        let p = std::env::temp_dir().join("tfs-not-a-model.bin");
        std::fs::write(&p, b"<html>404</html>").unwrap();
        assert!(!is_model(&p));
        assert!(model_file("best").is_ok() && model_file("nope").is_err());
    }
}
