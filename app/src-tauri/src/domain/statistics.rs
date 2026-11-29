use super::{Match, Outcome};
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionUsage {
    pub name: String,
    pub games: u32,
    pub wins: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Statistics {
    pub games: u32,
    pub wins: u32,
    pub win_rate: Option<f64>,
    pub kda: Option<f64>,
    pub zero_deaths: bool,
    pub average_kills: f64,
    pub average_deaths: f64,
    pub average_assists: f64,
    pub champions: Vec<ChampionUsage>,
}

pub fn calculate(matches: impl IntoIterator<Item = Match>) -> Statistics {
    let mut seen = HashSet::new();
    let mut usage = BTreeMap::new();
    let (mut games, mut wins, mut kills, mut deaths, mut assists) = (0, 0, 0, 0, 0);
    for game in matches {
        if !seen.insert(game.id) || game.outcome == Outcome::Remake {
            continue;
        }
        let won = u32::from(game.outcome == Outcome::Win);
        games += 1;
        wins += won;
        kills += u64::from(game.kills);
        deaths += u64::from(game.deaths);
        assists += u64::from(game.assists);
        let champion = usage.entry(game.champion.clone()).or_insert(ChampionUsage {
            name: game.champion,
            games: 0,
            wins: 0,
        });
        champion.games += 1;
        champion.wins += won;
    }
    let mut champions: Vec<_> = usage.into_values().collect();
    champions.sort_by(|a, b| b.games.cmp(&a.games).then(a.name.cmp(&b.name)));
    let average = |total: u64| total as f64 / f64::from(games.max(1));
    Statistics {
        games,
        wins,
        champions,
        win_rate: (games > 0).then(|| f64::from(wins) / f64::from(games)),
        kda: (deaths > 0).then(|| (kills + assists) as f64 / deaths as f64),
        zero_deaths: games > 0 && deaths == 0,
        average_kills: average(kills),
        average_deaths: average(deaths),
        average_assists: average(assists),
    }
}
