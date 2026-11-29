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
        let result = fetch_page(&http, &url, &tokens.access_token, begin, count).await;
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

    #[test]
    fn unpack_summary_preserves_flat_scoreboard_and_empty_slots() {
        let data = serde_json::json!({"games":[{"json":{"gameId":0}},{"json":{
            "gameId":123, "participants":[{
                "participantId":1,"teamId":100,"championId":103,"puuid":"fixture",
                "riotIdGameName":"样本","riotIdTagline":"CN1","win":true,"kills":2,
                "deaths":1,"assists":3,"totalDamageDealtToChampions":8000,
                "totalHeal":1200,"totalHealsOnTeammates":450,"item0":3001,"item1":0,"item6":3364,
                "playerAugment1":1205,"playerAugment2":0,"playerAugment3":1456
            },{
                "participantId":2,"teamId":200,"championId":22,"puuid":"opponent",
                "win":false,"kills":1,"deaths":2,"assists":3,"playerAugment1":1350
            }]
        }}]});
        let page: Page = serde_json::from_value(data).unwrap();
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
        assert!(host("evil.example").is_none());
    }
}
