// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The egress's log: one line per held connection (time, group, rule, level,
//! how it ended, how long it took), a minute's count of what passed, and the
//! link to the core. Never a host of a passing connection, a path, a query, a
//! header or a body (§5): callers pass only fixed words, rule ids and groups.

use std::time::{SystemTime, UNIX_EPOCH};

/// `2026-12-04T19:40:47Z`
pub fn now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let (days, rest) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // civil from days (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

pub fn line(text: &str) {
    eprintln!("{} {text}", now());
}

#[cfg(test)]
mod tests {
    #[test]
    fn times_read_as_utc() {
        let t = super::now();
        assert_eq!(t.len(), 20);
        assert!(t.starts_with("20") && t.ends_with('Z') && &t[10..11] == "T");
    }
}
