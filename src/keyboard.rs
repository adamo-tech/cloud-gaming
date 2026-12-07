use std::collections::HashSet;
use std::str::FromStr;
use std::sync::{Arc, Mutex};

use adamo::{ControlMessage, Robot};
use keycode::{KeyMap, KeyMapping, KeyMappingCode};

use crate::emulator::Emulator;
use crate::players::{Players, ReleaseInput};

pub fn forward_keyboard(
    robot: &Robot,
    emulator: Arc<Emulator>,
    players: Arc<Players>,
) -> adamo::Result<ReleaseInput> {
    let pressed_keys = Arc::new(Mutex::new(HashSet::new()));
    let held_keys = pressed_keys.clone();
    let release_emulator = emulator.clone();
    robot.on_control("json/keyboard/*", move |sample| {
        let ControlMessage::Keyboard(keyboard) = sample.message else {
            return;
        };
        let Some(key) = evdev_key(&keyboard.code) else {
            return;
        };
        let Some(_active) = players.lock_if_active(&sample.channel) else {
            return;
        };
        let mut pressed_keys = pressed_keys.lock().unwrap();
        let is_changed = if keyboard.is_down() {
            pressed_keys.insert(key)
        } else {
            pressed_keys.remove(&key)
        };
        if is_changed {
            emulator.press_key(key, keyboard.is_down());
        }
    })?;
    Ok(Box::new(move || {
        for key in held_keys.lock().unwrap().drain() {
            release_emulator.press_key(key, false);
        }
    }))
}

fn evdev_key(code: &str) -> Option<u32> {
    let code = KeyMappingCode::from_str(code).ok()?;
    let key = KeyMap::from_key_mapping(KeyMapping::Code(Some(code))).ok()?;
    Some(u32::from(key.evdev))
}
