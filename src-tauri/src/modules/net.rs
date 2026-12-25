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

struct ScoredCandidate {
    candidate: OnlineMetadataCandidate,
    score: f64,
}

fn format_artist_credit(recording: &serde_json::Value) -> Option<String> {
    let credits = recording.get("artist-credit")?.as_array()?;
    let mut result = String::new();
    for credit in credits {
        let name = credit
            .get("name")
            .or_else(|| credit.get("artist").and_then(|artist| artist.get("name")))
            .and_then(|value| value.as_str())
            .map(str::trim)
            .unwrap_or("");
        if name.is_empty() {
            continue;
        }
        result.push_str(name);
        if let Some(joinphrase) = credit.get("joinphrase").and_then(|value| value.as_str()) {
            result.push_str(joinphrase);
        }
    }
    let trimmed = result.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn release_year(release: &serde_json::Value) -> Option<u32> {
    release
        .get("date")
        .and_then(|value| value.as_str())
        .and_then(|date| date.get(..4))
        .and_then(|year| year.parse::<u32>().ok())
}

fn best_release(recording: &serde_json::Value) -> Option<&serde_json::Value> {
    let releases = recording.get("releases")?.as_array()?;
    releases.iter().min_by_key(|release| {
        let is_official = release
            .get("status")
            .and_then(|value| value.as_str())
            .map(|status| status.eq_ignore_ascii_case("official"))
            .unwrap_or(false);
        let has_title = text_value(release.get("title")).is_some();
        let year = release_year(release);
        (
            !is_official,
            !has_title,
            year.is_none(),
            year.unwrap_or(u32::MAX),
        )
    })
}

fn normalized_tokens(value: &str) -> Vec<String> {
    value
        .to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
        .collect()
}

fn token_similarity(query: &str, candidate: &str) -> f64 {
    let query_tokens = normalized_tokens(query);
    let candidate_tokens = normalized_tokens(candidate);
    if query_tokens.is_empty() || candidate_tokens.is_empty() {
        return 0.0;
    }

    let query_clean = query_tokens.join(" ");
    let candidate_clean = candidate_tokens.join(" ");
    if query_clean == candidate_clean {
        return 1.0;
    }

    let matched = query_tokens
        .iter()
        .filter(|token| candidate_tokens.contains(token))
        .count() as f64;
    let recall = matched / query_tokens.len() as f64;
    let precision = matched / candidate_tokens.len() as f64;
    if recall + precision == 0.0 {
        0.0
    } else {
        (2.0 * recall * precision) / (recall + precision)
    }
}

fn score_candidate(
    mb_score: f64,
    query_artist: &str,
    query_title: &str,
    query_duration_secs: Option<f64>,
    candidate: &OnlineMetadataCandidate,
    candidate_length_ms: Option<u64>,
) -> f64 {
    let mut score = mb_score * 0.4;

    if !query_title.is_empty() {
        let title_sim = token_similarity(query_title, candidate.title.as_deref().unwrap_or(""));
        score += title_sim * 45.0;
        if title_sim == 0.0 {
            score -= 25.0;
        }
    }

    if !query_artist.is_empty() {
        let artist_sim =
            token_similarity(query_artist, candidate.artist.as_deref().unwrap_or(""));
        score += artist_sim * 45.0;
        if artist_sim == 0.0 {
            score -= 35.0;
        }
    }

    if let (Some(target_secs), Some(length_ms)) = (query_duration_secs, candidate_length_ms) {
        let diff_secs = (target_secs - (length_ms as f64 / 1000.0)).abs();
        if diff_secs <= 3.0 {
            score += 20.0;
        } else if diff_secs <= 10.0 {
            score += 8.0;
        } else if diff_secs > 30.0 {
            score -= 15.0;
        }
    }

    if candidate.album.is_some() {
        score += 3.0;
    }
    if candidate.year.is_some() {
        score += 2.0;
    }

    score
}

async fn musicbrainz_candidates(
    client: &reqwest::Client,
    query: &str,
    query_artist: &str,
    query_title: &str,
    query_duration_secs: Option<f64>,
) -> Result<Vec<ScoredCandidate>, String> {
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
            let mb_score = recording
                .get("score")
                .and_then(|value| value.as_f64())
                .unwrap_or(0.0);
            let title = text_value(recording.get("title"));
            let artist = format_artist_credit(recording);
            let length_ms = recording.get("length").and_then(|value| value.as_u64());

            let release = best_release(recording);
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
                .and_then(|tags| {
                    tags.iter().max_by_key(|tag| {
                        tag.get("count")
                            .and_then(|value| value.as_i64())
                            .unwrap_or(0)
                    })
                })
                .and_then(|tag| text_value(tag.get("name")));

            let candidate = OnlineMetadataCandidate {
                title,
                artist,
                album,
                genre,
                year,
                track,
                cover_url: release_id
                    .map(|id| format!("https://coverartarchive.org/release/{id}/front-250")),
                source: "MusicBrainz".to_owned(),
            };
            let score = score_candidate(
                mb_score,
                query_artist,
                query_title,
                query_duration_secs,
                &candidate,
                length_ms,
            );

            candidates.push(ScoredCandidate { candidate, score });
        }
    }

    Ok(candidates)
}

