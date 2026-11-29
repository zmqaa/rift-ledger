use crate::domain::{Match, Target};
use std::collections::HashMap;

#[derive(Default)]
pub struct Cache {
    matches: HashMap<Target, HashMap<String, Match>>,
}

impl Cache {
    pub fn remember(&mut self, target: &Target, matches: &[Match]) {
        let entries = self.matches.entry(target.clone()).or_default();
        for game in matches {
            entries.insert(game.id.clone(), game.clone());
        }
    }

    pub fn get(&self, target: &Target, id: &str) -> Option<Match> {
        self.matches.get(target)?.get(id).cloned()
    }

    pub fn remove(&mut self, target: &Target) {
        self.matches.remove(target);
    }
}
