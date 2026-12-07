//! Calls to the online services the user has connected with their own keys (stock B-roll, voice,
//! music, song finder, local ComfyUI). Requests go only to the hosts listed here; keys come from the
//! app's settings on this computer and are sent only to their own service.

use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// Services the app may talk to (a host matches itself and its subdomains).
const ALLOWED: &[&str] = &[
    "pexels.com",
    "pixabay.com",
    "freepik.com",
    "freepik.es",
    "elevenlabs.io",
    "audd.io",
    "acrcloud.com",
    "higgsfield.ai",
    // The TFS server (team login, projects, review) on the VPS.
    "thefilmyspace.tech",
    "localhost",
    "127.0.0.1",
];

/// Largest download (stock 4K clips can be big).
const MAX_DOWNLOAD: u64 = 2 * 1024 * 1024 * 1024;

pub fn host_allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) else {
        return false;
    };
    let host_port = rest.split(['/', '?', '#']).next().unwrap_or("");
    // No user:pass@host tricks.
    if host_port.contains('@') {
        return false;
    }
    let host = host_port.split(':').next().unwrap_or("").to_ascii_lowercase();
    let local = host == "localhost" || host == "127.0.0.1";
    // Plain http only for the local ComfyUI.
    if url.starts_with("http://") && !local {
        return false;
    }
    ALLOWED.iter().any(|a| host == *a || host.ends_with(&format!(".{a}")))
}

#[derive(serde::Serialize)]
pub struct WebReply {
    status: u16,
    body: String,
}

/// A finished file a service linked to (generated images and videos often sit on a CDN with its own
/// host): plain https on a public name, fetched with no key and no body, so nothing secret goes there.
pub fn public_file_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host_port = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host_port.contains('@') {
        return false;
    }
    let host = host_port.split(':').next().unwrap_or("").to_ascii_lowercase();
    let ip_like = host.parse::<std::net::IpAddr>().is_ok() || host.starts_with('[') || host.chars().all(|c| c.is_ascii_digit() || c == '.');
    let local = host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") || host.ends_with(".internal") || !host.contains('.');
    !ip_like && !local
}

fn request(method: &str, url: &str, headers: &[(String, String)]) -> Result<ureq::Request, String> {
    if !host_allowed(url) {
        return Err(format!("Ye address allowed nahi hai: {url}"));
    }
    Ok(request_any(method, url, headers))
}

fn request_any(method: &str, url: &str, headers: &[(String, String)]) -> ureq::Request {
    let mut req = ureq::request(method, url).timeout(std::time::Duration::from_secs(300));
    for (k, v) in headers {
        req = req.set(k, v);
    }
    req
}

fn send(req: ureq::Request, body: Option<&str>) -> Result<ureq::Response, String> {
    let r = match body {
        Some(b) => req.set("Content-Type", "application/json").send_string(b),
        None => req.call(),
    };
    match r {
        Ok(resp) => Ok(resp),
        Err(ureq::Error::Status(_, resp)) => Ok(resp),
        Err(e) => Err(format!("Internet / service tak nahi pahunch paaye: {e}")),
    }
}

/// A request whose answer is text (JSON). Error statuses come back as they are, for the caller to explain.
#[tauri::command]
pub async fn web_text(method: String, url: String, headers: Vec<(String, String)>, body: Option<String>) -> Result<WebReply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let resp = send(request(&method, &url, &headers)?, body.as_deref())?;
        let status = resp.status();
        let mut text = String::new();
        resp.into_reader().take(32 * 1024 * 1024).read_to_string(&mut text).map_err(|e| e.to_string())?;
        Ok(WebReply { status, body: text })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Where downloads go: Downloads/TFS Pro/<folder> (the app data folder if there is no Downloads folder).
