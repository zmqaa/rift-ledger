use std::{collections::HashSet, sync::Mutex};

use crate::{
    domain::{self, statistics, Match, Player, QueryError, Result, Target},
    session::Session,
    sources::{mock::MockSource, normalize, MatchHistorySource, PlayerDirectory},
};

pub struct Queries {
    directory: Box<dyn PlayerDirectory>,
    history: Box<dyn MatchHistorySource>,
    session: Mutex<Session>,
}

impl Default for Queries {
    fn default() -> Self {
        Self {
            directory: Box::new(MockSource),
            history: Box::new(MockSource),
            session: Mutex::default(),
        }
    }
}

impl Queries {
    pub fn find(&self, riot_id: &str) -> Result<Player> {
        let (name, tag) = domain::parse_riot_id(riot_id)?;
        self.directory.resolve(name, tag)
    }

    fn session(&self) -> Result<std::sync::MutexGuard<'_, Session>> {
        self.session
            .lock()
            .map_err(|_| QueryError::Unavailable("缓存暂不可用，请重启应用。"))
    }

    pub fn generation(&self) -> Result<u32> {
        Ok(self.session()?.generation)
    }

    pub fn page(
        &self,
        generation: u32,
        target: &Target,
        cursor: Option<&str>,
        size: usize,
    ) -> Result<(Vec<Match>, Option<String>)> {
        self.page_from(self.history.as_ref(), generation, target, cursor, size)
    }

    fn page_from(
        &self,
        history: &dyn MatchHistorySource,
        generation: u32,
        target: &Target,
        cursor: Option<&str>,
        size: usize,
    ) -> Result<(Vec<Match>, Option<String>)> {
        self.session()?.cache(generation)?;
        if !(1..=24).contains(&size) {
            return Err(QueryError::InvalidInput("每页场次必须在 1 到 24 之间。"));
        }
        let page = history.page(target, cursor, size);
        let mut session = self.session()?;
        let cache = session.cache(generation)?;
        if matches!(page, Err(QueryError::AccessDenied(_))) {
            cache.remove(target);
        }
        let page = page?;
        if page.next_cursor.is_some() && page.next_cursor.as_deref() == cursor {
            return Err(QueryError::Unavailable("分页游标没有前进，请重新查询。"));
        }
        let mut seen = HashSet::new();
        let items: Vec<_> = page
            .records
            .into_iter()
            .filter_map(normalize)
            .filter(|game| seen.insert(game.id.clone()))
            .collect();
        cache.remember(target, &items);
        Ok((items, page.next_cursor))
    }

    pub fn detail(&self, generation: u32, target: &Target, game_id: &str) -> Result<Match> {
        self.session()?
            .cache(generation)?
            .get(target, game_id)
            .ok_or(QueryError::InvalidInput("该对局尚未载入当前玩家档案。"))
    }

    pub fn statistics(
        &self,
        generation: u32,
        target: &Target,
        ids: &[String],
    ) -> Result<statistics::Statistics> {
        let mut session = self.session()?;
        let cache = session.cache(generation)?;
        if ids.len() > 256 {
            return Err(QueryError::InvalidInput("统计样本超出支持范围。"));
        }
        let games = ids
            .iter()
            .map(|id| {
                cache
                    .get(target, id)
                    .ok_or(QueryError::InvalidInput("统计样本含有未载入的对局。"))
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(statistics::calculate(games))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GEN: u32 = crate::session::GENERATION;

    #[test]
    fn account_switch_revokes_cached_matches_and_rejects_in_flight_pages() {
        struct SwitchDuringPage<'a>(&'a Queries);
        impl MatchHistorySource for SwitchDuringPage<'_> {
            fn page(
                &self,
                _: &Target,
                _: Option<&str>,
                _: usize,
            ) -> Result<crate::sources::SourcePage> {
                self.0.session()?.simulate_account_change();
                Ok(crate::sources::SourcePage {
                    records: vec![],
                    next_cursor: None,
                })
            }
        }
        let queries = Queries::default();
        let target = queries.find("星河漫游#CN1").unwrap().target;
        let (games, _) = queries.page(GEN, &target, None, 6).unwrap();
        let id = &games[0].id;
        assert!(queries.detail(GEN, &target, id).is_ok());
        let source = SwitchDuringPage(&queries);
        assert!(matches!(
            queries.page_from(&source, GEN, &target, None, 6),
            Err(QueryError::SessionChanged(_))
        ));
        assert_eq!(queries.generation().unwrap(), GEN + 1);
        assert!(queries.detail(GEN + 1, &target, id).is_err());
    }

    #[test]
    fn resolves_chinese_with_trimmed_tag_and_distinguishes_errors() {
        let queries = Queries::default();
        assert_eq!(queries.find(" 星河漫游 # cn1 ").unwrap().number, "10482");
        assert!(matches!(
            queries.find("星河漫游"),
            Err(QueryError::InvalidInput(_))
        ));
        assert!(matches!(
            queries.find("不存在#CN1"),
            Err(QueryError::PlayerNotFound(_))
        ));
    }

    #[test]
    fn pagination_preserves_source_cursor_across_duplicate_boundary() {
        let queries = Queries::default();
        let target = queries.find("星河漫游#CN1").unwrap().target;
        let (first, cursor) = queries.page(GEN, &target, None, 6).unwrap();
        let (second, next) = queries.page(GEN, &target, cursor.as_deref(), 6).unwrap();
        assert_eq!(first.last().unwrap().id, second.first().unwrap().id);
        assert_ne!(cursor, next);
        let ids = first
            .into_iter()
            .chain(second)
            .map(|game| game.id)
            .collect::<Vec<_>>();
        assert_eq!(queries.statistics(GEN, &target, &ids).unwrap().games, 11);
        let (last, end) = queries.page(GEN, &target, next.as_deref(), 24).unwrap();
        assert_eq!(last.len(), 7);
        assert!(end.is_none());
        let last_ids = last.into_iter().map(|game| game.id).collect::<Vec<_>>();
        assert_eq!(
            queries.statistics(GEN, &target, &last_ids).unwrap().games,
            6
        );
    }

    #[test]
    fn rejects_stale_sessions_foreign_cursors_and_unloaded_samples() {
        let queries = Queries::default();
        let first = queries.find("星河漫游#CN1").unwrap().target;
        let second = queries.find("雪夜来信#DEMO").unwrap().target;
        let (games, cursor) = queries.page(GEN, &first, None, 6).unwrap();
        let id = &games[0].id;
        assert!(matches!(
            queries.page(GEN + 1, &first, None, 6),
            Err(QueryError::SessionChanged(_))
        ));
        assert!(matches!(
            queries.page(GEN, &second, cursor.as_deref(), 6),
            Err(QueryError::InvalidInput(_))
        ));
        assert!(queries.detail(GEN, &second, id).is_err());
        assert!(queries
            .statistics(GEN, &second, std::slice::from_ref(id))
            .is_err());
        assert_eq!(
            queries
                .statistics(GEN, &first, std::slice::from_ref(id))
                .unwrap()
                .games,
            1
        );
    }

    #[test]
    fn distinguishes_empty_history_zero_deaths_denial_and_unavailable() {
        let queries = Queries::default();
        let empty = queries.find("初入峡谷#CN1").unwrap().target;
        let (page, next) = queries.page(GEN, &empty, None, 6).unwrap();
        assert!(page.is_empty() && next.is_none());
        let stats = queries.statistics(GEN, &empty, &[]).unwrap();
        assert_eq!(stats.win_rate, None);
        assert!(!stats.zero_deaths);
        let snow = queries.find("雪夜来信#DEMO").unwrap().target;
        let (page, _) = queries.page(GEN, &snow, None, 6).unwrap();
        let ids = page.into_iter().map(|game| game.id).collect::<Vec<_>>();
        let stats = queries.statistics(GEN, &snow, &ids).unwrap();
        assert!(stats.zero_deaths && stats.kda.is_none());
        assert_eq!(stats.win_rate, Some(4.0 / 6.0));
        let busy = queries.find("暂不可用#DEMO").unwrap().target;
        assert!(matches!(
            queries.page(GEN, &busy, None, 6),
            Err(QueryError::Unavailable(_))
        ));
        let private = queries.find("私密档案#DEMO").unwrap().target;
        assert!(matches!(
            queries.page(GEN, &private, None, 6),
            Err(QueryError::AccessDenied(_))
        ));
    }
}
