//! Auto Beats: finds the beat of a music file, all on the computer.
//! Onset strength (spectral flux) → tempo (autocorrelation, weighted towards 120 BPM)
//! → beat positions (dynamic programming, after D. Ellis, "Beat Tracking by Dynamic Programming", 2007).

use crate::ffmpeg::{cache_dir, cache_key, command, locate};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::process::Stdio;
use tauri::AppHandle;

const RATE: usize = 11025;
const WIN: usize = 1024;
const HOP: usize = 256;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Beats {
    pub bpm: f64,
    /// Beat times in seconds from the start of the file.
    pub times: Vec<f64>,
    /// Per beat, 0..1: how hard the low end (kick) hits.
    #[serde(default)]
    pub strength: Vec<f64>,
    /// Per beat, 0..1: how loud that part of the song is (drops and choruses are high).
    #[serde(default)]
    pub energy: Vec<f64>,
}

/// Kick strength and section loudness at each beat.
pub fn beat_features(samples: &[f32], times: &[f64]) -> (Vec<f64>, Vec<f64>) {
    let n = samples.len();
    if n == 0 || times.is_empty() {
        return (vec![], vec![]);
    }
    // One-pole low-pass at ~150 Hz keeps the kick drum and bass.
    let a = 1.0 - (-2.0 * std::f64::consts::PI * 150.0 / RATE as f64).exp();
    let mut lp = 0.0f64;
    let mut low = vec![0.0f64; n + 1];
    let mut all = vec![0.0f64; n + 1];
    for (i, &x) in samples.iter().enumerate() {
        lp += a * (x as f64 - lp);
        low[i + 1] = low[i] + lp * lp;
        all[i + 1] = all[i] + (x as f64) * (x as f64);
    }
    let rms = |sum: &[f64], t0: f64, t1: f64| {
        let a = ((t0 * RATE as f64).max(0.0) as usize).min(n);
        let b = ((t1 * RATE as f64).max(0.0) as usize).min(n);
        if b <= a { 0.0 } else { ((sum[b] - sum[a]) / (b - a) as f64).sqrt() }
    };
    let kick: Vec<f64> = times.iter().map(|&t| rms(&low, t - 0.03, t + 0.07)).collect();
    let loud: Vec<f64> = times.iter().map(|&t| rms(&all, t - 1.0, t + 1.0)).collect();
    let mut sorted = kick.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let p90 = sorted[((sorted.len() as f64 * 0.9) as usize).min(sorted.len() - 1)].max(1e-9);
    let top = loud.iter().cloned().fold(1e-9, f64::max);
    let round = |v: f64| (v.clamp(0.0, 1.0) * 1000.0).round() / 1000.0;
    (kick.iter().map(|k| round(k / p90)).collect(), loud.iter().map(|l| round(l / top)).collect())
}

/// In-place radix-2 FFT (length must be a power of two).
fn fft(re: &mut [f64], im: &mut [f64]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = -2.0 * std::f64::consts::PI / len as f64;
        for start in (0..n).step_by(len) {
            for k in 0..len / 2 {
                let (s, c) = (ang * k as f64).sin_cos();
                let (a, b) = (start + k, start + k + len / 2);
                let tr = re[b] * c - im[b] * s;
                let ti = re[b] * s + im[b] * c;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        len <<= 1;
    }
}

/// Onset strength per hop: how much the log spectrum rose since the last frame.
fn onset_envelope(samples: &[f32]) -> Vec<f64> {
    if samples.len() < WIN {
        return vec![];
    }
    let window: Vec<f64> = (0..WIN).map(|i| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / WIN as f64).cos()).collect();
    let bins = WIN / 2;
    let mut prev = vec![0.0; bins];
    let mut env = Vec::with_capacity(samples.len() / HOP);
    let (mut re, mut im) = (vec![0.0; WIN], vec![0.0; WIN]);
    for start in (0..=samples.len() - WIN).step_by(HOP) {
        for i in 0..WIN {
            re[i] = samples[start + i] as f64 * window[i];
            im[i] = 0.0;
        }
        fft(&mut re, &mut im);
        let mut flux = 0.0;
        for k in 1..bins {
            let mag = (1.0 + 1000.0 * (re[k] * re[k] + im[k] * im[k]).sqrt()).ln();
            flux += (mag - prev[k]).max(0.0);
            prev[k] = mag;
        }
        env.push(flux);
    }
    if let Some(first) = env.first_mut() {
        *first = 0.0;
    }
    // Remove the slow trend (local mean over ~1 s) and normalise.
    let w = RATE / HOP;
    let mut out = vec![0.0; env.len()];
    for i in 0..env.len() {
        let (a, b) = (i.saturating_sub(w / 2), (i + w / 2 + 1).min(env.len()));
        let mean = env[a..b].iter().sum::<f64>() / (b - a) as f64;
        out[i] = (env[i] - mean).max(0.0);
    }
    let sd = (out.iter().map(|x| x * x).sum::<f64>() / out.len().max(1) as f64).sqrt();
    if sd > 0.0 {
        out.iter_mut().for_each(|x| *x /= sd);
    }
    out
}

