//! A month of a year, the piece the source answers with.

use crate::domain::civil::{self, Date};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Month {
    pub year: i16,
    /// 1 to 12.
    pub month: i8,
}

impl Month {
    pub fn of(date: Date) -> Self {
        Self {
            year: date.year(),
            month: date.month(),
        }
    }

    /// The twelve months of a year.
    pub fn all_of(year: i16) -> impl DoubleEndedIterator<Item = Self> {
        (1..=12).map(move |month| Self { year, month })
    }

    pub fn next(self) -> Self {
        if self.month >= 12 {
            Self {
                year: self.year.saturating_add(1),
                month: 1,
            }
        } else {
            Self {
                year: self.year,
                month: self.month + 1,
            }
        }
    }

    /// Every date of the month, in order.
    pub fn dates(self) -> impl Iterator<Item = Date> {
        (1..=31).filter_map(move |day| {
            civil::date(i32::from(self.year), u32::try_from(self.month).ok()?, day)
        })
    }

    /// `YYYY-MM`, as the source and the database write it.
    pub fn text(self) -> String {
        format!("{:04}-{:02}", self.year, self.month)
    }

    pub fn parse(text: &str) -> Option<Self> {
        civil::parse_date(&format!("{text}-01")).map(Self::of)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_year_ends_in_the_next_one() {
        let december = Month {
            year: 2026,
            month: 12,
        };
        assert_eq!(december.next().text(), "2027-01");
        assert_eq!(Month::parse("2026-12"), Some(december));
        assert_eq!(Month::parse("2026-13"), None);
    }

    #[test]
    fn a_month_has_the_days_the_calendar_gives_it() {
        let days = |text: &str| Month::parse(text).unwrap().dates().count();
        assert_eq!(days("2026-12"), 31);
        assert_eq!(days("2027-02"), 28);
        assert_eq!(days("2028-02"), 29);
        assert_eq!(
            Month::all_of(2028)
                .map(|month| month.dates().count())
                .sum::<usize>(),
            366
        );
    }
}
