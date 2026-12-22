#[tauri::command]
pub async fn fetch_site(url: String) -> Result<String, String> {
    let client = reqwest::Client::new();

    let res = client
        .get(url)
        .header("User-Agent", "Mozilla/5.0")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let text = res.text().await.map_err(|e| e.to_string())?;
    Ok(text)
}
#[tauri::command]
pub async fn download_file(url: String, path: String) -> Result<(), String> {
    let bytes = reqwest::get(&url)
        .await
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;

    std::fs::write(path, bytes).map_err(|e| e.to_string())?;

    Ok(())
}

#[derive(Clone, serde::Serialize)]
pub struct OnlineMetadataCandidate {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub year: Option<String>,
    pub track: Option<u16>,
    pub cover_url: Option<String>,
    pub source: String,
}

fn text_value(value: Option<&serde_json::Value>) -> Option<String> {
    value
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

async fn musicbrainz_candidates(query: &str) -> Result<Vec<OnlineMetadataCandidate>, String> {
    let client = reqwest::Client::new();
    let response = client
        .get("https://musicbrainz.org/ws/2/recording/")
        .header(
            "User-Agent",
            "folderSize-tauri-test/1.0 (https://github.com/taras240/folderSize-tauri-test)",
        )
        .query(&[("query", query), ("fmt", "json"), ("limit", "15")])
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("MusicBrainz повернув HTTP {}", response.status()));
    }

    let json: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;

    let mut candidates = Vec::new();
    if let Some(recordings) = json.get("recordings").and_then(|value| value.as_array()) {
        for recording in recordings.iter().take(15) {
            let title = text_value(recording.get("title"));
            let artist = recording
                .get("artist-credit")
                .and_then(|value| value.as_array())
                .and_then(|credits| credits.first())
                .and_then(|credit| {
                    credit
                        .get("name")
                        .or_else(|| credit.get("artist").and_then(|artist| artist.get("name")))
                })
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned);

            let release = recording
                .get("releases")
                .and_then(|value| value.as_array())
                .and_then(|releases| releases.first());
            let album = release.and_then(|release| text_value(release.get("title")));
            let release_id = release.and_then(|release| text_value(release.get("id")));
            let year = release
                .and_then(|release| release.get("date"))
                .and_then(|value| value.as_str())
                .and_then(|date| date.get(..4))
                .map(str::to_owned);
            let track = release
                .and_then(|release| release.get("media"))
                .and_then(|value| value.as_array())
                .and_then(|media| media.first())
                .and_then(|medium| medium.get("track"))
                .and_then(|value| value.as_array())
                .and_then(|tracks| tracks.first())
                .and_then(|track| track.get("position"))
                .and_then(|value| value.as_u64())
                .and_then(|value| u16::try_from(value).ok());
            let genre = recording
                .get("tags")
                .and_then(|value| value.as_array())
                .and_then(|tags| tags.first())
                .and_then(|tag| text_value(tag.get("name")));

            candidates.push(OnlineMetadataCandidate {
                title,
                artist,
                album,
                genre,
                year,
                track,
                cover_url: release_id
                    .map(|id| format!("https://coverartarchive.org/release/{id}/front-250")),
                source: "MusicBrainz".to_owned(),
            });
        }
    }

    Ok(candidates)
}

fn normalize_filename(value: &str) -> Option<String> {
    let mut name = value.trim();
    if name.is_empty() {
        return None;
    }

    if let Some((stem, extension)) = name.rsplit_once('.') {
        if matches!(
            extension.to_ascii_lowercase().as_str(),
            "mp3" | "flac" | "m4a" | "mp4" | "wav" | "ogg" | "opus" | "aac" | "wma"
        ) {
            name = stem;
        }
    }

    let name = name
        .trim()
        .replace('_', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let name = name
        .trim_start_matches(|character: char| character.is_ascii_digit() || character == '.')
        .trim()
        .trim_end_matches(|character: char| matches!(character, '.' | '_' | '-'))
        .trim();

    (!name.is_empty()).then(|| name.to_owned())
}

fn title_from_filename(value: &str) -> Option<String> {
    let normalized = normalize_filename(value)?;

    if let Some((_, title)) = normalized.split_once(" - ") {
        let title = title.trim();
        if !title.is_empty() {
            return normalize_filename(title);
        }
    }

    None
}

fn escape_lucene(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

#[tauri::command]
pub async fn lookup_online_metadata(
    path: String,
    artist: Option<String>,
    title: Option<String>,
    filename: Option<String>,
) -> Result<Vec<OnlineMetadataCandidate>, String> {
    let fallback_name = filename.unwrap_or_else(|| {
        std::path::Path::new(&path)
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .to_owned()
    });
    let artist = artist.unwrap_or_default().trim().to_owned();
    let title = title.unwrap_or_default().trim().to_owned();
    let track_name = (!title.is_empty())
        .then(|| title.clone())
        .or_else(|| title_from_filename(&fallback_name))
        .or_else(|| normalize_filename(&fallback_name));

    let mut queries = Vec::new();
    if let Some(track_name) = track_name.as_deref() {
        let escaped_track = escape_lucene(track_name);
        if !artist.is_empty() {
            let escaped_artist = escape_lucene(&artist);
            queries.push(format!(
                "artist:\"{}\" AND recording:\"{}\"",
                escaped_artist, escaped_track
            ));
        }
        queries.push(format!("recording:\"{}\"", escaped_track));
        queries.push(track_name.to_owned());
    }

    let mut candidates = Vec::new();
    for query in queries {
        if query.trim().is_empty() || candidates.len() >= 15 {
            continue;
        }
        if let Ok(mut found) = musicbrainz_candidates(&query).await {
            candidates.append(&mut found);
        }
    }
    let mut unique = Vec::<OnlineMetadataCandidate>::new();
    for candidate in candidates {
        let key = format!(
            "{}\0{}\0{}",
            candidate.artist.as_deref().unwrap_or("").to_lowercase(),
            candidate.title.as_deref().unwrap_or("").to_lowercase(),
            candidate.album.as_deref().unwrap_or("").to_lowercase()
        );
        if !key.trim_matches('\0').is_empty()
            && !unique.iter().any(|existing| {
                format!(
                    "{}\0{}\0{}",
                    existing.artist.as_deref().unwrap_or("").to_lowercase(),
                    existing.title.as_deref().unwrap_or("").to_lowercase(),
                    existing.album.as_deref().unwrap_or("").to_lowercase()
                ) == key
            })
        {
            unique.push(candidate);
        }
    }

    Ok(unique)
}
