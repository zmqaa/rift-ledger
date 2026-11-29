pub mod statistics;
pub mod teammates;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub player_id: String,
    pub region: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    pub target: Target,
    pub name: String,
    pub tag: String,
    pub number: String,
    pub rank: &'static str,
    pub region_name: &'static str,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Win,
    Loss,
    Remake,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub id: String,
    pub champion: String,
    pub mode: &'static str,
    pub outcome: Outcome,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub minutes: u32,
    pub played_on: String,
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