fn strip_leading_track_number(value: &str) -> &str {
    let digits_len = value
        .bytes()
        .take_while(|byte| byte.is_ascii_digit())
        .count();
    if digits_len == 0 || digits_len > 3 {
        return value;
    }

    let rest = &value[digits_len..];
    if let Some(after) = rest
        .strip_prefix('.')
        .or_else(|| rest.strip_prefix(')'))
        .or_else(|| rest.strip_prefix(" -"))
        .or_else(|| rest.strip_prefix(" –"))
        .or_else(|| rest.strip_prefix(" —"))
    {
        let trimmed = after.trim_start();
        if !trimmed.is_empty() {
            return trimmed;
        }
    }

    value
}

fn is_noise_tag(content: &str) -> bool {
    let normalized = content.trim().to_ascii_lowercase();
    matches!(
        normalized.as_str(),
        "official video"
            | "official music video"
            | "official audio"
            | "official lyric video"
            | "official lyrics"
            | "lyric video"
            | "lyrics"
            | "audio"
            | "video"
            | "music video"
            | "hd"
            | "hq"
            | "4k"
            | "mp3"
            | "flac"
            | "m4a"
            | "320kbps"
            | "320 kbps"
    ) || normalized.starts_with("official ")
}

fn clean_track_text(value: &str) -> String {
    let mut result = String::with_capacity(value.len());
    let chars: Vec<char> = value.chars().collect();
    let mut index = 0;

    while index < chars.len() {
        let ch = chars[index];
        if ch == '(' || ch == '[' {
            let close = if ch == '(' { ')' } else { ']' };
            if let Some(rel_end) = chars[index + 1..].iter().position(|c| *c == close) {
                let end = index + 1 + rel_end;
                let inner: String = chars[index + 1..end].iter().collect();
                if is_noise_tag(&inner) {
                    index = end + 1;
                    continue;
                }
            }
        }
        result.push(ch);
        index += 1;
    }

    result.split_whitespace().collect::<Vec<_>>().join(" ")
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
    let name = strip_leading_track_number(&name);
    let name = clean_track_text(name);
    let name = name
        .trim()
        .trim_end_matches(|character: char| matches!(character, '.' | '_' | '-'))
        .trim();

    (!name.is_empty()).then(|| name.to_owned())
}

fn parse_artist_title_from_filename(value: &str) -> (Option<String>, Option<String>) {
    let Some(normalized) = normalize_filename(value) else {
        return (None, None);
    };

    for separator in [" - ", " – ", " — "] {
        if let Some((artist, title)) = normalized.split_once(separator) {
            let artist = artist.trim();
            let title = clean_track_text(title);
            let title = title.trim();
            if !artist.is_empty() && !title.is_empty() {
                return (Some(artist.to_owned()), Some(title.to_owned()));
            }
        }
    }

    (None, Some(normalized))
}