/// Beat period in envelope frames, between 60 and 200 BPM, preferring tempos near 120.
fn tempo_period(env: &[f64]) -> Option<f64> {
    let fps = RATE as f64 / HOP as f64;
    let (lo, hi) = ((fps * 60.0 / 200.0).floor() as usize, (fps * 60.0 / 60.0).ceil() as usize);
    if env.len() < hi * 2 {
        return None;
    }
    let mut best = (0.0, 0usize);
    for lag in lo..=hi {
        let ac: f64 = env.iter().zip(&env[lag..]).map(|(a, b)| a * b).sum::<f64>() / (env.len() - lag) as f64;
        let bpm = 60.0 * fps / lag as f64;
        let weight = (-0.5 * ((bpm / 120.0).log2() / 0.9).powi(2)).exp();
        if ac * weight > best.0 {
            best = (ac * weight, lag);
        }
    }
    if best.1 == 0 {
        return None;
    }
    // Parabolic interpolation for a period between whole frames.
    let lag = best.1;
    let acf = |l: usize| env.iter().zip(&env[l..]).map(|(a, b)| a * b).sum::<f64>() / (env.len() - l) as f64;
    if lag > lo && lag < hi {
        let (a, b, c) = (acf(lag - 1), acf(lag), acf(lag + 1));
        let d = a - 2.0 * b + c;
        if d.abs() > 1e-12 {
            return Some(lag as f64 + 0.5 * (a - c) / d);
        }
    }
    Some(lag as f64)
}

/// Beats as envelope frames: each beat sits on strong onsets, about one period apart.
fn track(env: &[f64], period: f64) -> Vec<usize> {
    let n = env.len();
    let tightness = 100.0;
    let mut score = vec![0.0; n];
    let mut from = vec![usize::MAX; n];
    for t in 0..n {
        let (a, b) = ((t as f64 - 2.0 * period).round(), (t as f64 - period / 2.0).round());
        let mut best = (f64::NEG_INFINITY, usize::MAX);
        if b >= 0.0 {
            for prev in (a.max(0.0) as usize)..=(b as usize) {
                let gap = (t - prev) as f64;
                let s = score[prev] - tightness * (gap / period).ln().powi(2);
                if s > best.0 {
                    best = (s, prev);
                }
            }
        }
        if best.1 != usize::MAX && best.0 > 0.0 {
            score[t] = env[t] + best.0;
            from[t] = best.1;
        } else {
            score[t] = env[t];
        }
    }
    // Finish on the best-scoring frame within the last period.
    let tail = n.saturating_sub(period.ceil() as usize);
    let mut t = (tail..n).max_by(|&a, &b| score[a].total_cmp(&score[b])).unwrap_or(0);
    let mut beats = vec![t];
    while from[t] != usize::MAX {
        t = from[t];
        beats.push(t);
    }
    beats.reverse();
    beats
}

pub fn beats_from_samples(samples: &[f32]) -> Beats {
    let env = onset_envelope(samples);
    let Some(period) = tempo_period(&env) else {
        return Beats { bpm: 0.0, times: vec![], strength: vec![], energy: vec![] };
    };
    let fps = RATE as f64 / HOP as f64;
    // An onset frame covers WIN samples; the hit it reacts to sits later in the window.
    // Measured on click tracks at 95-140 BPM: about 66 ms after the frame start.
    let shift = 0.066;
    let times: Vec<f64> = track(&env, period).into_iter().map(|f| ((f as f64 / fps + shift) * 1000.0).round() / 1000.0).collect();
    let (strength, energy) = beat_features(samples, &times);
    Beats { bpm: (60.0 * fps / period * 10.0).round() / 10.0, times, strength, energy }
}

