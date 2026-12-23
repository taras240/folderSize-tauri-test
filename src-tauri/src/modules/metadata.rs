use audiotags::Tag;
use audiotags::{AudioTag, FlacTag, Id3v2Tag, MimeType, Mp4Tag, Picture, TagType};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::Value;
use std::fs;
use std::path::Path;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

fn read_audio_info(path: &str) -> (Option<f64>, Option<u32>) {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(_) => return (None, None),
    };

    let mut hint = Hint::new();
    if let Some(extension) = Path::new(path).extension().and_then(|ext| ext.to_str()) {
        hint.with_extension(&extension.to_ascii_lowercase());
    }

    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let probed = match symphonia::default::get_probe().format(
        &hint,
        mss,
        &FormatOptions::default(),
        &MetadataOptions::default(),
    ) {
        Ok(probed) => probed,
        Err(_) => return (None, None),
    };

    let tracks = probed.format.tracks();
    let track = match tracks
        .iter()
        .find(|track| {
            track.codec_params.sample_rate.is_some()
                && track.codec_params.time_base.is_some()
                && track.codec_params.n_frames.is_some()
        })
        .or_else(|| {
            tracks.iter().find(|track| {
                track.codec_params.time_base.is_some() && track.codec_params.n_frames.is_some()
            })
        })
        .or_else(|| tracks.iter().find(|track| track.codec_params.sample_rate.is_some()))
    {
        Some(track) => track,
        None => return (None, None),
    };
    let params = &track.codec_params;

    let duration = params
        .time_base
        .zip(params.n_frames)
        .map(|(base, frames)| {
            let time = base.calc_time(frames);
            time.seconds as f64 + time.frac
        })
        .or_else(|| {
            params
                .sample_rate
                .zip(params.n_frames)
                .map(|(sample_rate, frames)| frames as f64 / sample_rate as f64)
        });

    let bitrate = duration.and_then(|duration| {
        if duration <= 0.0 {
            return None;
        }
        let file_size = fs::metadata(path).ok()?.len();
        Some(((file_size as f64 * 8.0) / (duration * 1000.0)).round() as u32)
    });

    (duration, bitrate)
}

const MAX_COVER_DIMENSION: usize = 1500;

fn should_return_cover(width: usize, height: usize) -> bool {
    width <= MAX_COVER_DIMENSION && height <= MAX_COVER_DIMENSION
}

fn cover_data_url(data: &[u8], mime_type: MimeType) -> Option<String> {
    let dimensions = match imagesize::blob_size(data) {
        Ok(dimensions) => dimensions,
        Err(error) => {
            eprintln!("Failed to read audio cover dimensions: {error}");
            return None;
        }
    };
    if !should_return_cover(dimensions.width, dimensions.height) {
        return None;
    }

    let mime_type: &str = mime_type.into();
    Some(format!("data:{mime_type};base64,{}", STANDARD.encode(data)))
}

#[tauri::command]
pub fn get_metadata(path: String) -> Result<serde_json::Value, String> {
    let (duration, bitrate) = read_audio_info(&path);

    let (title, artist, album, genre, year, track, comment, cover) =
        match Tag::new().read_from_path(&path) {
            Ok(tag) => {
                let cover = tag
                    .album_cover()
                    .and_then(|picture| cover_data_url(picture.data, picture.mime_type));
                (
                    tag.title().map(str::to_owned),
                    tag.artist().map(str::to_owned),
                    tag.album_title().map(str::to_owned),
                    tag.genre().map(str::to_owned),
                    tag.year(),
                    tag.track_number(),
                    tag.comment().map(str::to_owned),
                    cover,
                )
            }
            Err(error) => {
                eprintln!("Failed to read audio tags: {error}");
                (None, None, None, None, None, None, None, None)
            }
        };

    Ok(serde_json::json!({
        "title": title,
        "artist": artist,
        "album": album,
        "genre": genre,
        "year": year,
        "track": track,
        "comment": comment,
        "cover": cover,
        "duration": duration,
        "bitrate": bitrate,
    }))
}

