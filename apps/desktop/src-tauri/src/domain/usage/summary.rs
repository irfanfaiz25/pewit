//! The numbers the Usage views show (Phase 17B): sums over stored buckets, grouped, plus the rolling windows
//! against the budgets the person set. Pure: the service reads the buckets and passes them in.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::limits::ClaudeLimits;
use super::state::AgentState;
use super::{BUCKET_MS, BucketKey, Counters, Provider};

pub const FIVE_HOURS_MS: i64 = 5 * 60 * 60 * 1000;
pub const SEVEN_DAYS_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// A total for one provider, model or folder.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageGroup {
    pub name: String,
    /// Set for a provider group.
    pub provider: Option<Provider>,
    pub counts: Counters,
    /// What a budget counts of these (input, output, cache writes).
    #[ts(type = "number")]
    pub budget_tokens: i64,
}

/// A total for one local day.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageDay {
    /// `YYYY-MM-DD`, the person's local day.
    pub day: String,
    pub counts: Counters,
    #[ts(type = "number")]
    pub budget_tokens: i64,
}

/// A rolling window against a budget the person set.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageWindow {
    /// Tokens the person allows in this window; 0 means no budget was set.
    #[ts(type = "number")]
    pub budget: i64,
    #[ts(type = "number")]
    pub used: i64,
    /// When the oldest usage in the window leaves it (so room frees up); none when the window is empty.
    #[ts(type = "number | null")]
    pub frees_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageSummary {
    #[ts(type = "number")]
    pub from: i64,
    #[ts(type = "number")]
    pub to: i64,
    pub total: Counters,
    #[ts(type = "number")]
    pub budget_tokens: i64,
    /// Share of the prompt served from the cache: reads / (reads + writes + fresh input). None without input.
    pub cache_hit_ratio: Option<f64>,
    pub by_provider: Vec<UsageGroup>,
    pub by_model: Vec<UsageGroup>,
    pub by_folder: Vec<UsageGroup>,
    pub by_day: Vec<UsageDay>,
    pub five_hour: UsageWindow,
    pub seven_day: UsageWindow,
    /// What Claude Code itself reports about the plan's limits, when the person linked it (D-120).
    pub limits: Option<ClaudeLimits>,
    /// The same for each log folder the person added (D-123): each one is its own Claude account.
    pub source_limits: Vec<SourceLimits>,
    /// Codex's plan windows (D-126): `fiveHour` holds Codex's primary window and `sevenDay` its secondary; each
    /// says its own length in `windowMinutes`. `None` when Codex reported none (a free plan writes none).
    pub codex_limits: Option<ClaudeLimits>,
}

/// What Claude Code last reported for one added log folder; `None` until it has said something there.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SourceLimits {
    pub source: String,
    pub limits: Option<ClaudeLimits>,
}

/// What the person set: tokens per window, 0 for none.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageBudgets {
    #[ts(type = "number")]
    pub five_hour: i64,
    #[ts(type = "number")]
    pub seven_day: i64,
}

/// One agent session, as the views show it. Names and numbers only.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageSessionView {
    pub provider: Provider,
    pub session_id: String,
    pub folder: String,
    pub model: String,
    pub client: String,
    pub client_version: String,
    #[ts(type = "number")]
    pub first_at: i64,
    #[ts(type = "number")]
    pub last_at: i64,
    /// How the last message ended: `end_turn`, `tool_use` or `other`; empty when unknown.
    pub last_stop: String,
    /// Codex only: a task has started and not finished.
    pub open_turn: bool,
    /// What the session is doing now (17C).
    pub state: AgentState,
    pub counts: Counters,
    #[ts(type = "number")]
    pub budget_tokens: i64,
    /// What the log itself reported (Claude Code), never computed here; none when the log has none (D-117).
    pub reported_cost_usd: Option<f64>,
    #[ts(type = "number | null")]
    pub lines_added: Option<i64>,
    #[ts(type = "number | null")]
    pub lines_removed: Option<i64>,
    #[ts(type = "number | null")]
    pub api_ms: Option<i64>,
    #[ts(type = "number | null")]
    pub tool_ms: Option<i64>,
    /// The name of the extra log folder the session was found in; empty for the usual place (D-122).
    pub source: String,
}

