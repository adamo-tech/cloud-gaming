use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use adamo::{ControlMessage, PublisherOptions, Robot};

const PLAYER_TIMEOUT: Duration = Duration::from_secs(10);

pub type ReleaseInput = Box<dyn Fn() + Send + Sync>;

pub struct ActivePlayer {
    id: String,
    last_heartbeat: Instant,
}

#[derive(Default)]
pub struct Players {
    active: Mutex<Option<ActivePlayer>>,
}

impl Players {
    pub fn lock_if_active(&self, channel: &str) -> Option<MutexGuard<'_, Option<ActivePlayer>>> {
        let active = self.active.lock().unwrap();
        let is_active = active
            .as_ref()
            .is_some_and(|player| player.id == player_id(channel));
        is_active.then_some(active)
    }
}

pub fn arbitrate_players(
    robot: &Robot,
    name: &str,
    max_width: u32,
    max_height: u32,
    players: Arc<Players>,
    release_inputs: Vec<ReleaseInput>,
) -> adamo::Result<Receiver<(u32, u32)>> {
    let options = PublisherOptions {
        reliable: true,
        compression: false,
        ..PublisherOptions::default()
    };
    let publisher = robot.publisher(&format!("{name}/feedback/player"), options)?;
    let (display_sender, displays) = mpsc::channel();
    robot.on_control("json/player/*", move |sample| {
        let ControlMessage::Raw(heartbeat) = sample.message else {
            return;
        };
        let id = player_id(&sample.channel);
        let width = heartbeat["width"].as_f64().unwrap();
        let height = heartbeat["height"].as_f64().unwrap();
        let mut active = players.active.lock().unwrap();
        let is_active = active.as_ref().is_some_and(|player| player.id == id);
        let is_free = active
            .as_ref()
            .is_none_or(|player| player.last_heartbeat.elapsed() > PLAYER_TIMEOUT);
        if !is_active && (is_free || heartbeat["takeover"] == true) {
            for release_input in &release_inputs {
                release_input();
            }
        }
        if is_active || is_free || heartbeat["takeover"] == true {
            *active = Some(ActivePlayer {
                id: id.to_owned(),
                last_heartbeat: Instant::now(),
            });
            let scale = (f64::from(max_width) / width)
                .min(f64::from(max_height) / height)
                .min(1.0);
            let even = |size: f64| (size * scale) as u32 & !1;
            let _ = display_sender.send((even(width), even(height)));
        }
        let active_id = &active.as_ref().unwrap().id;
        let _ = publisher.put(active_id.as_bytes());
    })?;
    Ok(displays)
}

fn player_id(channel: &str) -> &str {
    channel.rsplit('/').next().unwrap()
}
