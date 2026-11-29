use super::{MatchHistorySource, PlayerDirectory, RawMatch, SourcePage};
use crate::domain::{Player, QueryError, Result, Target};

pub struct MockSource;

struct Fixture {
    id: &'static str,
    name: &'static str,
    tag: &'static str,
    number: &'static str,
    rank: &'static str,
    length: usize,
}

const FIXTURES: [Fixture; 5] = [
    Fixture {
        id: "orbit",
        name: "星河漫游",
        tag: "CN1",
        number: "10482",
        rank: "翡翠 II",
        length: 19,
    },
    Fixture {
        id: "snow",
        name: "雪夜来信",
        tag: "DEMO",
        number: "20516",
        rank: "黄金 I",
        length: 7,
    },
    Fixture {
        id: "empty",
        name: "初入峡谷",
        tag: "CN1",
        number: "30721",
        rank: "未定级",
        length: 0,
    },
    Fixture {
        id: "busy",
        name: "暂不可用",
        tag: "DEMO",
        number: "40802",
        rank: "未定级",
        length: 0,
    },
    Fixture {
        id: "private",
        name: "私密档案",
        tag: "DEMO",
        number: "50916",
        rank: "未公开",
        length: 0,
    },
];

impl PlayerDirectory for MockSource {
    fn resolve(&self, name: &str, tag: &str) -> Result<Player> {
        let fixture = FIXTURES
            .iter()
            .find(|entry| {
                entry.name.eq_ignore_ascii_case(name) && entry.tag.eq_ignore_ascii_case(tag)
            })
            .ok_or(QueryError::PlayerNotFound(
                "未找到这个模拟玩家，可尝试下方示例。",
            ))?;
        Ok(Player {
            target: Target {
                player_id: fixture.id.into(),
                region: "HN1".into(),
            },
            name: fixture.name.into(),
            tag: fixture.tag.into(),
            number: fixture.number.into(),
            rank: fixture.rank,
            region_name: "艾欧尼亚",
        })
    }
}

impl MatchHistorySource for MockSource {
    fn page(&self, target: &Target, cursor: Option<&str>, size: usize) -> Result<SourcePage> {
        let fixture = FIXTURES
            .iter()
            .find(|entry| target.region == "HN1" && entry.id == target.player_id)
            .ok_or(QueryError::PlayerNotFound("未找到该模拟玩家。"))?;
        match fixture.id {
            "busy" => {
                return Err(QueryError::Unavailable(
                    "模拟战绩服务暂不可用，可以重试或切换样例。",
                ))
            }
            "private" => return Err(QueryError::AccessDenied("这份模拟档案拒绝访问历史对局。")),
            _ => {}
        }
        let prefix = format!("{}:{}:", target.region, target.player_id);
        let offset = match cursor {
            None => 0,
            Some(cursor) => cursor
                .strip_prefix(&prefix)
                .and_then(|value| value.parse::<usize>().ok())
                .filter(|value| *value > 0 && *value < fixture.length)
                .ok_or(QueryError::InvalidInput("分页游标无效或属于其他玩家。"))?,
        };
        let end = offset.saturating_add(size).min(fixture.length);
        let records = (offset..end)
            .map(|index| {
                // A repeated raw row crosses the first page boundary for the main example.
                let index = if fixture.id == "orbit" && index == 6 {
                    5
                } else {
                    index
                };
                let champions = ["阿狸", "卡莎", "李青", "阿狸", "金克丝", "亚索", "拉克丝"];
                let scores = [
                    [9, 2, 11],
                    [5, 7, 8],
                    [7, 3, 14],
                    [6, 1, 10],
                    [3, 6, 7],
                    [11, 4, 5],
                ];
                let mut kda = scores[index % scores.len()];
                if fixture.id == "snow" {
                    kda[1] = 0;
                }
                RawMatch {
                    id: format!("{}-{}", fixture.id, 1000 + index),
                    champion: champions[index % champions.len()],
                    mode_code: ["RANKED", "RANKED", "ARAM", "RANKED", "NORMAL", "RANKED"]
                        [index % 6],
                    result_code: if index == 14 {
                        "R"
                    } else if matches!(index % 6, 1 | 4) {
                        "L"
                    } else {
                        "W"
                    },
                    kda,
                    duration_seconds: if index == 14 {
                        180
                    } else {
                        (24 + index as u32 % 14) * 60
                    },
                    played_on: format!("2026-11-{:02}", 23 - index),
                }
            })
            .collect();
        Ok(SourcePage {
            records,
            next_cursor: (end < fixture.length).then(|| format!("{prefix}{end}")),
        })
    }
}