#[cfg(test)]
mod tests {
    use super::should_return_cover;

    #[test]
    fn covers_up_to_1500_pixels_per_dimension_are_allowed() {
        assert!(should_return_cover(1500, 1500));
        assert!(should_return_cover(1200, 1500));
    }

    #[test]
    fn covers_over_1500_pixels_in_either_dimension_are_omitted() {
        assert!(!should_return_cover(1501, 1500));
        assert!(!should_return_cover(1500, 1501));
    }
}

fn guess_tag_type(path: &str) -> TagType {
    match Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
    {
        Some("mp3") => TagType::Id3v2,
        Some("m4a") | Some("mp4") | Some("m4b") => TagType::Mp4,
        Some("flac") => TagType::Flac,
        _ => TagType::Id3v2,
    }
}

/// Створює порожній тег потрібного типу "з нуля" (коли файл без тегів)
fn new_empty_tag(tag_type: TagType) -> Box<dyn AudioTag + Send + Sync> {
    match tag_type {
        TagType::Id3v2 => Box::new(Id3v2Tag::default()),
        TagType::Mp4 => Box::new(Mp4Tag::default()),
        TagType::Flac => Box::new(FlacTag::default()),
    }
}

#[tauri::command]
pub fn set_metadata(path: String, metadata: Value) -> Result<(), String> {
    let tag_type = guess_tag_type(&path);

    // Пробуємо прочитати існуючий тег потрібного типу.
    // Якщо тегів немає (Err) — створюємо новий пустий тег того ж типу.
    // Для mp3 audiotags все одно завжди пише ID3v2.4 при записі,
    // тож "апгрейд версії" відбувається автоматично.
    let mut tag = match Tag::new().with_tag_type(tag_type).read_from_path(&path) {
        Ok(existing) => existing,
        Err(_) => new_empty_tag(tag_type),
    };

    let get = |key: &str| -> Option<String> {
        metadata
            .get(key)?
            .as_str()
            .map(|s| s.trim().replace('\0', ""))
        // .filter(|s: &String| !s.is_empty())
    };

    if let Some(v) = get("title") {
        tag.set_title(&v);
    }

    if let Some(v) = get("artist") {
        tag.set_artist(&v);
    }

    if let Some(v) = get("album") {
        tag.set_album_title(&v);
    }

    if let Some(v) = get("genre") {
        tag.set_genre(&v);
    }
    if let Some(v) = get("comment") {
        tag.remove_comment();
        tag.set_comment(v);
    }
    if let Some(v) = get("track") {
        if let Ok(track) = v.parse::<u16>() {
            tag.set_track_number(track);
        }
    }
    if let Some(v) = get("year") {
        if let Ok(year) = v.parse::<i32>() {
            tag.set_year(year);
        }
    }

    if let Some(url) = metadata
        .get("coverUrl")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|url| !url.is_empty())
    {
        if let Ok(response) = reqwest::blocking::get(url) {
            if let Ok(bytes) = response.bytes() {
                let mime_type = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
                    Some(MimeType::Png)
                } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
                    Some(MimeType::Jpeg)
                } else if bytes.starts_with(b"GIF") {
                    Some(MimeType::Gif)
                } else if bytes.starts_with(b"II*\0") || bytes.starts_with(b"MM\0*") {
                    Some(MimeType::Tiff)
                } else if bytes.starts_with(b"BM") {
                    Some(MimeType::Bmp)
                } else {
                    None
                };
                if let Some(mime_type) = mime_type {
                    tag.set_album_cover(Picture::new(bytes.as_ref(), mime_type));
                }
            }
        }
    }

    tag.write_to_path(&path).map_err(|e| e.to_string())?;

    Ok(())
}