/// What the reader has done, for the settings line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageStatus {
    pub enabled: bool,
    #[ts(type = "number")]
    pub buckets: i64,
    #[ts(type = "number")]
    pub sessions: i64,
    #[ts(type = "number")]
    pub files: i64,
    #[ts(type = "number | null")]
    pub last_read_at: Option<i64>,
    /// The last pass met logs macOS would not let the app open.
    pub denied: bool,
    /// A pass is running now.
    pub reading: bool,
}

pub type Row = (BucketKey, Counters);

fn groups(map: BTreeMap<String, (Option<Provider>, Counters)>) -> Vec<UsageGroup> {
    let mut list: Vec<UsageGroup> = map
        .into_iter()
        .map(|(name, (provider, counts))| UsageGroup {
            name,
            provider,
            budget_tokens: counts.budget_tokens(),
            counts,
        })
        .collect();
    list.sort_by(|a, b| {
        b.budget_tokens
            .cmp(&a.budget_tokens)
            .then(b.counts.messages.cmp(&a.counts.messages))
            .then(a.name.cmp(&b.name))
    });
    list
}

fn window(rows: &[Row], now: i64, length: i64, budget: i64) -> UsageWindow {
    let start = now - length;
    let mut used = 0;
    let mut oldest: Option<i64> = None;
    for (key, counts) in rows {
        // A bucket counts while any of it is inside the window.
        if key.bucket + BUCKET_MS > start && key.bucket <= now {
            let tokens = counts.budget_tokens();
            used += tokens;
            if tokens > 0 {
                oldest = Some(oldest.map_or(key.bucket, |o| o.min(key.bucket)));
            }
        }
    }
    UsageWindow {
        budget: budget.max(0),
        used,
        frees_at: oldest.map(|at| at + BUCKET_MS + length),
    }
}