fn escape_lucene(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(
            ch,
            '+' | '-' | '&' | '|' | '!' | '(' | ')' | '{' | '}' | '[' | ']' | '^' | '"' | '~' | '*' | '?' | ':' | '\\' | '/'
        ) {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

fn lucene_token_group(value: &str) -> Option<String> {
    let tokens = normalized_tokens(value);
    if tokens.is_empty() {
        return None;
    }
    Some(tokens.join(" AND "))
}

#[tauri::command]
pub async fn lookup_online_metadata(
    path: String,
    artist: Option<String>,
    title: Option<String>,
    filename: Option<String>,
    duration: Option<f64>,
) -> Result<Vec<OnlineMetadataCandidate>, String> {
    let fallback_name = filename.unwrap_or_else(|| {
        std::path::Path::new(&path)
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .to_owned()
    });
    let (file_artist, file_title) = parse_artist_title_from_filename(&fallback_name);

    let artist = artist
        .map(|value| clean_track_text(value.trim()))
        .filter(|value| !value.is_empty())
        .or(file_artist)
        .unwrap_or_default();
    let title = title
        .map(|value| clean_track_text(value.trim()))
        .filter(|value| !value.is_empty())
        .or(file_title)
        .unwrap_or_default();

    if title.is_empty() && artist.is_empty() {
        return Ok(Vec::new());
    }

    let mut queries = Vec::new();
    let escaped_title = escape_lucene(&title);
    let escaped_artist = escape_lucene(&artist);

    if !artist.is_empty() && !title.is_empty() {
        queries.push((
            format!("artist:\"{}\" AND recording:\"{}\"", escaped_artist, escaped_title),
            true,
        ));
        if let (Some(artist_group), Some(title_group)) =
            (lucene_token_group(&artist), lucene_token_group(&title))
        {
            queries.push((
                format!("artist:({}) AND recording:({})", artist_group, title_group),
                true,
            ));
        }
    }
    if !title.is_empty() {
        queries.push((format!("recording:\"{}\"", escaped_title), false));
        if let Some(title_group) = lucene_token_group(&title) {
            queries.push((format!("recording:({})", title_group), false));
        }
    }

    let client = reqwest::Client::new();
    let mut scored_candidates = Vec::<ScoredCandidate>::new();
    let mut last_error: Option<String> = None;

    for (index, (query, require_artist)) in queries.iter().enumerate() {
        if query.trim().is_empty() {
            continue;
        }
        if index > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
        }

        match musicbrainz_candidates(&client, query, &artist, &title, duration).await {
            Ok(mut found) => {
                scored_candidates.append(&mut found);
                let has_strong_match = scored_candidates.iter().any(|entry| {
                    if *require_artist {
                        entry.score >= 55.0
                    } else {
                        entry.score >= 40.0
                    }
                });
                if has_strong_match {
                    break;
                }
            }
            Err(error) => {
                last_error = Some(error);
            }
        }
    }

    if scored_candidates.is_empty() {
        if let Some(error) = last_error {
            return Err(error);
        }
        return Ok(Vec::new());
    }

    scored_candidates.sort_by(|left, right| {
        right
            .score
            .partial_cmp(&left.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut unique = Vec::<OnlineMetadataCandidate>::new();
    for entry in scored_candidates {
        let candidate = entry.candidate;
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
        if unique.len() >= 15 {
            break;
        }
    }

    Ok(unique)
}

#[cfg(test)]
mod tests {
    use super::{
        clean_track_text, normalize_filename, parse_artist_title_from_filename, score_candidate,
        OnlineMetadataCandidate,
    };

    #[test]
    fn normalize_filename_preserves_numeric_titles() {
        assert_eq!(normalize_filename("21 Guns.mp3").as_deref(), Some("21 Guns"));
        assert_eq!(normalize_filename("1979.flac").as_deref(), Some("1979"));
        assert_eq!(
            normalize_filename("01. Green Day - 21 Guns.mp3").as_deref(),
            Some("Green Day - 21 Guns")
        );
        assert_eq!(
            normalize_filename("03 - Artist - Song.mp3").as_deref(),
            Some("Artist - Song")
        );
    }

    #[test]
    fn clean_track_text_removes_noise_keeps_versions() {
        assert_eq!(
            clean_track_text("Song Name (Official Video) [Lyrics]"),
            "Song Name"
        );
        assert_eq!(
            clean_track_text("Song Name (Remix) (Official Audio)"),
            "Song Name (Remix)"
        );
    }

    #[test]
    fn parse_filename_splits_artist_and_title() {
        assert_eq!(
            parse_artist_title_from_filename("02. Daft Punk - One More Time (Official Video).mp3"),
            (Some("Daft Punk".to_owned()), Some("One More Time".to_owned()))
        );
        assert_eq!(
            parse_artist_title_from_filename("Solo Track Name.mp3"),
            (None, Some("Solo Track Name".to_owned()))
        );
    }

    #[test]
    fn score_candidate_prefers_matching_artist_and_duration() {
        let exact = OnlineMetadataCandidate {
            title: Some("One More Time".to_owned()),
            artist: Some("Daft Punk".to_owned()),
            album: Some("Discovery".to_owned()),
            genre: None,
            year: Some("2001".to_owned()),
            track: Some(1),
            cover_url: None,
            source: "MusicBrainz".to_owned(),
        };
        let wrong_artist = OnlineMetadataCandidate {
            title: Some("One More Time".to_owned()),
            artist: Some("Random Cover Band".to_owned()),
            album: Some("Covers".to_owned()),
            genre: None,
            year: Some("2020".to_owned()),
            track: Some(5),
            cover_url: None,
            source: "MusicBrainz".to_owned(),
        };

        let exact_score = score_candidate(95.0, "Daft Punk", "One More Time", Some(320.0), &exact, Some(320_000));
        let wrong_score = score_candidate(95.0, "Daft Punk", "One More Time", Some(320.0), &wrong_artist, Some(180_000));
        assert!(exact_score > wrong_score);
    }
}