pub fn save_dir(app: &AppHandle, folder: &str) -> Result<PathBuf, String> {
    let safe: String = folder.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_')).collect();
    let base = app
        .path()
        .download_dir()
        .map(|d| d.join("TFS Pro"))
        .or_else(|_| app.path().app_data_dir().map(|d| d.join("downloads")))
        .map_err(|e| e.to_string())?;
    let dir = base.join(if safe.is_empty() { "Other".into() } else { safe });
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// File name without folders or characters Windows refuses.
pub fn safe_name(name: &str) -> String {
    let n: String = name
        .chars()
        .map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let n = n.trim().trim_matches('.').to_string();
    if n.is_empty() { "download".into() } else { n.chars().take(120).collect() }
}

/// A request whose answer is a file (stock clip, generated voice or music): saved and its path returned.
/// A file of that name already there is reused (the same stock clip is not downloaded twice).
#[tauri::command]
pub async fn web_save(
    app: AppHandle,
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
    folder: String,
    name: String,
    reuse: bool,
) -> Result<String, String> {
    let dir = save_dir(&app, &folder)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = dir.join(safe_name(&name));
        if reuse && path.is_file() && std::fs::metadata(&path).map(|m| m.len() > 0).unwrap_or(false) {
            return Ok(path.to_string_lossy().into_owned());
        }
        let plain = method == "GET" && headers.is_empty() && body.is_none() && public_file_url(&url);
        let req = if plain { request_any(&method, &url, &[]) } else { request(&method, &url, &headers)? };
        let resp = send(req, body.as_deref())?;
        if resp.status() >= 400 {
            let code = resp.status();
            let text = resp.into_string().unwrap_or_default();
            return Err(format!("{code}: {}", text.chars().take(400).collect::<String>()));
        }
        let part = path.with_extension("part");
        let mut file = std::fs::File::create(&part).map_err(|e| format!("File nahi bani: {e}"))?;
        let n = std::io::copy(&mut resp.into_reader().take(MAX_DOWNLOAD), &mut file).map_err(|e| format!("Download beech mein ruk gaya: {e}"))?;
        drop(file);
        if n == 0 {
            let _ = std::fs::remove_file(&part);
            return Err("Khaali file aayi".into());
        }
        std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Upload a file with form fields (AudD song finder); the answer is text.
#[tauri::command]
pub async fn web_upload(url: String, fields: Vec<(String, String)>, file_field: String, path: String) -> Result<WebReply, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let f: Vec<(&str, &str)> = fields.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        let (ctype, body) = crate::telegram::multipart(&f, &file_field, Path::new(&path))?;
        let req = request("POST", &url, &[])?.set("Content-Type", &ctype);
        let resp = match req.send_bytes(&body) {
            Ok(r) => r,
            Err(ureq::Error::Status(_, r)) => r,
            Err(e) => return Err(format!("Internet / service tak nahi pahunch paaye: {e}")),
        };
        let status = resp.status();
        Ok(WebReply { status, body: resp.into_string().unwrap_or_default() })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A recording made in the app (microphone, base64) saved into Downloads/TFS Pro/Recordings.
#[tauri::command]
pub fn save_recording(app: AppHandle, data: String, name: String, ext: String) -> Result<String, String> {
    use base64::Engine;
    if !matches!(ext.as_str(), "webm" | "ogg" | "wav" | "mp4" | "m4a") {
        return Err("Recording ka format galat hai".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let dir = save_dir(&app, "Recordings")?;
    let mut out = dir.join(format!("{}.{ext}", safe_name(&name)));
    let mut k = 2;
    while out.exists() {
        out = dir.join(format!("{} ({k}).{ext}", safe_name(&name)));
        k += 1;
    }
    std::fs::write(&out, bytes).map_err(|e| e.to_string())?;
    Ok(out.to_string_lossy().into_owned())
}

/// A short MP3 of part of a media file (to send to the song finder): `from` seconds, `length` seconds.
#[tauri::command]
pub async fn audio_snippet(app: AppHandle, path: String, from: f64, length: f64) -> Result<String, String> {
    let ffmpeg = crate::ffmpeg::locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    // (The cache key reads the file's size and date, so it takes the real path; the range goes in the name.)
    let out = crate::ffmpeg::cache_dir(&app, "snippets")?.join(format!("{}-{from:.2}-{length:.2}.mp3", crate::ffmpeg::cache_key(&path)?));
    tauri::async_runtime::spawn_blocking(move || {
        let st = crate::ffmpeg::command(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-ss", &format!("{from:.3}"), "-t", &format!("{length:.3}"), "-i", &path, "-vn", "-ac", "1", "-ar", "44100", "-b:a", "128k"])
            .arg(&out)
            .status()
            .map_err(|e| e.to_string())?;
        if !st.success() {
            return Err("Is file se awaaz nahi nikal paayi".into());
        }
        Ok(out.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_connected_services() {
        assert!(host_allowed("https://api.pexels.com/videos/search?query=a"));
        assert!(host_allowed("https://videos.pexels.com/video-files/1/a.mp4"));
        assert!(host_allowed("https://cdn.pixabay.com/video/x.mp4"));
        assert!(host_allowed("https://api.elevenlabs.io/v1/voices"));
        assert!(host_allowed("https://platform.higgsfield.ai/requests/abc/status"));
        assert!(host_allowed("https://api.thefilmyspace.tech/rest/v1/rpc/tfspro_list"));
        assert!(public_file_url("https://d1234.cloudfront.net/out/a.mp4"));
        assert!(!public_file_url("http://d1234.cloudfront.net/a.mp4"));
        assert!(!public_file_url("https://127.0.0.1/a.png"));
        assert!(!public_file_url("https://192.168.1.5:8080/a.png"));
        assert!(!public_file_url("https://[::1]/a.png"));
        assert!(!public_file_url("https://localhost/a.png"));
        assert!(!public_file_url("https://nas/a.png"));
        assert!(!public_file_url("https://user:pw@cdn.example.com/a.png"));
        assert!(host_allowed("https://identify-ap-southeast-1.acrcloud.com/v1/identify"));
        assert!(host_allowed("http://127.0.0.1:8188/prompt"));
        assert!(host_allowed("http://localhost:8188/view?filename=a.png"));
        assert!(!host_allowed("https://evilpexels.com/a"));
        assert!(!host_allowed("https://pexels.com.evil.net/a"));
        assert!(!host_allowed("https://user@evil.net/?x=pexels.com"));
        assert!(!host_allowed("http://api.pexels.com/x"));
        assert!(!host_allowed("file:///etc/passwd"));
        assert!(!host_allowed("https://example.com"));
    }

    #[test]
    fn safe_file_names() {
        assert_eq!(safe_name("../../x.mp4"), "_.._x.mp4");
        assert_eq!(safe_name("a:b?.mp3"), "a_b_.mp3");
        assert_eq!(safe_name("  "), "download");
    }
}