/// Sums `range` (what the page shows) and measures the rolling windows on `recent` (the last seven days).
/// `day_of` names the local day of a moment.
pub fn summarize(
    range: &[Row],
    recent: &[Row],
    (from, to): (i64, i64),
    now: i64,
    budgets: UsageBudgets,
    limits: Option<ClaudeLimits>,
    day_of: impl Fn(i64) -> String,
) -> UsageSummary {
    let mut total = Counters::default();
    let mut providers: BTreeMap<String, (Option<Provider>, Counters)> = BTreeMap::new();
    let mut models: BTreeMap<String, (Option<Provider>, Counters)> = BTreeMap::new();
    let mut folders: BTreeMap<String, (Option<Provider>, Counters)> = BTreeMap::new();
    let mut days: BTreeMap<String, Counters> = BTreeMap::new();
    for (key, counts) in range {
        total.add(counts);
        providers
            .entry(key.provider.as_str().to_owned())
            .or_insert((Some(key.provider), Counters::default()))
            .1
            .add(counts);
        let model = if key.model.is_empty() {
            "unknown"
        } else {
            &key.model
        };
        models
            .entry(model.to_owned())
            .or_insert((Some(key.provider), Counters::default()))
            .1
            .add(counts);
        folders
            .entry(key.folder.clone())
            .or_insert((None, Counters::default()))
            .1
            .add(counts);
        days.entry(day_of(key.bucket)).or_default().add(counts);
    }
    let prompt = total.input_tokens + total.cache_read_tokens + total.cache_write_tokens;
    UsageSummary {
        from,
        to,
        budget_tokens: total.budget_tokens(),
        cache_hit_ratio: (prompt > 0).then_some(total.cache_read_tokens as f64 / prompt as f64),
        total,
        by_provider: groups(providers),
        by_model: groups(models),
        by_folder: groups(folders),
        by_day: days
            .into_iter()
            .map(|(day, counts)| UsageDay {
                day,
                budget_tokens: counts.budget_tokens(),
                counts,
            })
            .collect(),
        five_hour: window(recent, now, FIVE_HOURS_MS, budgets.five_hour),
        seven_day: window(recent, now, SEVEN_DAYS_MS, budgets.seven_day),
        limits,
        source_limits: Vec::new(),
        codex_limits: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(bucket: i64, provider: Provider, model: &str, folder: &str) -> BucketKey {
        BucketKey {
            bucket,
            provider,
            model: model.to_owned(),
            folder: folder.to_owned(),
        }
    }

    fn counts(input: i64, output: i64, read: i64) -> Counters {
        Counters {
            messages: 1,
            input_tokens: input,
            output_tokens: output,
            cache_read_tokens: read,
            ..Counters::default()
        }
    }

    const HOUR: i64 = 60 * 60 * 1000;

    #[test]
    fn totals_group_by_provider_model_folder_and_day_largest_first() {
        let rows = vec![
            (key(0, Provider::Claude, "opus", "a"), counts(10, 90, 1000)),
            (
                key(BUCKET_MS, Provider::Claude, "sonnet", "b"),
                counts(1, 1, 0),
            ),
            (key(30 * HOUR, Provider::Codex, "", "a"), counts(0, 5, 0)),
        ];
        let s = summarize(
            &rows,
            &rows,
            (0, 40 * HOUR),
            40 * HOUR,
            UsageBudgets::default(),
            None,
            |at| format!("day-{}", at / (24 * HOUR)),
        );
        assert_eq!(s.total.messages, 3);
        assert_eq!(s.budget_tokens, 107);
        assert_eq!(s.by_provider[0].name, "claude");
        assert_eq!(s.by_model[0].name, "opus");
        assert_eq!(s.by_model[1].name, "unknown");
        assert_eq!(s.by_folder[0].name, "a");
        assert_eq!(s.by_folder[0].budget_tokens, 105);
        assert_eq!(s.by_day.len(), 2);
        assert_eq!(s.by_day[0].day, "day-0");
    }

    #[test]
    fn the_cache_hit_ratio_is_reads_over_the_whole_prompt() {
        let rows = vec![(key(0, Provider::Claude, "m", "a"), counts(100, 0, 300))];
        let s = summarize(
            &rows,
            &rows,
            (0, 1),
            1,
            UsageBudgets::default(),
            None,
            |_| String::new(),
        );
        assert_eq!(s.cache_hit_ratio, Some(0.75));
        let none = summarize(&[], &[], (0, 1), 1, UsageBudgets::default(), None, |_| {
            String::new()
        });
        assert_eq!(none.cache_hit_ratio, None);
    }

    #[test]
    fn a_window_counts_what_is_inside_it_and_says_when_room_frees_up() {
        let now = 10 * HOUR;
        let rows = vec![
            (
                key(now - 6 * HOUR, Provider::Claude, "m", "a"),
                counts(0, 500, 0),
            ),
            (
                key(now - 4 * HOUR, Provider::Claude, "m", "a"),
                counts(0, 100, 0),
            ),
            (
                key(now - HOUR, Provider::Claude, "m", "a"),
                counts(0, 50, 0),
            ),
        ];
        let budgets = UsageBudgets {
            five_hour: 1000,
            seven_day: 0,
        };
        let s = summarize(&rows, &rows, (0, now), now, budgets, None, |_| {
            String::new()
        });
        assert_eq!(s.five_hour.used, 150);
        assert_eq!(s.five_hour.budget, 1000);
        assert_eq!(
            s.five_hour.frees_at,
            Some(now - 4 * HOUR + BUCKET_MS + FIVE_HOURS_MS)
        );
        assert_eq!(s.seven_day.used, 650);
        assert_eq!(s.seven_day.budget, 0);
    }

    #[test]
    fn an_empty_window_frees_nothing() {
        let s = summarize(&[], &[], (0, 1), 1, UsageBudgets::default(), None, |_| {
            String::new()
        });
        assert_eq!(s.five_hour.frees_at, None);
        assert_eq!(s.five_hour.used, 0);
    }
}
