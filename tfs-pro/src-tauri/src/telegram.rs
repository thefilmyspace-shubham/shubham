//! Send finished exports to the client's Telegram group with the user's own bot.
//! The bot token comes from the app's settings on this computer and is only sent to Telegram.

use std::path::Path;

const API: &str = "https://api.telegram.org";
/// Telegram bots can upload at most 50 MB.
const MAX_UPLOAD: u64 = 50 * 1024 * 1024;

fn check(resp: Result<ureq::Response, ureq::Error>) -> Result<(), String> {
    match resp {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(code, r)) => {
            let body = r.into_string().unwrap_or_default();
            let desc = serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| v["description"].as_str().map(str::to_owned))
                .unwrap_or(body);
            Err(match code {
                401 => "Bot token galat hai (Unauthorized)".into(),
                400 if desc.contains("chat not found") => "Chat nahi mila: bot ko group mein add karo aur chat id / @naam check karo".into(),
                403 => format!("Bot is chat mein message nahi bhej sakta: {desc}"),
                _ => format!("Telegram {code}: {desc}"),
            })
        }
        Err(e) => Err(format!("Telegram tak nahi pahunch paaye: {e}")),
    }
}

/// Multipart body with text fields and one file.
pub(crate) fn multipart(fields: &[(&str, &str)], file_field: &str, file: &Path) -> Result<(String, Vec<u8>), String> {
    let boundary = format!("tfs{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    let mut body = Vec::new();
    for (k, v) in fields {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n").as_bytes());
    }
    let name = file.file_name().map(|n| n.to_string_lossy().replace('"', "")).unwrap_or_else(|| "video.mp4".into());
    body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\n").as_bytes(),
    );
    body.extend(std::fs::read(file).map_err(|e| format!("File nahi khuli: {e}"))?);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    Ok((format!("multipart/form-data; boundary={boundary}"), body))
}

#[tauri::command]
pub async fn telegram_test(token: String, chat: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        check(
            ureq::post(&format!("{API}/bot{token}/sendMessage"))
                .send_form(&[("chat_id", chat.as_str()), ("text", "TFS Pro se test message: exports yahan aayenge.")]),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn telegram_send(token: String, chat: String, path: String, caption: String, document: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        let size = std::fs::metadata(p).map_err(|e| format!("File nahi mili: {e}"))?.len();
        if size > MAX_UPLOAD {
            return Err(format!(
                "File {:.0} MB ki hai: Telegram bot 50 MB tak hi bhej sakta hai. Chhota export (1080p Simple) banao ya Drive link bhejo.",
                size as f64 / 1048576.0
            ));
        }
        // As a document Telegram keeps the file exactly as exported (no re-compression).
        let is_video = !document.unwrap_or(false) && matches!(p.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref(), Some("mp4" | "mov"));
        let (method, field) = if is_video { ("sendVideo", "video") } else { ("sendDocument", "document") };
        let mut fields = vec![("chat_id", chat.as_str()), ("caption", caption.as_str())];
        if is_video {
            fields.push(("supports_streaming", "true"));
        }
        let (ctype, body) = multipart(&fields, field, p)?;
        check(
            ureq::post(&format!("{API}/bot{token}/{method}"))
                .timeout(std::time::Duration::from_secs(600))
                .set("Content-Type", &ctype)
                .send_bytes(&body),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_a_multipart_body() {
        let dir = std::env::temp_dir().join("tfs-tg-test");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.mp4");
        std::fs::write(&f, b"VIDEO").unwrap();
        let (ct, body) = multipart(&[("chat_id", "@tfs"), ("caption", "Reel v2")], "video", &f).unwrap();
        let boundary = ct.split("boundary=").nth(1).unwrap();
        let text = String::from_utf8_lossy(&body);
        assert!(text.starts_with(&format!("--{boundary}\r\n")));
        assert!(text.contains("name=\"chat_id\"\r\n\r\n@tfs\r\n"));
        assert!(text.contains("name=\"video\"; filename=\"a.mp4\""));
        assert!(text.contains("\r\n\r\nVIDEO\r\n"));
        assert!(text.ends_with(&format!("--{boundary}--\r\n")));
    }
}
