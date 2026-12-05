pub mod statistics;
pub mod teammates;

use serde::{Deserialize, Serialize};

pub const HEXTECH_MODE: &str = "海克斯大乱斗";

pub fn is_hextech_queue(queue: Option<u64>) -> bool {
    matches!(queue, Some(2400 | 2410 | 3270))
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Win,
    Loss,
    Remake,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub id: String,
    pub champion: String,
    pub mode: String,
    pub outcome: Outcome,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub minutes: u32,
    pub played_on: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub queue_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_duration: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_start_timestamp: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_end_timestamp: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_turret_killed_time: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum QueryError {
    InvalidInput(&'static str),
    PlayerNotFound(&'static str),
    AccessDenied(&'static str),
    Unavailable(&'static str),
    SessionChanged(&'static str),
}

pub type Result<T> = std::result::Result<T, QueryError>;

pub fn parse_riot_id(input: &str) -> Result<(&str, &str)> {
    let invalid = QueryError::InvalidInput("请输入完整 Riot ID，例如 星河漫游#CN1。");
    let (name, tag) = input.trim().rsplit_once('#').ok_or(invalid.clone())?;
    let (name, tag) = (name.trim(), tag.trim());
    if name.is_empty()
        || tag.is_empty()
        || name.contains('#')
        || input.chars().count() > 80
        || input.chars().any(char::is_control)
    {
        return Err(invalid);
    }
    Ok((name, tag))
}