#[tauri::command(async)]
pub fn detect_beats(app: AppHandle, path: String) -> Result<Beats, String> {
    let file = cache_dir(&app, "beats")?.join(format!("{}.v2.json", cache_key(&path)?));
    if let Ok(s) = std::fs::read_to_string(&file) {
        if let Ok(b) = serde_json::from_str::<Beats>(&s) {
            return Ok(b);
        }
    }
    let ff = locate(&app, "ffmpeg").ok_or("FFmpeg nahi mila")?;
    let mut child = command(&ff)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(&path)
        .args(["-map", "0:a:0", "-vn", "-ac", "1", "-ar", &RATE.to_string(), "-f", "f32le", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    child.stdout.take().ok_or("no output")?.read_to_end(&mut raw).map_err(|e| e.to_string())?;
    if !child.wait().map_err(|e| e.to_string())?.success() || raw.is_empty() {
        return Err("Is file mein audio nahi mila".into());
    }
    let samples: Vec<f32> = raw.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let beats = beats_from_samples(&samples);
    if beats.times.is_empty() {
        return Err("Beat samajh nahi aayi (bahut chhota ya bina rhythm ka audio)".into());
    }
    let _ = std::fs::write(&file, serde_json::to_string(&beats).unwrap_or_default());
    Ok(beats)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Kick-like thumps every `every` seconds, on top of quiet noise.
    fn clicks(bpm: f64, secs: f64, offset: f64) -> Vec<f32> {
        let n = (secs * RATE as f64) as usize;
        let every = 60.0 / bpm;
        let mut seed = 12345u32;
        (0..n)
            .map(|i| {
                let t = i as f64 / RATE as f64;
                seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
                let noise = ((seed >> 16) as f64 / 32768.0 - 1.0) * 0.01;
                let since = (t - offset).rem_euclid(every);
                let hit = if t >= offset && since < 0.08 { (-since * 60.0).exp() * (2.0 * std::f64::consts::PI * 90.0 * since).sin() * 0.8 } else { 0.0 };
                (noise + hit) as f32
            })
            .collect()
    }

    #[test]
    fn fft_finds_a_tone() {
        let n = 64;
        let mut re: Vec<f64> = (0..n).map(|i| (2.0 * std::f64::consts::PI * 5.0 * i as f64 / n as f64).cos()).collect();
        let mut im = vec![0.0; n];
        fft(&mut re, &mut im);
        let mags: Vec<f64> = re.iter().zip(&im).map(|(a, b)| (a * a + b * b).sqrt()).collect();
        let peak = (0..n / 2).max_by(|&a, &b| mags[a].total_cmp(&mags[b])).unwrap();
        assert_eq!(peak, 5);
    }

    #[test]
    fn finds_tempo_and_beats() {
        for (bpm, offset) in [(120.0, 0.25), (95.0, 0.4), (140.0, 0.1)] {
            let b = beats_from_samples(&clicks(bpm, 20.0, offset));
            assert!((b.bpm - bpm).abs() < 3.0, "bpm {} vs {}", b.bpm, bpm);
            let every = 60.0 / bpm;
            // Beats land on the clicks (within 35 ms), and there are about as many as clicks.
            let inner: Vec<f64> = b.times.iter().copied().filter(|t| *t > 1.0 && *t < 19.0).collect();
            for t in &inner {
                let off = (t - offset).rem_euclid(every);
                let err = off.min(every - off);
                assert!(err < 0.025, "beat at {t} is {err:.3}s off ({bpm} bpm)");
            }
            let expected = (18.0 / every) as usize;
            assert!(inner.len() + 2 >= expected && inner.len() <= expected + 2, "{} beats, expected ~{}", inner.len(), expected);
        }
    }

    #[test]
    fn silence_has_no_beats() {
        assert!(beats_from_samples(&vec![0.0; RATE * 5]).times.len() < 3);
    }

    #[test]
    fn kick_strength_and_loud_sections() {
        // First half quiet hits, second half loud hits: energy and strength follow.
        let mut s = clicks(120.0, 16.0, 0.25);
        let half = s.len() / 2;
        for x in s[..half].iter_mut() {
            *x *= 0.3;
        }
        let b = beats_from_samples(&s);
        assert_eq!(b.strength.len(), b.times.len());
        assert_eq!(b.energy.len(), b.times.len());
        let (early, late): (Vec<usize>, Vec<usize>) = (0..b.times.len()).partition(|&i| b.times[i] < 7.0);
        let avg = |v: &Vec<f64>, ix: &Vec<usize>| ix.iter().map(|&i| v[i]).sum::<f64>() / ix.len() as f64;
        let late: Vec<usize> = late.into_iter().filter(|&i| b.times[i] > 9.0).collect();
        assert!(avg(&b.energy, &late) > avg(&b.energy, &early) * 2.0);
        assert!(avg(&b.strength, &late) > avg(&b.strength, &early) * 2.0);
    }
}
