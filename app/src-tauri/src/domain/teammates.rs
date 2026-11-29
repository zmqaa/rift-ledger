use std::collections::{HashMap, HashSet};

use serde::Serialize;

use super::Outcome;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Teammate {
    pub name: String,
    pub games: u32,
    pub wins: u32,
}

#[derive(Default)]
pub struct Teammates {
    by_identity: HashMap<String, Teammate>,
    pub covered_games: u32,
}

impl Teammates {
    pub fn record(
        &mut self,
        outcome: Outcome,
        players: impl IntoIterator<Item = (String, String)>,
    ) {
        if outcome == Outcome::Remake {
            return;
        }
        let mut seen = HashSet::new();
        for (key, name) in players {
            if !seen.insert(key.clone()) {
                continue;
            }
            let entry = self.by_identity.entry(key).or_insert(Teammate {
                name,
                games: 0,
                wins: 0,
            });
            entry.games += 1;
            entry.wins += u32::from(outcome == Outcome::Win);
        }
        self.covered_games += u32::from(!seen.is_empty());
    }

    pub fn finish(self) -> Vec<Teammate> {
        let mut players: Vec<_> = self.by_identity.into_values().collect();
        players.sort_by(|a, b| {
            b.games
                .cmp(&a.games)
                .then(a.name.cmp(&b.name))
                .then(b.wins.cmp(&a.wins))
        });
        players
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_unique_teammates_per_game_and_excludes_remakes() {
        let mut stats = Teammates::default();
        let player = || ("1".to_owned(), "队友".to_owned());
        stats.record(Outcome::Win, [player(), player()]);
        stats.record(Outcome::Loss, [player()]);
        stats.record(Outcome::Remake, [player()]);
        stats.record(Outcome::Win, []);
        assert_eq!(stats.covered_games, 2);
        let rows = stats.finish();
        assert_eq!((rows[0].games, rows[0].wins), (2, 1));
    }
}
