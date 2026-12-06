//! Team folder: a folder the whole team shares (Google Drive for desktop, OneDrive, a NAS). Projects
//! live in <team>/projects with a small .lock file saying who has one open; preview proxies go in
//! <team>/proxies under a name made from the footage itself, so a teammate with the same file (at any
//! path) reuses the proxy instead of making it again. There is no server and no login.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// A name for the footage from its size and its first and last megabyte (same file = same name on
/// every computer, whatever the folder or date).
pub fn content_key(path: &Path) -> Result<String, String> {
    let mut f = File::open(path).map_err(|e| format!("File nahi mili: {e}"))?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    let mut h: u64 = 0xcbf29ce484222325;
    let mut eat = |bytes: &[u8]| {
        for b in bytes {
            h ^= *b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
    };
    eat(&len.to_le_bytes());
    let mut buf = vec![0u8; 1 << 20];
    let n = f.read(&mut buf).map_err(|e| e.to_string())?;
    eat(&buf[..n]);
    if len > (2 << 20) {
        f.seek(SeekFrom::End(-(1 << 20))).map_err(|e| e.to_string())?;
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        eat(&buf[..n]);
    }
    Ok(format!("{h:016x}-{len:x}"))
}

/// Where the team's proxy for this footage lives (it may not exist yet).
pub fn team_proxy(team: &str, source: &Path, hdr: bool) -> Result<PathBuf, String> {
    let key = content_key(source)?;
    Ok(Path::new(team).join("proxies").join(if hdr { format!("{key}-sdr.mp4") } else { format!("{key}.mp4") }))
}

/// Copy a proxy into the team folder (through a temp name, so nobody sees half a file).
pub fn share_proxy(local: &Path, shared: &Path) {
    if shared.is_file() {
        return;
    }
    if let Some(dir) = shared.parent() {
        if std::fs::create_dir_all(dir).is_err() {
            return;
        }
    }
    let tmp = shared.with_extension(format!("{}.part", std::process::id()));
    if std::fs::copy(local, &tmp).is_ok() && std::fs::rename(&tmp, shared).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

#[derive(serde::Serialize)]
pub struct TeamEntry {
    path: String,
    /// Milliseconds since 1970.
    modified: u64,
    /// The .lock file's contents, if someone has it open.
    lock: Option<String>,
    /// From inside the project: its name, id and review status (draft when it has none).
    name: String,
    id: String,
    status: String,
}

/// Projects in <team>/projects (made if missing).
#[tauri::command]
pub fn team_list(team: String) -> Result<Vec<TeamEntry>, String> {
    let dir = Path::new(&team).join("projects");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Team folder nahi khula: {e}"))?;
    let mut out = Vec::new();
    for e in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("tfsproj") {
            continue;
        }
        let modified = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
        let lock = std::fs::read_to_string(lock_of(&p)).ok();
        let json: serde_json::Value = std::fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let text = |v: &serde_json::Value| v.as_str().map(str::to_owned);
        let name = text(&json["name"]).unwrap_or_else(|| p.file_stem().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default());
        let id = text(&json["id"]).unwrap_or_default();
        let status = text(&json["review"]["status"]).unwrap_or_else(|| "draft".into());
        out.push(TeamEntry { path: p.to_string_lossy().into_owned(), modified, lock, name, id, status });
    }
    out.sort_by_key(|e| std::cmp::Reverse(e.modified));
    Ok(out)
}

fn lock_of(project: &Path) -> PathBuf {
    let mut s = project.as_os_str().to_owned();
    s.push(".lock");
    PathBuf::from(s)
}

/// Say "I have this project open" (JSON from the app), or stop saying it (contents empty).
#[tauri::command]
pub fn team_lock(project: String, contents: String) -> Result<(), String> {
    let p = Path::new(&project);
    if p.extension().and_then(|x| x.to_str()) != Some("tfsproj") {
        return Err("Sirf .tfsproj ka lock".into());
    }
    let lock = lock_of(p);
    if contents.is_empty() {
        let _ = std::fs::remove_file(lock);
        return Ok(());
    }
    std::fs::write(lock, contents).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_content_same_key_anywhere() {
        let dir = std::env::temp_dir().join(format!("tfs-team-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("a")).unwrap();
        std::fs::create_dir_all(dir.join("b")).unwrap();
        let data: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(dir.join("a/clip.mp4"), &data).unwrap();
        std::fs::write(dir.join("b/other name.mp4"), &data).unwrap();
        let mut changed = data.clone();
        *changed.last_mut().unwrap() ^= 1;
        std::fs::write(dir.join("b/changed.mp4"), &changed).unwrap();
        let k = |p: &str| content_key(&dir.join(p)).unwrap();
        assert_eq!(k("a/clip.mp4"), k("b/other name.mp4"));
        assert_ne!(k("a/clip.mp4"), k("b/changed.mp4"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn lists_projects_with_locks() {
        let team = std::env::temp_dir().join(format!("tfs-team-l-{}", std::process::id()));
        std::fs::create_dir_all(team.join("projects")).unwrap();
        let p = team.join("projects/Reel 1.tfsproj");
        std::fs::write(&p, r#"{"id":"p1","name":"Reel","review":{"status":"review","notes":[]}}"#).unwrap();
        std::fs::write(team.join("projects/notes.txt"), "x").unwrap();
        team_lock(p.to_string_lossy().into(), r#"{"by":"Muskan"}"#.into()).unwrap();
        let list = team_list(team.to_string_lossy().into()).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].lock.as_deref().unwrap().contains("Muskan"));
        assert_eq!((list[0].name.as_str(), list[0].id.as_str(), list[0].status.as_str()), ("Reel", "p1", "review"));
        team_lock(p.to_string_lossy().into(), String::new()).unwrap();
        assert!(team_list(team.to_string_lossy().into()).unwrap()[0].lock.is_none());
        assert!(team_lock(team.join("projects/notes.txt").to_string_lossy().into(), "x".into()).is_err());
        let _ = std::fs::remove_dir_all(team);
    }
}
