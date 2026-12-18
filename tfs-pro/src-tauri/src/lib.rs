mod ffmpeg;
mod files;
mod media;
mod beats;
mod captions;
mod telegram;
mod web;
mod cutout;
mod localvoice;
mod team;
mod photo3d;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ffmpeg::ExportState::default())
        .setup(|_app| {
            {
                use tauri::Manager;
                if let Ok(res) = _app.path().resource_dir() {
                    ffmpeg::set_app_fonts(res.join("fonts"));
                }
            }
            // Debug builds only: TFS_SELFTEST_JOB=job.json TFS_SELFTEST_OUT=out.mp4 runs one export
            // through the real backend, prints progress and quits. Used to test exports without the UI.
            #[cfg(debug_assertions)]
            if let (Ok(job), Ok(out)) = (std::env::var("TFS_SELFTEST_JOB"), std::env::var("TFS_SELFTEST_OUT")) {
                use tauri::{Listener, Manager};
                let handle = _app.handle().clone();
                let quit = handle.clone();
                handle.listen("export-progress", move |e| {
                    println!("progress {}", e.payload());
                    if e.payload().contains("\"done\":true") {
                        quit.exit(if e.payload().contains("\"error\":null") { 0 } else { 1 });
                    }
                });
                let job = serde_json::from_str(&std::fs::read_to_string(job)?)?;
                if let Err(e) = ffmpeg::export_video(handle.clone(), handle.state(), job, out) {
                    eprintln!("export failed to start: {e}");
                    handle.exit(1);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            telegram::telegram_test,
            telegram::telegram_send,
            web::web_text,
            web::web_save,
            web::web_upload,
            web::audio_snippet,
            web::save_recording,
            ffmpeg::probe_media,
            ffmpeg::ffmpeg_info,
            ffmpeg::export_video,
            ffmpeg::cancel_export,
            ffmpeg::make_proxy,
            ffmpeg::list_media,
            ffmpeg::make_thumb,
            media::make_filmstrip,
            media::make_waveform,
            media::missing_files,
            beats::detect_beats,
            ffmpeg::scene_cuts,
            ffmpeg::font_families,
            cutout::cutout_start,
            cutout::cutout_frame,
            photo3d::depth_model,
            photo3d::depth_model_bytes,
            photo3d::photo3d_start,
            photo3d::photo3d_frame,
            photo3d::photo3d_finish,
            photo3d::photo3d_cancel,
            localvoice::local_voices,
            localvoice::local_tts,
            team::team_list,
            team::team_lock,
            captions::captions_models,
            captions::captions_download,
            captions::captions_cancel,
            captions::transcribe,
            files::write_text,
            files::read_text,
            files::autosave,
            files::latest_autosave,
            files::project_write,
            files::project_read,
            files::project_remove,
            files::library_read,
            files::library_write,
            files::legacy_autosaves,
            files::editlog_write,
            files::editlog_read,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TFS Pro");
}
