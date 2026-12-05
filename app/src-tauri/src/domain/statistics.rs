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
        if game.outcome == Outcome::Remake || !seen.insert(game.id) {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_remake_copy_does_not_hide_the_completed_match() {
        let game: Match = serde_json::from_value(serde_json::json!({
            "id": "1", "champion": "Ahri", "mode": "排位", "outcome": "win",
            "kills": 2, "deaths": 1, "assists": 3, "minutes": 20, "playedOn": "2026-11-24"
        }))
        .unwrap();
        let remake = Match {
            outcome: Outcome::Remake,
            ..game.clone()
        };
        let stats = calculate([remake, game.clone(), game]);
        assert_eq!((stats.games, stats.wins, stats.kda), (1, 1, Some(5.0)));
    }
}
