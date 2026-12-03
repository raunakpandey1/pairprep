//! Request rate limits.
//!
//! Each [`Limit`] is a keyed GCRA limiter (via `governor`): `burst` requests
//! may arrive at once and capacity refills evenly over `window`. Limiter state
//! lives in memory, which matches the single API instance PairPrep runs today.
//! A periodic [`Limits::retain_recent`] call drops idle keys so memory stays
//! bounded under scanning traffic.

use std::{
    hash::Hash,
    net::IpAddr,
    num::NonZeroU32,
    time::{Duration, Instant},
};

use governor::{DefaultKeyedRateLimiter, Quota, RateLimiter, clock::Clock};

use crate::interview::ApiError;

const MINUTE: Duration = Duration::from_secs(60);

pub struct Limit<K: Hash + Eq + Clone> {
    limiter: DefaultKeyedRateLimiter<K>,
    message: &'static str,
}

impl<K: Hash + Eq + Clone> Limit<K> {
    /// Allow `burst` requests per `window` for each key. `scale` multiplies the
    /// allowance and is only above 1 in local test runs.
    fn new(burst: u32, window: Duration, scale: u32, message: &'static str) -> Self {
        let burst = burst.saturating_mul(scale).max(1);
        let period = (window / burst).max(Duration::from_nanos(1));
        let quota = Quota::with_period(period)
            .expect("rate limit period is non-zero")
            .allow_burst(NonZeroU32::new(burst).expect("burst is at least one"));
        Self {
            limiter: RateLimiter::keyed(quota),
            message,
        }
    }

    /// Spend one request for `key`, or explain how long to wait.
    pub fn check(&self, key: &K) -> Result<(), ApiError> {
        self.limiter.check_key(key).map_err(|denied| {
            let wait = denied.wait_time_from(self.limiter.clock().now());
            ApiError::limited(wait, self.message)
        })
    }

    fn retain_recent(&self) {
        self.limiter.retain_recent();
        self.limiter.shrink_to_fit();
    }
}

/// Every keyed limit the API enforces. Account and ticket keys are opaque
/// identifiers that already live in server memory or the database.
pub struct Limits {
    pub any: Limit<IpAddr>,
    pub login_ip: Limit<IpAddr>,
    pub login_user: Limit<String>,
    pub signup_ip: Limit<IpAddr>,
    pub account: Limit<String>,
    pub room_create: Limit<IpAddr>,
    pub join: Limit<IpAddr>,
    pub code_lookup: Limit<IpAddr>,
    pub code_lookup_hourly: Limit<IpAddr>,
    pub control: Limit<String>,
    pub socket: Limit<IpAddr>,
}

impl Limits {
    pub fn new(scale: u32) -> Self {
        let scale = scale.max(1);
        Self {
            any: Limit::new(
                300,
                MINUTE,
                scale,
                "Too many requests. Slow down and try again.",
            ),
            login_ip: Limit::new(
                10,
                MINUTE,
                scale,
                "Too many sign-in attempts. Try again shortly.",
            ),
            login_user: Limit::new(
                5,
                15 * MINUTE,
                scale,
                "Too many sign-in attempts for this account. Try again in a few minutes.",
            ),
            signup_ip: Limit::new(
                5,
                10 * MINUTE,
                scale,
                "Too many new accounts. Try again later.",
            ),
            account: Limit::new(
                5,
                15 * MINUTE,
                scale,
                "Too many account changes. Try again in a few minutes.",
            ),
            room_create: Limit::new(
                10,
                MINUTE,
                scale,
                "Too many new rooms. Try again in a minute.",
            ),
            join: Limit::new(
                10,
                MINUTE,
                scale,
                "Too many join attempts. Try again in a minute.",
            ),
            code_lookup: Limit::new(
                20,
                MINUTE,
                scale,
                "Too many room codes tried. Try again in a minute.",
            ),
            code_lookup_hourly: Limit::new(
                60,
                60 * MINUTE,
                scale,
                "Too many room codes tried. Try again later.",
            ),
            control: Limit::new(120, MINUTE, scale, "Too many room changes. Slow down."),
            socket: Limit::new(
                30,
                MINUTE,
                scale,
                "Too many connections. Try again shortly.",
            ),
        }
    }

    pub fn retain_recent(&self) {
        self.any.retain_recent();
        self.login_ip.retain_recent();
        self.login_user.retain_recent();
        self.signup_ip.retain_recent();
        self.account.retain_recent();
        self.room_create.retain_recent();
        self.join.retain_recent();
        self.code_lookup.retain_recent();
        self.code_lookup_hourly.retain_recent();
        self.control.retain_recent();
        self.socket.retain_recent();
    }
}

/// A token bucket for messages on one WebSocket connection. Typing produces a
/// steady stream of small updates, so the budget is generous; a client that
/// floods the server past it is disconnected and must reconnect.
pub struct Budget {
    tokens: f64,
    capacity: f64,
    refill_per_second: f64,
    last: Instant,
}

impl Budget {
    pub fn new(capacity: u32, refill_per_second: u32) -> Self {
        Self {
            tokens: f64::from(capacity),
            capacity: f64::from(capacity),
            refill_per_second: f64::from(refill_per_second),
            last: Instant::now(),
        }
    }

    pub fn take(&mut self) -> bool {
        self.take_at(Instant::now())
    }

    fn take_at(&mut self, now: Instant) -> bool {
        let elapsed = now.saturating_duration_since(self.last).as_secs_f64();
        self.last = now;
        self.tokens = (self.tokens + elapsed * self.refill_per_second).min(self.capacity);
        if self.tokens < 1.0 {
            return false;
        }
        self.tokens -= 1.0;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, response::IntoResponse};
    use std::net::Ipv4Addr;

    #[test]
    fn allows_the_burst_then_rejects_with_retry_after() {
        let limit = Limit::new(3, MINUTE, 1, "Slow down.");
        let ip = IpAddr::V4(Ipv4Addr::LOCALHOST);
        for _ in 0..3 {
            assert!(limit.check(&ip).is_ok());
        }
        let response = limit.check(&ip).unwrap_err().into_response();
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        let retry: u64 = response.headers()["retry-after"]
            .to_str()
            .unwrap()
            .parse()
            .unwrap();
        assert!((1..=20).contains(&retry), "one slot refills every 20 s");
    }

    #[test]
    fn keys_are_independent() {
        let limit = Limit::new(1, MINUTE, 1, "Slow down.");
        assert!(limit.check(&"alice".to_string()).is_ok());
        assert!(limit.check(&"alice".to_string()).is_err());
        assert!(limit.check(&"bob".to_string()).is_ok());
    }

    #[test]
    fn scale_raises_the_allowance_for_local_tests() {
        let limit = Limit::new(2, MINUTE, 5, "Slow down.");
        let ip = IpAddr::V4(Ipv4Addr::LOCALHOST);
        for _ in 0..10 {
            assert!(limit.check(&ip).is_ok());
        }
        assert!(limit.check(&ip).is_err());
    }

    #[test]
    fn budget_refills_over_time() {
        let mut budget = Budget::new(2, 1);
        let start = budget.last;
        assert!(budget.take_at(start));
        assert!(budget.take_at(start));
        assert!(!budget.take_at(start));
        assert!(budget.take_at(start + Duration::from_secs(1)));
    }
}
