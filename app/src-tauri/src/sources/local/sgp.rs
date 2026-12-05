use std::{collections::HashSet, time::Duration};

use reqwest::{Client, StatusCode};
use serde::Deserialize;

use crate::domain::{QueryError, Result};

use super::{Game, Identity, IdentityPlayer, Lcu, Participant, Stats, MAX_BODY};

const FAILED: QueryError = QueryError::Unavailable("SGP 暂时未能返回历史战绩，请稍后重试。");
const PAGE_SIZE: usize = 10;

#[cfg(test)]
pub(super) async fn inspect_single_summary(lcu: &Lcu, shard: &str, id: u64) -> Result<()> {
    let host = host(shard).ok_or(FAILED)?;
    let tokens: Entitlements = lcu.get("/entitlements/v1/token").await?;
    let http = Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| FAILED)?;
    let url = format!(
        "https://{host}:21019/match-history-query/v3/product/lol/matchId/{shard}_{id}/infoType/summary"
    );
    let mut response = http.get(url)
        .bearer_auth(tokens.access_token)
        .send().await.map_err(|_| FAILED)?;
    println!("SGP single summary HTTP {}", response.status().as_u16());
    if !response.status().is_success() {
        return Err(FAILED);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILED)? {
        if body.len().saturating_add(chunk.len()) > MAX_BODY {
            return Err(FAILED);
        }
        body.extend_from_slice(&chunk);
    }
    let raw = serde_json::from_slice::<serde_json::Value>(&body).map_err(|_| FAILED)?;
    println!("SGP single summary match ID verified: {}", raw.get("gameId").and_then(serde_json::Value::as_u64) == Some(id));
    super::print_response_schema("SGP-single", &raw);
    Ok(())
}

