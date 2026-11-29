pub mod local;
pub mod mock;

use crate::domain::{Match, Player, Result, Target};

pub struct RawMatch {
    pub id: String,
    pub champion: &'static str,
    pub mode_code: &'static str,
    pub result_code: &'static str,
    pub kda: [u32; 3],
    pub duration_seconds: u32,
    pub played_on: String,
}

pub struct SourcePage {
    pub records: Vec<RawMatch>,
    pub next_cursor: Option<String>,
}

pub trait PlayerDirectory: Send + Sync {
    fn resolve(&self, name: &str, tag: &str) -> Result<Player>;
}

pub trait MatchHistorySource: Send + Sync {
    fn page(&self, target: &Target, cursor: Option<&str>, size: usize) -> Result<SourcePage>;
}

pub fn normalize(raw: RawMatch) -> Option<Match> {
    use crate::domain::Outcome;
    let outcome = match raw.result_code {
        "W" => Outcome::Win,
        "L" => Outcome::Loss,
        "R" => Outcome::Remake,
        _ => return None,
    };
    let mode = match raw.mode_code {
        "RANKED" => "单双排",
        "ARAM" => "极地大乱斗",
        "NORMAL" => "匹配模式",
        _ => "未知模式",
    };
    let [kills, deaths, assists] = raw.kda;
    Some(Match {
        id: raw.id,
        champion: raw.champion.into(),
        mode,
        outcome,
        kills,
        deaths,
        assists,
        minutes: raw.duration_seconds / 60,
        played_on: raw.played_on,
    })
}
