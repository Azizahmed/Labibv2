//! The wake plan: what Labib wrote before it went to rest (`labib/packages/hibernate`, `wakePlan.ts`), read once at
//! start and then deleted (it holds the Telegram tokens and the relay key). JSON, camelCase, version 1.

use std::path::{Path, PathBuf};

use serde::Deserialize;

pub const PLAN_VERSION: u32 = 1;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub version: u32,
    /// where the lock file (`sleeper.json`) and the wake note (`woke.json`) go: Labib's `<dataDir>/hibernate`
    pub state_dir: PathBuf,
    /// the control socket Labib finds the sleeper by (a Unix socket; its path is also in the lock file)
    pub control_socket: PathBuf,
    /// where the sleeper writes what it does (Labib's logs folder); absent: stderr
    #[serde(default)]
    pub log_file: Option<PathBuf>,
    /// how to start Labib again
    pub launch: Launch,
    /// Unix ms: wake then whatever else happens (the next routine minus a minute, a relay pass about to run out)
    #[serde(default)]
    pub wake_at: Option<u64>,
    /// why `wake_at` (for the log and the wake note)
    #[serde(default)]
    pub wake_at_reason: Option<String>,
    /// listen on Labib's own port: the first device that connects wakes it
    #[serde(default)]
    pub gateway: Option<Gateway>,
    /// long-poll Telegram (without taking the updates) for each bot that listens on this computer
    #[serde(default)]
    pub telegram: Option<Telegram>,
    /// hold Labib Connect's room on the relay: the first phone that joins wakes it
    #[serde(default)]
    pub relay: Option<Relay>,
    /// the tray icon while resting (Linux: StatusNotifierItem)
    #[serde(default)]
    pub tray: Option<TrayPlan>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Launch {
    /// the AppImage itself (`$APPIMAGE`, never its temporary mount), the installed binary, or Electron in a dev tree
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<PathBuf>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Gateway {
    pub port: u16,
    /// Labib's `settings.gateway.bind`: `all`, `tailscale` or `loopback`
    #[serde(default = "default_allow")]
    pub allow: String,
    /// `settings.gateway.allowLan`: with `tailscale`, the local network may reach it too
    #[serde(default = "yes")]
    pub allow_lan: bool,
    /// how long to keep trying to bind while Labib lets go of the port (ms)
    #[serde(default = "default_bind_wait")]
    pub bind_wait_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Telegram {
    /// `https://api.telegram.org` (a fake in tests)
    #[serde(default = "default_telegram_api")]
    pub api_base: String,
    /// getUpdates' long-poll timeout (s)
    #[serde(default = "default_poll_secs")]
    pub poll_secs: u64,
    pub bots: Vec<TelegramBot>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelegramBot {
    pub id: String,
    pub token: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Relay {
    /// `wss://relay.labib.bot` (the host socket is `<url>/host`)
    pub url: String,
    /// the computer's Ed25519 secret key (32-byte seed, base64url): it signs the relay's challenge
    pub seed: String,
    /// the relay pass from the backend (protocol connectTicket.ts), when there is one
    #[serde(default)]
    pub ticket: Option<String>,
    #[serde(default)]
    pub user_agent: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayPlan {
    pub title: String,
    pub tooltip: String,
    pub open_label: String,
    pub quit_label: String,
    /// a picture as raw ARGB32 (network byte order), `width` x `height`
    #[serde(default)]
    pub icon: Option<TrayIcon>,
    /// an icon from the theme when there is no picture
    #[serde(default)]
    pub icon_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayIcon {
    pub path: PathBuf,
    pub width: i32,
    pub height: i32,
}

fn default_allow() -> String { "tailscale".into() }
fn yes() -> bool { true }
fn default_bind_wait() -> u64 { 30_000 }
fn default_telegram_api() -> String { "https://api.telegram.org".into() }
fn default_poll_secs() -> u64 { 50 }

impl Plan {
    pub fn parse(text: &str) -> Result<Plan, String> {
        let p: Plan = serde_json::from_str(text).map_err(|e| format!("the wake plan doesn't read: {e}"))?;
        if p.version != PLAN_VERSION {
            return Err(format!("the wake plan is version {}, this sleeper reads {PLAN_VERSION}", p.version));
        }
        if p.launch.command.is_empty() {
            return Err("the wake plan says nothing to start".into());
        }
        Ok(p)
    }

    pub fn read(path: &Path) -> Result<Plan, String> {
        let text = std::fs::read_to_string(path).map_err(|e| format!("can't read the wake plan {}: {e}", path.display()))?;
        Plan::parse(&text)
    }

    pub fn lock_file(&self) -> PathBuf { self.state_dir.join("sleeper.json") }
    pub fn woke_file(&self) -> PathBuf { self.state_dir.join("woke.json") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_small_plan_with_defaults() {
        let p = Plan::parse(r#"{"version":1,"stateDir":"/s","controlSocket":"/s/c.sock","launch":{"command":"/bin/true"},"gateway":{"port":7890},"telegram":{"bots":[{"id":"tg","token":"1:x"}]}}"#).unwrap();
        let g = p.gateway.unwrap();
        assert_eq!((g.port, g.allow.as_str(), g.allow_lan), (7890, "tailscale", true));
        let t = p.telegram.unwrap();
        assert_eq!(t.api_base, "https://api.telegram.org");
        assert_eq!(t.poll_secs, 50);
        assert!(p.wake_at.is_none() && p.relay.is_none());
    }

    #[test]
    fn refuses_another_version() {
        assert!(Plan::parse(r#"{"version":2,"stateDir":"/s","controlSocket":"/c","launch":{"command":"x"}}"#).is_err());
    }
}