fn host(shard: &str) -> Option<&'static str> {
    Some(match shard {
        "HN1" => "hn1-k8s-sgp.lol.qq.com",
        "HN10" => "hn10-k8s-sgp.lol.qq.com",
        "TJ100" => "tj100-sgp.lol.qq.com",
        "TJ101" => "tj101-sgp.lol.qq.com",
        "NJ100" => "nj100-sgp.lol.qq.com",
        "GZ100" => "gz100-sgp.lol.qq.com",
        "CQ100" => "cq100-sgp.lol.qq.com",
        "BGP2" => "bgp2-k8s-sgp.lol.qq.com",
        _ => return None,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entitlements {
    access_token: String,
}

#[derive(Deserialize)]
struct Page {
    games: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    json: Option<RemoteGame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteGame {
    game_id: u64,
    #[serde(default)]
    game_creation: i64,
    #[serde(default)]
    game_duration: u32,
    #[serde(default)]
    queue_id: u32,
    #[serde(default)]
    game_mode: String,
    game_version: Option<String>,
    game_start_timestamp: Option<i64>,
    game_end_timestamp: Option<i64>,
    #[serde(default)]
    participants: Vec<RemotePlayer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemotePlayer {
    participant_id: u32,
    team_id: u32,
    champion_id: u32,
    #[serde(default)]
    puuid: String,
    #[serde(default)]
    summoner_id: u64,
    #[serde(default)]
    riot_id_game_name: String,
    #[serde(default)]
    riot_id_tagline: String,
    #[serde(flatten)]
    stats: Stats,
}

impl RemoteGame {
    fn normalize(self) -> Game {
        let (participants, participant_identities) = self
            .participants
            .into_iter()
            .map(|player| {
                (
                    Participant {
                        participant_id: player.participant_id,
                        team_id: player.team_id,
                        champion_id: player.champion_id,
                        stats: player.stats,
                    },
                    Identity {
                        participant_id: player.participant_id,
                        player: IdentityPlayer {
                            puuid: player.puuid,
                            summoner_id: player.summoner_id,
                            game_name: player.riot_id_game_name,
                            tag_line: player.riot_id_tagline,
                            summoner_name: String::new(),
                        },
                    },
                )
            })
            .unzip();
        Game {
            game_id: self.game_id,
            game_creation: self.game_creation,
            game_duration: self.game_duration,
            queue_id: self.queue_id,
            game_mode: self.game_mode,
            game_version: self.game_version,
            game_start_timestamp: self.game_start_timestamp,
            game_end_timestamp: self.game_end_timestamp,
            participant_identities,
            participants,
        }
    }
}

pub(super) struct Window {
    pub games: Vec<Game>,
    pub partial: bool,
}

pub(super) async fn history(
    lcu: &Lcu,
    shard: &str,
    puuid: &str,
    limit: usize,
    cancelled: &impl Fn() -> bool,
) -> Result<Window> {
    if cancelled() {
        return Err(QueryError::Unavailable("查询已取消。"));
    }
    let (http, url, token) = connect_history(lcu, shard, puuid).await?;
    read_history(&http, &url, &token, limit, cancelled).await
}

async fn connect_history(lcu: &Lcu, shard: &str, puuid: &str) -> Result<(Client, String, String)> {
    let host = host(shard).ok_or(QueryError::InvalidInput("这个区服尚未适配扩展战绩查询。"))?;
    if puuid.is_empty()
        || !puuid
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err(FAILED);
    }
    let tokens: Entitlements = lcu.get("/entitlements/v1/token").await?;
    if tokens.access_token.is_empty() {
        return Err(QueryError::AccessDenied("当前会话未提供 SGP 读取凭证。"));
    }
    let http = Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(12))
        .user_agent("RiftLedger/0.1")
        .build()
        .map_err(|_| FAILED)?;
    let url =
        format!("https://{host}:21019/match-history-query/v1/products/lol/player/{puuid}/SUMMARY");
    Ok((http, url, tokens.access_token))
}

async fn read_history(
    http: &Client,
    url: &str,
    token: &str,
    limit: usize,
    cancelled: &impl Fn() -> bool,
) -> Result<Window> {
    let mut window = Window {
        games: Vec::new(),
        partial: false,
    };
    let mut seen = HashSet::new();
    let mut begin = 0;
    while begin < limit {
        if cancelled() {
            return Err(QueryError::Unavailable("查询已取消。"));
        }
        let count = PAGE_SIZE.min(limit - begin);
        let result = fetch_page(http, url, token, begin, count).await;
        let page = match result {
            Ok(page) => page,
            Err(error @ QueryError::AccessDenied(_)) => return Err(error),
            Err(error) if window.games.is_empty() => return Err(error),
            Err(_) => {
                window.partial = true;
                break;
            }
        };
        let read = page.games.len();
        #[cfg(test)]
        println!("SGP page: start {begin}, requested {count}, received {read}.");
        if read > count {
            return Err(FAILED);
        }
        let previous = window.games.len();
        let mut recorded = 0;
        for entry in page.games {
            if let Some(game) = entry.json.filter(|game| game.game_id != 0) {
                recorded += 1;
                if seen.insert(game.game_id) {
                    window.games.push(game.normalize());
                }
            }
        }
        #[cfg(test)]
        println!(
            "SGP page usable: {} recorded, {} new.",
            recorded,
            window.games.len() - previous
        );
        if recorded > 0 && window.games.len() == previous {
            window.partial = true;
            break;
        }
        begin += read;
        if read == 0 {
            break;
        }
    }
    Ok(window)
}

async fn fetch_page(
    http: &Client,
    url: &str,
    token: &str,
    begin: usize,
    count: usize,
) -> Result<Page> {
    let mut response = http
        .get(url)
        .query(&[("startIndex", begin), ("count", count)])
        .header(reqwest::header::ACCEPT, "application/json")
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| FAILED)?;
    #[cfg(test)]
    println!(
        "SGP HTTP status at offset {begin}: {}.",
        response.status().as_u16()
    );
    match response.status() {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
            return Err(QueryError::AccessDenied("SGP 拒绝当前账号读取扩展战绩。"));
        }
        StatusCode::TOO_MANY_REQUESTS => {
            return Err(QueryError::Unavailable("SGP 请求受到限流，请稍后重试。"));
        }
        status if !status.is_success() => return Err(FAILED),
        _ => {}
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILED)? {
        if body.len().saturating_add(chunk.len()) > MAX_BODY {
            return Err(FAILED);
        }
        body.extend_from_slice(&chunk);
    }
    #[cfg(test)]
    if std::env::var_os("RIFT_LEDGER_RESPONSE_SCHEMA").is_some() {
        if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&body) {
            super::print_response_schema("SGP-summary", &value);
        }
    }
    serde_json::from_slice(&body).map_err(|_error| {
        #[cfg(test)]
        println!(
            "SGP response decode failed at offset {begin}: {:?}.",
            _error.classify()
        );
        FAILED
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::local::{check_extended_access, local, Chat, Summoner, CURRENT};

    async fn connect_probe() -> Result<(Client, String, String, Summoner)> {
        let riot_id = std::env::var("RIFT_LEDGER_PROBE_RIOT_ID").expect("set probe Riot ID");
        let shard = std::env::var("RIFT_LEDGER_PROBE_SHARD").expect("set probe region");
        let (name, tag) = crate::domain::parse_riot_id(&riot_id)?;
        let lcu = Lcu::new(local::discover()?)?;
        let viewer: Summoner = lcu.get(CURRENT).await?;
        let chat: Chat = lcu.get("/lol-chat/v1/me").await?;
        assert_eq!(chat.platform_id.trim(), shard, "sign in to the probe region");
        let target = lcu.find(name, tag).await?;
        assert!(target.game_name.eq_ignore_ascii_case(name) && target.tag_line.eq_ignore_ascii_case(tag));
        check_extended_access(&target, target.puuid == viewer.puuid)?;
        let (http, url, token) = connect_history(&lcu, &shard, &target.puuid).await?;
        Ok((http, url, token, target))
    }

    #[test]
    #[ignore = "requires an authorized, signed-in local League client"]
    fn live_sgp_recent_date_probe() {
        tauri::async_runtime::block_on(async {
            let (http, url, token, target) = connect_probe().await?;
            let start: i64 = std::env::var("RIFT_LEDGER_PROBE_FROM")
                .expect("set probe start as Unix seconds")
                .parse()
                .expect("invalid probe timestamp");
            let now = time::OffsetDateTime::now_utc().unix_timestamp();
            let with_dates = |end: i64, units: i64| {
                let mut date_url = reqwest::Url::parse(&url).expect("invalid history URL");
                date_url.query_pairs_mut()
                    .append_pair("startTime", &(start * units).to_string())
                    .append_pair("endTime", &(end * units).to_string());
                date_url
            };
            let baseline = fetch_page(&http, &url, &token, 0, 5).await?;
            let baseline_ids: Vec<_> = baseline.games.iter()
                .filter_map(|entry| entry.json.as_ref().map(|game| game.game_id)).collect();
            assert!(!baseline_ids.is_empty(), "latest-page baseline was empty");
            let names = Default::default();
            for units in [1, 1000] {
                let end = start + 86_400;
                let date_url = with_dates(end, units);
                let page = fetch_page(&http, date_url.as_str(), &token, 0, 5).await?;
                let mut ids = Vec::new();
                let mut dates = Vec::new();
                let mut outside = 0;
                for entry in page.games.into_iter().filter_map(|entry| entry.json) {
                    ids.push(entry.game_id);
                    let seconds = entry.game_creation / 1000;
                    outside += usize::from(seconds < start || seconds >= end);
                    if let Some(game) = entry.normalize().normalize(&target, &names) {
                        dates.push(game.played_on);
                    }
                }
                println!("One-day control (units={units}): same IDs as unfiltered page={}; outside={outside}; dates={dates:?}", ids == baseline_ids);
            }

            let date_url = with_dates(now, 1);
            let window = read_history(&http, date_url.as_str(), &token, usize::MAX, &|| false).await?;
            let mut counts = std::collections::BTreeMap::new();
            let mut before = 0;
            let mut after = 0;
            let mut oldest = None;
            for game in window.games {
                let seconds = game.game_creation / 1000;
                if let Some(game) = game.normalize(&target, &names) {
                    if oldest.as_ref().is_none_or(|date| game.played_on < *date) {
                        oldest = Some(game.played_on.clone());
                    }
                    if seconds < start {
                        before += 1;
                    } else if seconds >= now {
                        after += 1;
                    } else {
                        *counts.entry(game.played_on).or_insert(0) += 1;
                    }
                }
            }
            println!("Full date probe: partial={}; before={before}; after={after}; oldest={oldest:?}; in-range={counts:?}", window.partial);
            Ok::<(), QueryError>(())
        }).expect("SGP date probe failed");
    }

    #[test]
    #[ignore = "requires an authorized, signed-in local League client"]
    fn live_sgp_offset_probe() {
        tauri::async_runtime::block_on(async {
            let (http, url, token, target) = connect_probe().await?;
            let mut seen = HashSet::new();
            let names = Default::default();
            let mut samples = [(0, 5), (990, 1), (999, 1), (1000, 1), (1001, 5), (1100, 5), (1500, 1)].into_iter();
            let mut last_nonempty = None;
            let mut first_empty = None;
            loop {
                let (offset, count) = if let Some(sample) = samples.next() {
                    sample
                } else {
                    match (last_nonempty, first_empty) {
                        (Some(last), Some(first)) if first > last + 1 => (last + (first - last) / 2, 1),
                        _ => break,
                    }
                };
                let page = fetch_page(&http, &url, &token, offset, count).await?;
                let raw_count = page.games.len();
                let mut repeated = 0;
                let mut dates = Vec::new();
                for game in page.games.into_iter().filter_map(|entry| entry.json) {
                    if game.game_id != 0 {
                        repeated += usize::from(!seen.insert(game.game_id));
                        if let Some(record) = game.normalize().normalize(&target, &names) {
                            dates.push(record.played_on);
                        }
                    }
                }
                let oldest = dates.iter().min().map_or("-", String::as_str);
                let latest = dates.iter().max().map_or("-", String::as_str);
                println!(
                    "Probe offset {offset}: requested={count} returned={raw_count} target_matches={} repeated={repeated} dates={oldest}..{latest}",
                    dates.len()
                );
                assert!(offset != 0 || !dates.is_empty(), "latest-page baseline had no target games");
                if raw_count == 0 {
                    first_empty = Some(first_empty.map_or(offset, |first: usize| first.min(offset)));
                } else {
                    last_nonempty = Some(last_nonempty.map_or(offset, |last: usize| last.max(offset)));
                }
            }
            if let (Some(last), Some(first)) = (last_nonempty, first_empty) {
                println!("Probe boundary: last nonempty inspected offset={last}; first empty inspected offset={first}");
            }

            let mut date_url = reqwest::Url::parse(&url).map_err(|_| FAILED)?;
            let start = time::macros::datetime!(2026-01-01 0:00 +8).unix_timestamp();
            let end = time::macros::datetime!(2026-04-01 0:00 +8).unix_timestamp();
            date_url.query_pairs_mut()
                .append_pair("startTime", &start.to_string())
                .append_pair("endTime", &end.to_string());
            let page = fetch_page(&http, date_url.as_str(), &token, 0, 5).await?;
            let raw_count = page.games.len();
            let dates: Vec<_> = page.games.into_iter().filter_map(|entry| {
                entry.json?.normalize().normalize(&target, &names).map(|game| game.played_on)
            }).collect();
            println!("Date probe (2026-01-01 through 2026-03-31): returned={raw_count}; dates={dates:?}");

            for queue in [2400, 450, 420, 440] {
                let mut queue_url = reqwest::Url::parse(&url).map_err(|_| FAILED)?;
                queue_url.query_pairs_mut().append_pair("tag", &format!("q_{queue}"));
                let read = |offset| fetch_page(&http, queue_url.as_str(), &token, offset, 1);
                let Some(latest) = read(0).await?.games.into_iter().find_map(|entry| entry.json) else {
                    println!("Queue probe {queue}: empty at offset 0");
                    continue;
                };
                if latest.queue_id != queue {
                    println!("Queue probe {queue}: requested tag did not match returned queue {}", latest.queue_id);
                    continue;
                }
                let mut oldest = latest;
                let mut last = 0;
                let mut first_empty = 2000;
                if !read(first_empty).await?.games.is_empty() {
                    println!("Queue probe {queue}: still has data at offset {first_empty}");
                    continue;
                }
                while first_empty > last + 1 {
                    let offset = last + (first_empty - last) / 2;
                    if let Some(game) = read(offset).await?.games.into_iter().find_map(|entry| entry.json) {
                        if game.queue_id != queue {
                            println!("Queue probe {queue}: received a different queue at offset {offset}");
                            break;
                        }
                        oldest = game;
                        last = offset;
                    } else {
                        first_empty = offset;
                    }
                }
                let date = oldest.normalize().normalize(&target, &names).map(|game| game.played_on);
                println!("Queue probe {queue}: last nonempty offset={last}; first empty offset={first_empty}; oldest={date:?}");
            }
            Ok::<(), QueryError>(())
        }).expect("SGP offset probe failed");
    }

    #[test]
    fn unpack_summary_preserves_flat_scoreboard_and_empty_slots() {
        let data = r#"{"games":[{"json":{"gameId":0}},{"json":{
            "gameId":123,"gameCreation":1700000000000,"gameDuration":845,"queueId":2410,"gameMode":"KIWI",
            "gameVersion":"16.23.843.7614","gameStartTimestamp":1700000000000,
            "gameEndTimestamp":1700000845000,"participants":[{
                "participantId":1,"teamId":100,"championId":103,"puuid":"fixture",
                "riotIdGameName":"样本","riotIdTagline":"CN1","win":true,"kills":2,
                "deaths":1,"assists":3,"totalDamageDealtToChampions":8000,
                "totalHeal":1200,"totalHealsOnTeammates":450,"item0":3001,"item1":0,"item6":3364,
                "playerAugment1":1205,"playerAugment2":0,"playerAugment3":1456,
                "totalTimeSpentDead":88,"damageSelfMitigated":69753,"totalDamageShieldedOnTeammates":0,
                "timeCCingOthers":12,"damageDealtToTurrets":9964,"challenges":{
                    "enemyChampionImmobilizations":17.0,"snowballsHit":0.0,"skillshotsHit":55.0,
                    "skillshotsDodged":31.0,"firstTurretKilledTime":455.071
                }
            },{
                "participantId":2,"teamId":200,"championId":22,"puuid":"opponent",
                "win":false,"kills":1,"deaths":2,"assists":3,"playerAugment1":1350
            }]
        }}]}"#;
        let page: Page = serde_json::from_str(data).unwrap();
        assert_eq!(page.games.len(), 2);
        let game = page
            .games
            .into_iter()
            .filter_map(|entry| entry.json)
            .filter(|game| game.game_id != 0)
            .next()
            .unwrap()
            .normalize();
        assert_eq!(game.game_id, 123);
        assert_eq!(game.participant_identities[0].player.tag_line, "CN1");
        assert_eq!(
            game.participants[0].stats.total_damage_dealt_to_champions,
            Some(8000)
        );
        let rows = game.scoreboard(1, &std::collections::HashMap::new());
        assert_eq!(rows[0].healing, Some(1200));
        assert_eq!(rows[0].teammate_healing, Some(450));
        assert_eq!(rows[0].items, [Some(3001), Some(0), None, None, None, None, Some(3364)]);
        assert_eq!(rows[0].augments, [Some(1205), Some(0), Some(1456), None, None, None]);
        assert!(!rows[1].focus);
        assert_eq!(rows[1].augments, [Some(1350), None, None, None, None, None]);
        let rows = serde_json::to_value(rows).unwrap();
        assert_eq!(rows[0]["totalTimeSpentDead"], 88);
        assert_eq!(rows[0]["timeCCingOthers"], 12);
        assert_eq!(rows[0]["totalDamageShieldedOnTeammates"], 0);
        assert_eq!(rows[0]["damageDealtToTurrets"], 9964);
        assert_eq!(rows[0]["snowballsHit"].as_f64(), Some(0.0));
        assert_eq!(rows[1].get("snowballsHit"), Some(&serde_json::Value::Null));
        let summoner = Summoner {
            puuid: "fixture".into(), summoner_id: 0, game_name: "样本".into(), tag_line: "CN1".into(), privacy: "PUBLIC".into(),
        };
        let summary = serde_json::to_value(game.normalize(&summoner, &Default::default()).unwrap()).unwrap();
        assert_eq!(summary["mode"], "海克斯大乱斗");
        assert_eq!(summary["queueId"], 2410);
        assert_eq!(summary["gameVersion"], "16.23.843.7614");
        assert_eq!(summary["gameDuration"], 845);
        assert_eq!(summary["gameStartTimestamp"], 1700000000000_i64);
        assert_eq!(summary["gameEndTimestamp"], 1700000845000_i64);
        assert_eq!(summary["firstTurretKilledTime"], 455.071);
        assert!(host("evil.example").is_none());
    }

    #[test]
    fn ranked_scoreboard_preserves_teammate_shields_and_turret_damage() {
        let raw = r#"{
            "gameId":123,"queueId":420,"gameMode":"CLASSIC","participants":[{
                "participantId":1,"teamId":100,"championId":40,"win":true,"kills":0,"deaths":0,
                "assists":3,"totalDamageShieldedOnTeammates":1320,"damageDealtToTurrets":750
            }]
        }"#;
        let game = serde_json::from_str::<RemoteGame>(raw).unwrap().normalize();
        let rows = serde_json::to_value(game.scoreboard(1, &Default::default())).unwrap();

        assert_eq!(rows[0]["totalDamageShieldedOnTeammates"], 1320);
        assert_eq!(rows[0]["damageDealtToTurrets"], 750);
        assert!(rows[0].get("snowballsHit").is_none());
    }
}
