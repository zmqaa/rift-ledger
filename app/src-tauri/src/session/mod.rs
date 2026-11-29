use crate::cache::Cache;
use crate::domain::{QueryError, Result};

pub const GENERATION: u32 = 1;

pub struct Session {
    pub generation: u32,
    cache: Cache,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            generation: GENERATION,
            cache: Cache::default(),
        }
    }
}

impl Session {
    pub fn cache(&mut self, generation: u32) -> Result<&mut Cache> {
        if generation != self.generation {
            return Err(QueryError::SessionChanged("当前会话已变化，请重新搜索。"));
        }
        Ok(&mut self.cache)
    }

    #[cfg(test)]
    pub fn simulate_account_change(&mut self) {
        self.generation += 1;
        self.cache = Cache::default();
    }
}
pub mod discovery;
pub mod local;
