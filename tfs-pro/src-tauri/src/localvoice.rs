//! Free local voice-over: the speech voices built into Windows (System.Speech through PowerShell).
//! Text, voice name and file paths go in through environment variables, never into the script.

use std::process::Command;
use tauri::AppHandle;

use crate::web::{safe_name, save_dir};

const LIST: &str = "Add-Type -AssemblyName System.Speech; \
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
foreach ($v in $s.GetInstalledVoices()) { if ($v.Enabled) { $i = $v.VoiceInfo; Write-Output ($i.Name + '|' + $i.Culture.Name + '|' + $i.Gender) } }";

const SPEAK: &str = "Add-Type -AssemblyName System.Speech; \
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
if ($env:TFS_VOICE) { $s.SelectVoice($env:TFS_VOICE) }; \
$s.Rate = [int]$env:TFS_RATE; \
$s.SetOutputToWaveFile($env:TFS_OUT); \
$s.Speak([IO.File]::ReadAllText($env:TFS_TEXT, [Text.Encoding]::UTF8)); \
$s.Dispose()";

fn powershell(script: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// "Name|culture|gender" lines → (name, culture, gender).
fn parse_voices(out: &str) -> Vec<(String, String, String)> {
    out.lines()
        .filter_map(|l| {
            let mut p = l.trim().splitn(3, '|');
            let name = p.next()?.trim();
            if name.is_empty() {
                return None;
            }
            Some((name.to_string(), p.next().unwrap_or("").trim().to_string(), p.next().unwrap_or("").trim().to_string()))
        })
        .collect()
}

/// SAPI speaking rate (-10..10) from a speed in percent (50..200).
fn rate_for(speed: f64) -> i32 {
    let r = if speed >= 100.0 { (speed - 100.0) / 10.0 } else { (speed - 100.0) / 5.0 };
    r.round().clamp(-10.0, 10.0) as i32
}

fn not_windows() -> String {
    "Local voice abhi sirf Windows pe chalta hai (Windows ki apni awaaz).".into()
}

#[tauri::command(async)]
pub fn local_voices() -> Result<Vec<(String, String, String)>, String> {
    if !cfg!(windows) {
        return Err(not_windows());
    }
    let out = powershell(LIST).output().map_err(|e| format!("PowerShell nahi chala: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(parse_voices(&String::from_utf8_lossy(&out.stdout)))
}

/// Speak the text into a WAV in Downloads/TFS Pro/Voice and return its path.
#[tauri::command(async)]
pub fn local_tts(app: AppHandle, text: String, voice: String, speed: f64, name: String) -> Result<String, String> {
    if !cfg!(windows) {
        return Err(not_windows());
    }
    if text.trim().is_empty() {
        return Err("Bolne ke liye text daalo".into());
    }
    let dir = save_dir(&app, "Voice")?;
    let mut out = dir.join(format!("{}.wav", safe_name(&name)));
    let mut k = 2;
    while out.exists() {
        out = dir.join(format!("{} ({k}).wav", safe_name(&name)));
        k += 1;
    }
    let text_file = std::env::temp_dir().join(format!("tfs-tts-{}.txt", std::process::id()));
    std::fs::write(&text_file, text.as_bytes()).map_err(|e| e.to_string())?;
    let res = powershell(SPEAK)
        .env("TFS_VOICE", &voice)
        .env("TFS_RATE", rate_for(speed).to_string())
        .env("TFS_OUT", &out)
        .env("TFS_TEXT", &text_file)
        .output();
    let _ = std::fs::remove_file(&text_file);
    let res = res.map_err(|e| format!("PowerShell nahi chala: {e}"))?;
    if !res.status.success() || !out.is_file() {
        return Err(format!("Windows voice nahi bana: {}", String::from_utf8_lossy(&res.stderr).trim()));
    }
    Ok(out.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_voice_lines() {
        let v = parse_voices("Microsoft Heera Desktop|en-IN|Female\r\n\r\nMicrosoft Hemant|hi-IN|Male\n|x|y\n");
        assert_eq!(v.len(), 2);
        assert_eq!(v[1], ("Microsoft Hemant".into(), "hi-IN".into(), "Male".into()));
    }

    #[test]
    fn maps_speed_to_rate() {
        assert_eq!(rate_for(100.0), 0);
        assert_eq!(rate_for(150.0), 5);
        assert_eq!(rate_for(50.0), -10);
        assert_eq!(rate_for(300.0), 10);
    }
}
