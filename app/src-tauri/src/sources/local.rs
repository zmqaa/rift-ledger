use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use reqwest::{Certificate, Client, StatusCode};
use serde::{Deserialize, Serialize};
use time::{format_description::well_known::Iso8601, OffsetDateTime};

mod sgp;

use crate::{
    domain::{
        parse_riot_id,
        statistics::{self, Statistics},
        teammates::{Teammate, Teammates},
        Match, Outcome, QueryError, Result,
    },
    session::local::{self, LocalCredentials},
};

const UNAVAILABLE: QueryError =
    QueryError::Unavailable("本地客户端未能返回战绩，请确认已登录后重试。");
const MAX_BODY: usize = 8 * 1024 * 1024;
const CURRENT: &str = "/lol-summoner/v1/current-summoner";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Summoner {
    puuid: String,
    summoner_id: u64,
    game_name: String,
    tag_line: String,
    #[serde(default)]
    privacy: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Chat {
    platform_id: String,
}

#[derive(Deserialize)]
struct History {
    games: GameList,
}

#[derive(Deserialize)]
struct GameList {
    games: Vec<Game>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Game {
    game_id: u64,
    game_creation: i64,
    game_duration: u32,
    queue_id: u32,
    game_mode: String,
    game_version: Option<String>,
    game_start_timestamp: Option<i64>,
    game_end_timestamp: Option<i64>,
    participant_identities: Vec<Identity>,
    participants: Vec<Participant>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Identity {
    participant_id: u32,
    player: IdentityPlayer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IdentityPlayer {
    #[serde(default)]
    puuid: String,
    #[serde(default)]
    summoner_id: u64,
    #[serde(default)]
    game_name: String,
    #[serde(default)]
    tag_line: String,
    #[serde(default)]
    summoner_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Participant {
    participant_id: u32,
    #[serde(default)]
    team_id: u32,
    champion_id: u32,
    stats: Stats,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    win: bool,
    kills: u32,
    deaths: u32,
    assists: u32,
    #[serde(default)]
    game_ended_in_early_surrender: bool,
    total_damage_dealt_to_champions: Option<u64>,
    total_damage_taken: Option<u64>,
    total_heal: Option<u64>,
    total_heals_on_teammates: Option<u64>,
    item0: Option<u32>,
    item1: Option<u32>,
    item2: Option<u32>,
    item3: Option<u32>,
    item4: Option<u32>,
    item5: Option<u32>,
    item6: Option<u32>,
    player_augment1: Option<u32>,
    player_augment2: Option<u32>,
    player_augment3: Option<u32>,
    player_augment4: Option<u32>,
    player_augment5: Option<u32>,
    player_augment6: Option<u32>,
    gold_earned: Option<u64>,
    total_minions_killed: Option<u32>,
    neutral_minions_killed: Option<u32>,
    total_time_spent_dead: Option<u32>,
    damage_self_mitigated: Option<u64>,
    total_damage_shielded_on_teammates: Option<u64>,
    #[serde(rename = "timeCCingOthers")]
    time_ccing_others: Option<u32>,
    damage_dealt_to_turrets: Option<u64>,
    penta_kills: Option<u32>,
    quadra_kills: Option<u32>,
    triple_kills: Option<u32>,
    largest_killing_spree: Option<u32>,
    largest_critical_strike: Option<u64>,
    longest_time_spent_living: Option<u32>,
    enemy_missing_pings: Option<u32>,
    first_blood_kill: Option<bool>,
    double_kills: Option<u32>,
    gold_spent: Option<u64>,
    all_in_pings: Option<u32>,
    assist_me_pings: Option<u32>,
    get_back_pings: Option<u32>,
    on_my_way_pings: Option<u32>,
    spell1_casts: Option<u32>,
    spell2_casts: Option<u32>,
    spell3_casts: Option<u32>,
    spell4_casts: Option<u32>,
    challenges: Option<Challenges>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Challenges {
    enemy_champion_immobilizations: Option<f64>,
    snowballs_hit: Option<f64>,
    skillshots_hit: Option<f64>,
    skillshots_dodged: Option<f64>,
    first_turret_killed_time: Option<f64>,
    survived_single_digit_hp_count: Option<f64>,
    save_ally_from_death: Option<f64>,
    dodge_skill_shots_small_window: Option<f64>,
    survived_three_immobilizes_in_fight: Option<f64>,
    outnumbered_kills: Option<f64>,
    solo_kills: Option<f64>,
    ability_uses: Option<f64>,
    effective_heal_and_shielding: Option<f64>,
    flawless_aces: Option<f64>,
    had_open_nexus: Option<f64>,
    kills_near_enemy_turret: Option<f64>,
    kills_under_own_turret: Option<f64>,
    knock_enemy_into_team_and_kill: Option<f64>,
    multikills_after_aggressive_flash: Option<f64>,
    took_large_damage_survived: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HextechPlayerStats {
    total_time_spent_dead: Option<u32>,
    damage_self_mitigated: Option<u64>,
    #[serde(rename = "timeCCingOthers")]
    time_ccing_others: Option<u32>,
    enemy_champion_immobilizations: Option<f64>,
    snowballs_hit: Option<f64>,
    skillshots_hit: Option<f64>,
    skillshots_dodged: Option<f64>,
    penta_kills: Option<u32>,
    quadra_kills: Option<u32>,
    triple_kills: Option<u32>,
    largest_killing_spree: Option<u32>,
    largest_critical_strike: Option<u64>,
    longest_time_spent_living: Option<u32>,
    enemy_missing_pings: Option<u32>,
    survived_single_digit_hp_count: Option<f64>,
    save_ally_from_death: Option<f64>,
    dodge_skill_shots_small_window: Option<f64>,
    survived_three_immobilizes_in_fight: Option<f64>,
    outnumbered_kills: Option<f64>,
    solo_kills: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    first_blood_kill: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    double_kills: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gold_spent: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    all_in_pings: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assist_me_pings: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    get_back_pings: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    on_my_way_pings: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spell1_casts: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spell2_casts: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spell3_casts: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spell4_casts: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ability_uses: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    effective_heal_and_shielding: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    flawless_aces: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    had_open_nexus: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    kills_near_enemy_turret: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    kills_under_own_turret: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    knock_enemy_into_team_and_kill: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    multikills_after_aggressive_flash: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    took_large_damage_survived: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScoreboardRow {
    slot: u32,
    team: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    puuid: Option<String>,
    name: Option<String>,
    champion: String,
    focus: bool,
    won: bool,
    kills: u32,
    deaths: u32,
    assists: u32,
    damage: Option<u64>,
    damage_taken: Option<u64>,
    healing: Option<u64>,
    teammate_healing: Option<u64>,
    total_damage_shielded_on_teammates: Option<u64>,
    damage_dealt_to_turrets: Option<u64>,
    items: [Option<u32>; 7],
    augments: [Option<u32>; 6],
    gold: Option<u64>,
    minions: Option<u32>,
    #[serde(flatten)]
    hextech: Option<HextechPlayerStats>,
}

#[derive(Deserialize)]
struct Champion {
    id: i32,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalRecord {
    limit: usize,
    source: &'static str,
    partial: bool,
    own: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    puuid: Option<String>,
    name: String,
    tag: String,
    number: String,
    region: Option<String>,
    matches: Vec<Match>,
    statistics: Statistics,
    omitted: usize,
    scoreboards: HashMap<String, Vec<ScoreboardRow>>,
    teammates: Vec<Teammate>,
    teammate_sample: u32,
    opponents: Vec<Teammate>,
    opponent_sample: u32,
    detail_failures: usize,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum DetailSelection {
    Match { game_id: String },
    Recent,
}

struct Lcu {
    http: Client,
    credentials: LocalCredentials,
}

impl Lcu {
    fn new(credentials: LocalCredentials) -> Result<Self> {
        // Public Riot CA certificate from the project's read-only reference archive.
        let certificate =
            Certificate::from_pem(include_bytes!("riotgames.pem")).map_err(|_| UNAVAILABLE)?;
        let http = Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .tls_certs_only([certificate])
            // LCU's certificate is issued under the dedicated Riot root for a loopback service.
            .tls_danger_accept_invalid_hostnames(true)
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|_| UNAVAILABLE)?;
        Ok(Self { http, credentials })
    }

    async fn get<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<T> {
        self.read(self.request(path)).await
    }

    fn request(&self, path: &str) -> reqwest::RequestBuilder {
        self.http
            .get(format!("https://127.0.0.1:{}{path}", self.credentials.port))
            .basic_auth("riot", Some(&self.credentials.token))
    }

    async fn find(&self, name: &str, tag: &str) -> Result<Summoner> {
        let request = self
            .request("/lol-summoner/v1/summoners")
            .query(&[("name", format!("{name}#{tag}"))]);
        self.read(request).await
    }

    async fn read<T: serde::de::DeserializeOwned>(
        &self,
        request: reqwest::RequestBuilder,
    ) -> Result<T> {
        let request = request.build().map_err(|_| UNAVAILABLE)?;
        let lookup = request.url().path() == "/lol-summoner/v1/summoners";
        let mut response = self.http.execute(request).await.map_err(|_| UNAVAILABLE)?;
        match response.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                return Err(QueryError::AccessDenied(
                    "本地客户端拒绝访问。请确认登录状态和该记录的访问权限。",
                ));
            }
            StatusCode::NOT_FOUND | StatusCode::UNPROCESSABLE_ENTITY if lookup => {
                return Err(QueryError::PlayerNotFound(
                    "当前区未找到这个 Riot ID，请核对名称和标签。",
                ));
            }
            status if !status.is_success() => return Err(UNAVAILABLE),
            _ => {}
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
            if body.len().saturating_add(chunk.len()) > MAX_BODY {
                return Err(UNAVAILABLE);
            }
            body.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&body).map_err(|_| UNAVAILABLE)
    }
}

impl Game {
    fn is_hextech(&self) -> bool {
        crate::domain::is_hextech_queue(Some(u64::from(self.queue_id))) || self.game_mode == "KIWI"
    }

    fn first_turret_killed_time(&self) -> Option<f64> {
        let mut times = self
            .participants
            .iter()
            .filter_map(|player| player.stats.challenges.as_ref()?.first_turret_killed_time)
            .filter(|time| *time > 0.0);
        let first = times.next()?;
        times.all(|time| time == first).then_some(first)
    }

    fn focus_slot(&self, summoner: &Summoner) -> Option<u32> {
        Some(
            self.participant_identities
                .iter()
                .find(|entry| {
                    entry.player.puuid == summoner.puuid
                        || (summoner.summoner_id != 0
                            && entry.player.summoner_id == summoner.summoner_id)
                })?
                .participant_id,
        )
    }

    fn normalize(&self, summoner: &Summoner, names: &HashMap<u32, String>) -> Option<Match> {
        let participant_id = self.focus_slot(summoner)?;
        let participant = self
            .participants
            .iter()
            .find(|entry| entry.participant_id == participant_id)?;
        let stats = &participant.stats;
        let outcome = if stats.game_ended_in_early_surrender && self.game_duration <= 300 {
            Outcome::Remake
        } else if stats.win {
            Outcome::Win
        } else {
            Outcome::Loss
        };
        let hextech = self.is_hextech();
        let mode = match (self.queue_id, self.game_mode.as_str()) {
            _ if hextech => crate::domain::HEXTECH_MODE,
            (420, _) => "单双排",
            (440, _) => "灵活排位",
            (1700 | 1710, _) | (_, "CHERRY") => "斗魂竞技场",
            (_, "ARAM") => "极地大乱斗",
            (400 | 430 | 490, _) => "匹配模式",
            (_, "CLASSIC") => "召唤师峡谷",
            _ => "其他模式",
        };
        let played_on =
            OffsetDateTime::from_unix_timestamp_nanos(i128::from(self.game_creation) * 1_000_000)
                .ok()?
                .to_offset(time::macros::offset!(+8))
                .date()
                .format(&Iso8601::DATE)
                .ok()?;
        Some(Match {
            id: self.game_id.to_string(),
            champion: champion_name(names, participant.champion_id),
            mode: mode.into(),
            outcome,
            kills: stats.kills,
            deaths: stats.deaths,
            assists: stats.assists,
            minutes: self.game_duration / 60,
            played_on,
            game_version: hextech.then(|| self.game_version.clone()).flatten(),
            queue_id: hextech.then_some(self.queue_id),
            game_duration: hextech.then_some(self.game_duration),
            game_start_timestamp: self.game_start_timestamp.filter(|_| hextech),
            game_end_timestamp: self.game_end_timestamp.filter(|_| hextech),
            first_turret_killed_time: hextech.then(|| self.first_turret_killed_time()).flatten(),
        })
    }

    fn scoreboard(&self, focus: u32, names: &HashMap<u32, String>) -> Vec<ScoreboardRow> {
        let hextech = self.is_hextech();
        self.participants
            .iter()
            .map(|player| {
                let stats = &player.stats;
                let identity = self.identity(player.participant_id);
                ScoreboardRow {
                    slot: player.participant_id,
                    team: player.team_id,
                    puuid: identity
                        .map(|entry| entry.puuid.trim())
                        .filter(|puuid| !puuid.is_empty())
                        .map(str::to_owned),
                    name: identity.and_then(IdentityPlayer::display_name),
                    champion: champion_name(names, player.champion_id),
                    focus: player.participant_id == focus,
                    won: stats.win,
                    kills: stats.kills,
                    deaths: stats.deaths,
                    assists: stats.assists,
                    damage: stats.total_damage_dealt_to_champions,
                    damage_taken: stats.total_damage_taken,
                    healing: stats.total_heal,
                    teammate_healing: stats.total_heals_on_teammates,
                    total_damage_shielded_on_teammates: stats.total_damage_shielded_on_teammates,
                    damage_dealt_to_turrets: stats.damage_dealt_to_turrets,
                    items: [
                        stats.item0, stats.item1, stats.item2, stats.item3,
                        stats.item4, stats.item5, stats.item6,
                    ],
                    augments: [
                        stats.player_augment1, stats.player_augment2, stats.player_augment3,
                        stats.player_augment4, stats.player_augment5, stats.player_augment6,
                    ],
                    gold: stats.gold_earned,
                    minions: stats
                        .total_minions_killed
                        .map(|lane| lane.saturating_add(stats.neutral_minions_killed.unwrap_or(0))),
                    hextech: hextech.then(|| {
                        let challenges = stats.challenges.as_ref();
                        HextechPlayerStats {
                            total_time_spent_dead: stats.total_time_spent_dead,
                            damage_self_mitigated: stats.damage_self_mitigated,
                            time_ccing_others: stats.time_ccing_others,
                            enemy_champion_immobilizations: challenges.and_then(|stats| stats.enemy_champion_immobilizations),
                            snowballs_hit: challenges.and_then(|stats| stats.snowballs_hit),
                            skillshots_hit: challenges.and_then(|stats| stats.skillshots_hit),
                            skillshots_dodged: challenges.and_then(|stats| stats.skillshots_dodged),
                            penta_kills: stats.penta_kills,
                            quadra_kills: stats.quadra_kills,
                            triple_kills: stats.triple_kills,
                            largest_killing_spree: stats.largest_killing_spree,
                            largest_critical_strike: stats.largest_critical_strike,
                            longest_time_spent_living: stats.longest_time_spent_living,
                            enemy_missing_pings: stats.enemy_missing_pings,
                            survived_single_digit_hp_count: challenges.and_then(|stats| stats.survived_single_digit_hp_count),
                            save_ally_from_death: challenges.and_then(|stats| stats.save_ally_from_death),
                            dodge_skill_shots_small_window: challenges.and_then(|stats| stats.dodge_skill_shots_small_window),
                            survived_three_immobilizes_in_fight: challenges.and_then(|stats| stats.survived_three_immobilizes_in_fight),
                            outnumbered_kills: challenges.and_then(|stats| stats.outnumbered_kills),
                            solo_kills: challenges.and_then(|stats| stats.solo_kills),
                            first_blood_kill: stats.first_blood_kill,
                            double_kills: stats.double_kills,
                            gold_spent: stats.gold_spent,
                            all_in_pings: stats.all_in_pings,
                            assist_me_pings: stats.assist_me_pings,
                            get_back_pings: stats.get_back_pings,
                            on_my_way_pings: stats.on_my_way_pings,
                            spell1_casts: stats.spell1_casts,
                            spell2_casts: stats.spell2_casts,
                            spell3_casts: stats.spell3_casts,
                            spell4_casts: stats.spell4_casts,
                            ability_uses: challenges.and_then(|stats| stats.ability_uses),
                            effective_heal_and_shielding: challenges.and_then(|stats| stats.effective_heal_and_shielding),
                            flawless_aces: challenges.and_then(|stats| stats.flawless_aces),
                            had_open_nexus: challenges.and_then(|stats| stats.had_open_nexus),
                            kills_near_enemy_turret: challenges.and_then(|stats| stats.kills_near_enemy_turret),
                            kills_under_own_turret: challenges.and_then(|stats| stats.kills_under_own_turret),
                            knock_enemy_into_team_and_kill: challenges.and_then(|stats| stats.knock_enemy_into_team_and_kill),
                            multikills_after_aggressive_flash: challenges.and_then(|stats| stats.multikills_after_aggressive_flash),
                            took_large_damage_survived: challenges.and_then(|stats| stats.took_large_damage_survived),
                        }
                    }),
                }
            })
            .collect()
    }

    fn identity(&self, slot: u32) -> Option<&IdentityPlayer> {
        self.participant_identities
            .iter()
            .find(|entry| entry.participant_id == slot)
            .map(|entry| &entry.player)
    }

    fn related_players(&self, focus: u32, same_team: bool) -> impl Iterator<Item = (String, String)> + '_ {
        let team = self
            .participants
            .iter()
            .find(|row| row.participant_id == focus)
            .map(|row| row.team_id)
            .filter(|team| *team != 0);
        let focus_identity = self.identity(focus).and_then(IdentityPlayer::key);
        self.participants
            .iter()
            .filter(move |row| {
                row.participant_id != focus && row.team_id != 0
                    && team.is_some_and(|team| (row.team_id == team) == same_team)
            })
            .filter_map(move |row| {
                let identity = self.identity(row.participant_id)?;
                let key = identity.key()?;
                if focus_identity.as_ref() == Some(&key) {
                    return None;
                }
                Some((key, identity.display_name()?))
            })
    }
}

impl IdentityPlayer {
    fn key(&self) -> Option<String> {
        if !self.puuid.is_empty() {
            Some(format!("p:{}", self.puuid))
        } else {
            (self.summoner_id != 0).then(|| format!("s:{}", self.summoner_id))
        }
    }

    fn display_name(&self) -> Option<String> {
        match (self.game_name.is_empty(), self.tag_line.is_empty()) {
            (false, false) => Some(format!("{}#{}", self.game_name, self.tag_line)),
            (false, true) => Some(self.game_name.clone()),
            _ => (!self.summoner_name.is_empty()).then(|| self.summoner_name.clone()),
        }
    }
}

fn champion_name(names: &HashMap<u32, String>, id: u32) -> String {
    names
        .get(&id)
        .cloned()
        .unwrap_or_else(|| format!("英雄 #{id}"))
}

#[cfg(test)]
fn print_response_schema(source: &str, value: &serde_json::Value) {
    use serde_json::Value;
    use std::collections::{BTreeMap, BTreeSet};

    fn collect(
        value: &Value,
        path: &str,
        fields: &mut BTreeMap<String, BTreeSet<&'static str>>,
        scores: &mut BTreeMap<String, (usize, usize)>,
    ) {
        let kind = match value {
            Value::Null => "null",
            Value::Bool(_) => "boolean",
            Value::Number(_) => "number",
            Value::String(_) => "string",
            Value::Array(_) => "array",
            Value::Object(_) => "object",
        };
        fields.entry(path.to_owned()).or_default().insert(kind);
        match value {
            Value::Array(values) => {
                for value in values {
                    collect(value, &format!("{path}[]"), fields, scores);
                }
            }
            Value::Object(values) => {
                for (key, value) in values {
                    // Collapse dynamic keys so identifiers never appear in the report.
                    let key = if key.len() <= 48
                        && key.starts_with(|c: char| c.is_ascii_alphabetic())
                        && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                    {
                        key
                    } else {
                        "<key>"
                    };
                    if matches!(
                        key,
                        "combatPlayerScore" | "objectivePlayerScore" | "totalPlayerScore" | "totalScoreRank"
                    ) || key.to_ascii_lowercase().strip_prefix("playerscore")
                        .is_some_and(|suffix| suffix.parse::<u8>().is_ok())
                    {
                        if let Some(score) = value.as_f64() {
                            let counts = scores.entry(key.to_owned()).or_default();
                            counts.0 += 1;
                            counts.1 += usize::from(score != 0.0);
                        }
                    }
                    collect(value, &format!("{path}.{key}"), fields, scores);
                }
            }
            _ => {}
        }
    }

    let mut fields = BTreeMap::new();
    let mut scores = BTreeMap::new();
    collect(value, "$", &mut fields, &mut scores);
    for (path, kinds) in fields {
        println!("SCHEMA {source} {path} {}", kinds.into_iter().collect::<Vec<_>>().join("|"));
    }
    for (field, (total, nonzero)) in scores {
        println!("SCORE {source} {field} {nonzero}/{total} nonzero");
    }
}

pub async fn query_record(
    riot_id: Option<&str>,
    limit: usize,
    cancelled: impl Fn() -> bool,
) -> Result<LocalRecord> {
    read_record(riot_id, limit, None, cancelled).await
}

pub async fn read_analysis(
    riot_id: Option<&str>,
    number: &str,
    limit: usize,
    selection: DetailSelection,
) -> Result<LocalRecord> {
    read_record(riot_id, limit, Some((number, selection)), || false).await
}

async fn read_record(
    riot_id: Option<&str>,
    limit: usize,
    analysis: Option<(&str, DetailSelection)>,
    cancelled: impl Fn() -> bool,
) -> Result<LocalRecord> {
    if limit == 0 {
        return Err(QueryError::InvalidInput("请输入正整数场数。"));
    }
    if cancelled() {
        return Err(QueryError::Unavailable("查询已取消。"));
    }
    let identity = riot_id.map(parse_riot_id).transpose()?;
    let credentials = tauri::async_runtime::spawn_blocking(local::discover)
        .await
        .map_err(|_| UNAVAILABLE)??;
    let lcu = Lcu::new(credentials)?;
    let viewer: Summoner = lcu.get(CURRENT).await?;
    if viewer.puuid.is_empty() || viewer.game_name.is_empty() {
        return Err(UNAVAILABLE);
    }
    let viewer_id = viewer.puuid.clone();
    let summoner = match identity {
        Some((name, tag)) => {
            let target = lcu.find(name, tag).await?;
            if target.puuid.is_empty()
                || !target.game_name.eq_ignore_ascii_case(name)
                || !target.tag_line.eq_ignore_ascii_case(tag)
            {
                return Err(QueryError::PlayerNotFound(
                    "当前区未找到完全匹配的 Riot ID。",
                ));
            }
            target
        }
        None => viewer,
    };
    let own = summoner.puuid == viewer_id;
    let extended = limit > 20;
    if extended {
        check_extended_access(&summoner, own)?;
    }
    if analysis
        .as_ref()
        .is_some_and(|(number, _)| *number != summoner.summoner_id.to_string())
    {
        return Err(QueryError::SessionChanged(
            "查询对象已变化，请重新查询战绩。",
        ));
    }
    let chat = lcu.get::<Chat>("/lol-chat/v1/me").await.ok();
    let extended_match = match &analysis {
        Some((_, DetailSelection::Match { game_id })) if extended => Some(
            game_id.parse::<u64>().ok().filter(|id| *id > 0)
                .ok_or(QueryError::InvalidInput("无效的对局 ID。"))?,
        ),
        _ => None,
    };
    let (history, partial) = if let Some(id) = extended_match {
        (vec![get_detail(&lcu, id, &summoner).await?], false)
    } else if extended {
        let shard = chat
            .as_ref()
            .map(|chat| chat.platform_id.trim())
            .filter(|shard| !shard.is_empty())
            .ok_or(QueryError::Unavailable(
                "客户端未返回当前区服，无法连接 SGP。",
            ))?;
        let window = sgp::history(&lcu, shard, &summoner.puuid, limit, &cancelled).await?;
        (window.games, window.partial)
    } else {
        let history: History = lcu.get(&history_path(&summoner, own)?).await?;
        (history.games.games, false)
    };
    if cancelled() {
        return Err(QueryError::Unavailable("查询已取消。"));
    }
    let catalog = lcu
        .get::<Vec<Champion>>("/lol-game-data/assets/v1/champion-summary.json")
        .await
        .unwrap_or_default();
    let names = catalog
        .into_iter()
        .filter_map(|champion| {
            u32::try_from(champion.id)
                .ok()
                .map(|id| (id, champion.name))
        })
        .collect();
    let mut unique_ids = HashSet::new();
    let games: Vec<_> = history
        .into_iter()
        .filter(|game| unique_ids.insert(game.game_id))
        .take(limit)
        .collect();
    let (mut detailed, detail_failures) = match analysis {
        Some((_, selection)) if !extended => {
            collect_details(&lcu, &games, &summoner, selection).await?
        }
        _ => (HashMap::new(), 0),
    };
    if let Some((name, tag)) = identity.filter(|_| extended && !own) {
        let current_target = lcu.find(name, tag).await?;
        if current_target.puuid != summoner.puuid {
            return Err(QueryError::SessionChanged("查询对象已变化，请重新搜索。"));
        }
        check_extended_access(&current_target, false)?;
    }
    let current: Summoner = lcu.get(CURRENT).await?;
    let active = tauri::async_runtime::spawn_blocking(local::discover)
        .await
        .map_err(|_| UNAVAILABLE)??;
    if current.puuid != viewer_id
        || active.pid != lcu.credentials.pid
        || active.port != lcu.credentials.port
        || active.token != lcu.credentials.token
    {
        return Err(QueryError::SessionChanged("客户端会话已变化，请重新查询。"));
    }
    let mut omitted = 0;
    let mut matches = Vec::new();
    let mut scoreboards = HashMap::new();
    let mut teammates = Teammates::default();
    let mut opponents = Teammates::default();
    for game in games {
        if let Some((focus, summary)) = game.focus_slot(&summoner).and_then(|focus| {
            game.normalize(&summoner, &names)
                .map(|summary| (focus, summary))
        }) {
            if let Some(detail) = detailed.remove(&game.game_id) {
                if let Some(slot) = detail.focus_slot(&summoner) {
                    teammates.record(summary.outcome, detail.related_players(slot, true));
                    opponents.record(summary.outcome, detail.related_players(slot, false));
                    scoreboards.insert(summary.id.clone(), detail.scoreboard(slot, &names));
                }
            } else {
                if extended {
                    teammates.record(summary.outcome, game.related_players(focus, true));
                    opponents.record(summary.outcome, game.related_players(focus, false));
                }
                scoreboards.insert(summary.id.clone(), game.scoreboard(focus, &names));
            }
            matches.push(summary);
        } else {
            omitted += 1;
        }
    }
    let statistics = statistics::calculate(matches.iter().cloned());
    Ok(LocalRecord {
        limit,
        source: if extended { "sgp" } else { "lcu" },
        partial,
        own,
        puuid: (!summoner.puuid.trim().is_empty()).then(|| summoner.puuid.trim().to_owned()),
        name: summoner.game_name,
        tag: summoner.tag_line,
        number: summoner.summoner_id.to_string(),
        region: chat
            .map(|chat| chat.platform_id)
            .filter(|platform| !platform.is_empty()),
        matches,
        statistics,
        omitted,
        scoreboards,
        teammate_sample: teammates.covered_games,
        teammates: teammates.finish(),
        opponent_sample: opponents.covered_games,
        opponents: opponents.finish(),
        detail_failures,
    })
}

async fn collect_details(
    lcu: &Lcu,
    history: &[Game],
    summoner: &Summoner,
    selection: DetailSelection,
) -> Result<(HashMap<u64, Game>, usize)> {
    if let DetailSelection::Match { ref game_id } = selection {
        let id = game_id
            .parse::<u64>()
            .ok()
            .filter(|id| history.iter().any(|game| game.game_id == *id))
            .ok_or(QueryError::InvalidInput(
                "该场对局已经离开近期窗口，请刷新战绩。",
            ))?;
        return Ok((
            HashMap::from([(id, get_detail(lcu, id, summoner).await?)]),
            0,
        ));
    }
    let start = std::time::Instant::now();
    let mut games = HashMap::new();
    let mut missing = 0;
    for game in history {
        if start.elapsed() >= Duration::from_secs(20) {
            missing += 1;
            continue;
        }
        match get_detail(lcu, game.game_id, summoner).await {
            Ok(detail) => {
                games.insert(game.game_id, detail);
            }
            Err(error @ QueryError::AccessDenied(_)) => return Err(error),
            Err(_) => missing += 1,
        }
    }
    Ok((games, missing))
}

async fn get_detail(lcu: &Lcu, id: u64, summoner: &Summoner) -> Result<Game> {
    let game: Game = lcu
        .get(&format!("/lol-match-history/v1/games/{id}"))
        .await?;
    if game.game_id != id || game.focus_slot(summoner).is_none() {
        return Err(QueryError::Unavailable(
            "客户端返回的详情与查询对象不匹配。",
        ));
    }
    Ok(game)
}

fn check_extended_access(summoner: &Summoner, own: bool) -> Result<()> {
    if own || summoner.privacy.eq_ignore_ascii_case("PUBLIC") {
        return Ok(());
    }
    Err(QueryError::AccessDenied(
        if summoner.privacy.eq_ignore_ascii_case("PRIVATE") {
            "该玩家的生涯为私密，无法查询。"
        } else {
            "客户端未确认该玩家的生涯公开，无法读取扩展战绩。"
        },
    ))
}

fn history_path(summoner: &Summoner, own: bool) -> Result<String> {
    let who = if own {
        "current-summoner"
    } else {
        if summoner.privacy.eq_ignore_ascii_case("PRIVATE") {
            return Err(QueryError::AccessDenied("该玩家的生涯为私密，无法查询。"));
        }
        if summoner.puuid.is_empty()
            || !summoner
                .puuid
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return Err(UNAVAILABLE);
        }
        &summoner.puuid
    };
    Ok(format!(
        "/lol-match-history/v1/products/lol/{who}/matches?begIndex=0&endIndex=19"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_only_the_matched_participant() {
        let fixture = serde_json::json!({
            "gameId": 18, "gameCreation": 1700000000000_i64, "gameDuration": 1234,
            "queueId": 420, "gameMode": "CLASSIC",
            "participantIdentities": [{"participantId": 4, "player": {"puuid":"own"}}],
            "participants": [{"participantId":4,"championId":103,"stats":{
                "win":true,"kills":5,"deaths":0,"assists":3
            }}]
        });
        let summoner = Summoner {
            puuid: "own".into(),
            summoner_id: 12,
            game_name: "样例".into(),
            tag_line: "DEMO".into(),
            privacy: "PUBLIC".into(),
        };
        let game: Game = serde_json::from_value(fixture.clone()).unwrap();
        let names = HashMap::from([(103, "阿狸".to_owned())]);
        let game = game.normalize(&summoner, &names).unwrap();
        assert_eq!(
            (game.champion.as_str(), game.kills, game.minutes),
            ("阿狸", 5, 20)
        );
        assert_eq!(game.outcome, Outcome::Win);
        assert!(serde_json::to_value(game).unwrap().get("gameDuration").is_none());
        let mut mayhem = fixture.clone();
        mayhem["queueId"] = serde_json::json!(2400);
        mayhem["gameMode"] = serde_json::json!("ARAM");
        mayhem["participants"][0]["stats"]["timeCCingOthers"] = serde_json::json!(0);
        let mayhem: Game = serde_json::from_value(mayhem).unwrap();
        assert_eq!(mayhem.normalize(&summoner, &names).unwrap().mode, "海克斯大乱斗");
        let rows = serde_json::to_value(mayhem.scoreboard(4, &names)).unwrap();
        assert_eq!(rows[0]["timeCCingOthers"], 0);
        assert_eq!(rows[0].get("snowballsHit"), Some(&serde_json::Value::Null));
        let other = Summoner {
            puuid: "other".into(),
            ..summoner
        };
        let game: Game = serde_json::from_value(fixture).unwrap();
        assert!(game.normalize(&other, &names).is_none());
    }

    #[test]
    fn only_public_target_uses_its_own_puuid_route() {
        let mut target = Summoner {
            puuid: "target-42".into(),
            summoner_id: 42,
            game_name: "样例".into(),
            tag_line: "CN1".into(),
            privacy: "PUBLIC".into(),
        };
        assert!(history_path(&target, false)
            .unwrap()
            .contains("/target-42/"));
        target.privacy = "PRIVATE".into();
        assert!(matches!(
            check_extended_access(&target, false),
            Err(QueryError::AccessDenied(_))
        ));
        assert!(check_extended_access(&target, true).is_ok());
        assert!(matches!(
            history_path(&target, false),
            Err(QueryError::AccessDenied(_))
        ));
        assert!(history_path(&target, true)
            .unwrap()
            .contains("/current-summoner/"));
        target.privacy = "PUBLIC".into();
        assert!(check_extended_access(&target, false).is_ok());
        target.puuid = "../other".into();
        assert!(history_path(&target, false).is_err());
        target.privacy.clear();
        assert!(matches!(
            check_extended_access(&target, false),
            Err(QueryError::AccessDenied(_))
        ));
    }

    #[test]
    #[ignore = "requires an explicitly authorized, logged-in local League client"]
    fn reads_live_local_record_without_printing_identity_or_credentials() {
        let result = tauri::async_runtime::block_on(async {
            let record = query_record(None, 7, || false).await?;
            assert!(record.matches.len() <= 7);
            let lcu = Lcu::new(
                tauri::async_runtime::spawn_blocking(local::discover)
                    .await
                    .map_err(|_| UNAVAILABLE)??,
            )?;
            let wide: History = lcu.get("/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=49").await?;
            let later: History = lcu.get("/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=20&endIndex=39").await?;
            println!("LCU window verification: {} rows when requesting 50; offset returned the same rows: {}.",
                wide.games.games.len(), wide.games.games.iter().map(|game| game.game_id)
                .eq(later.games.games.iter().map(|game| game.game_id)));
            if let Some(game) = record.matches.first() {
                let detail = read_analysis(
                    None,
                    &record.number,
                    record.limit,
                    DetailSelection::Match {
                        game_id: game.id.clone(),
                    },
                )
                .await?;
                let rows = detail
                    .scoreboards
                    .get(&game.id)
                    .expect("scoreboard not returned");
                assert!(rows.iter().any(|row| row.focus));
                println!(
                    "Local detail: {} players, {} named, {} with damage.",
                    rows.len(),
                    rows.iter().filter(|row| row.name.is_some()).count(),
                    rows.iter().filter(|row| row.damage.is_some()).count()
                );
                let recent =
                    read_analysis(None, &record.number, record.limit, DetailSelection::Recent)
                        .await?;
                assert_eq!(recent.limit, record.limit);
                assert!(recent.teammate_sample <= 7);
                println!(
                    "Recent teammates: {} covered games, {} teammates, {} missing details.",
                    recent.teammate_sample,
                    recent.teammates.len(),
                    recent.detail_failures
                );
            }
            Ok::<_, QueryError>(record)
        });
        match result {
            Ok(record) => println!(
                "Local read succeeded: {} normalized matches, {} omitted, {} complete 10-player scoreboards, {} games with identified teammates.",
                record.matches.len(),
                record.omitted,
                record.scoreboards.values().filter(|rows| rows.len() == 10).count(),
                record.teammate_sample,
            ),
            Err(error) => panic!("Local read failed: {error:?}"),
        }
    }

    #[test]
    #[ignore = "requires an explicitly authorized, logged-in local League client"]
    fn live_riot_id_lookup_matches_signed_in_account() {
        tauri::async_runtime::block_on(async {
            let own = query_record(None, 20, || false)
                .await
                .expect("failed to read signed-in profile");
            let record = query_record(Some(&format!("{}#{}", own.name, own.tag)), 20, || false)
                .await
                .expect("failed to search signed-in Riot ID");
            assert!(record.own);
            assert!(record.number == own.number);
            println!(
                "Riot ID lookup succeeded: {} normalized matches.",
                record.matches.len()
            );
        });
    }

    #[test]
    #[ignore = "requires explicit live SGP authorization and a signed-in local client"]
    fn live_own_response_schema() {
        tauri::async_runtime::block_on(async {
            let lcu = Lcu::new(local::discover()?)?;
            let viewer: Summoner = lcu.get(CURRENT).await?;
            let chat: Chat = lcu.get("/lol-chat/v1/me").await?;
            if let Some(id) = std::env::var("RIFT_LEDGER_INSPECT_MATCH").ok().and_then(|id| id.parse().ok()) {
                if let Err(error) = sgp::inspect_single_summary(&lcu, chat.platform_id.trim(), id).await {
                    println!("SGP single summary could not be sampled: {error:?}");
                }
                let raw: serde_json::Value = lcu.get(&format!("/lol-match-history/v1/games/{id}")).await?;
                println!("LCU exact detail match ID verified: {}", raw.get("gameId").and_then(serde_json::Value::as_u64) == Some(id));
                print_response_schema("LCU-exact", &raw);
                return Ok(());
            }
            let remote = sgp::history(&lcu, chat.platform_id.trim(), &viewer.puuid, 10, &|| false).await;
            match remote {
                Ok(window) => println!("SGP sampled {} games", window.games.len()),
                Err(error) => println!("SGP could not be sampled: {error:?}"),
            }

            let history: serde_json::Value = lcu.get(&history_path(&viewer, true)?).await?;
            print_response_schema("LCU-history", &history);
            if let Some(games) = history.pointer("/games/games").and_then(serde_json::Value::as_array) {
                println!("LCU history sampled {} games", games.len());
                for id in games.iter().take(3).filter_map(|game| game.get("gameId")?.as_u64()) {
                    let detail: serde_json::Value = lcu.get(&format!("/lol-match-history/v1/games/{id}")).await?;
                    print_response_schema("LCU-detail", &detail);
                }
            }
            Ok::<_, QueryError>(())
        }).expect("failed to inspect live response schema");
    }

    #[test]
    #[ignore = "requires explicit live SGP authorization and a signed-in local client"]
    fn live_sgp_own_extended_record() {
        let target = std::env::var("RIFT_LEDGER_PROBE_RIOT_ID").ok();
        let limit = if target.is_some() { 200 } else { 300 };
        let result = tauri::async_runtime::block_on(query_record(target.as_deref(), limit, || false));
        let record = result.expect("failed to read extended history");
        assert_eq!(record.source, "sgp");
        assert_eq!(record.limit, limit);
        assert!(record.matches.len() <= limit);
        println!("Live SGP: {} unique matches, {} games with at least 10 players, {} games with identifiable teammates, partial: {}.",
            record.matches.len(), record.scoreboards.values().filter(|rows| rows.len() >= 10).count(),
            record.teammate_sample, record.partial);
        let hextech = record.matches.iter().filter(|game| game.mode == "海克斯大乱斗");
        let hextech_games = hextech.clone().count();
        let games_with_version = hextech.filter(|game| game.game_version.is_some()).count();
        let enriched_rows = record.scoreboards.values().flatten().filter_map(|row| row.hextech.as_ref());
        println!("Hextech: {games_with_version}/{hextech_games} games with a version, {} rows with time spent dead, {} with crowd control time.",
            enriched_rows.clone().filter(|row| row.total_time_spent_dead.is_some()).count(),
            enriched_rows.filter(|row| row.time_ccing_others.is_some()).count());
    }

    #[test]
    #[ignore = "requires explicit live SGP authorization and a signed-in local client"]
    fn live_probe_extended_fields() {
        let target = std::env::var("RIFT_LEDGER_PROBE_RIOT_ID").ok();
        let result = tauri::async_runtime::block_on(query_record(target.as_deref(), 30, || false));
        let record = result.expect("failed to query live client");
        let val = serde_json::to_value(&record).expect("serialize failed");
        println!(
            "Source: {} | Matches: {} | Record puuid present: {}",
            record.source,
            record.matches.len(),
            record.puuid.as_ref().is_some_and(|p| !p.is_empty())
        );
        let hex_ids: std::collections::HashSet<&str> = record
            .matches
            .iter()
            .filter(|m| m.mode == "海克斯大乱斗")
            .map(|m| m.id.as_str())
            .collect();
        let all_rows: Vec<&serde_json::Value> = val["scoreboards"]
            .as_object()
            .into_iter()
            .flat_map(|map| map.iter())
            .filter(|(id, _)| hex_ids.is_empty() || hex_ids.contains(id.as_str()))
            .flat_map(|(_, rows)| rows.as_array().into_iter().flatten())
            .collect();
        let total = all_rows.len();
        let puuid_ok = all_rows
            .iter()
            .filter(|r| r["puuid"].as_str().is_some_and(|s| !s.is_empty()))
            .count();
        println!("Inspected {} Hextech matches ({} player rows) | puuid populated: {}/{}", hex_ids.len(), total, puuid_ok, total);

        let fields = [
            "pentaKills", "quadraKills", "tripleKills", "largestKillingSpree",
            "largestCriticalStrike", "longestTimeSpentLiving", "enemyMissingPings",
            "survivedSingleDigitHpCount", "saveAllyFromDeath", "dodgeSkillShotsSmallWindow",
            "survivedThreeImmobilizesInFight", "outnumberedKills", "soloKills",
            "firstBloodKill", "doubleKills", "goldSpent", "allInPings", "assistMePings",
            "getBackPings", "onMyWayPings", "spell1Casts", "spell2Casts", "spell3Casts",
            "spell4Casts", "abilityUses", "effectiveHealAndShielding", "flawlessAces",
            "hadOpenNexus", "killsNearEnemyTurret", "killsUnderOwnTurret",
            "knockEnemyIntoTeamAndKill", "multikillsAfterAggressiveFlash", "tookLargeDamageSurvived",
        ];
        for f in fields {
            let mut present = 0usize;
            let mut nonzero = 0usize;
            let mut max_v: f64 = 0.0;
            for r in &all_rows {
                let v = &r[f];
                if v.is_null() {
                    continue;
                }
                present += 1;
                let num = if let Some(b) = v.as_bool() {
                    if b { 1.0 } else { 0.0 }
                } else {
                    v.as_f64().unwrap_or(0.0)
                };
                if num > 0.0 {
                    nonzero += 1;
                    if num > max_v {
                        max_v = num;
                    }
                }
            }
            println!("  {f:<34} | present: {present:3}/{total} | nonzero: {nonzero:3} | max: {max_v:.1}");
        }
    }

}
