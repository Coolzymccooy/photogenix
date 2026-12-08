//! Native MIDI for control surfaces (docs/studio-shell-spec.md §8). macOS WKWebView has no Web MIDI, so the desktop
//! app reads devices through `midir` and forwards raw messages to the page as `midi-message` events. The page maps
//! them with the same registry it uses for Web MIDI.

use midir::{MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

const CLIENT: &str = "PhotoGenix";

#[derive(Default)]
pub struct MidiState {
    inputs: Mutex<Vec<MidiInputConnection<()>>>,
    outputs: Mutex<HashMap<String, MidiOutputConnection>>,
}

#[derive(Clone, Serialize)]
struct MidiMessage {
    device: String,
    data: Vec<u8>,
}

/// Connects every MIDI input (and the matching outputs, for value feedback). Returns the device names.
#[tauri::command]
pub fn midi_connect(app: AppHandle, state: State<'_, MidiState>) -> Result<Vec<String>, String> {
    let probe = MidiInput::new(CLIENT).map_err(|e| format!("MIDI unavailable: {e}"))?;
    let ports = probe.ports();
    let mut connections = Vec::new();
    let mut names = Vec::new();

    for port in &ports {
        let name = probe.port_name(port).unwrap_or_else(|_| "MIDI device".to_string());
        let input = MidiInput::new(CLIENT).map_err(|e| format!("MIDI unavailable: {e}"))?;
        let emitter = app.clone();
        let device = name.clone();
        match input.connect(
            port,
            "photogenix-in",
            move |_stamp, bytes, _| {
                let _ = emitter.emit("midi-message", MidiMessage { device: device.clone(), data: bytes.to_vec() });
            },
            (),
        ) {
            Ok(conn) => {
                connections.push(conn);
                names.push(name);
            }
            Err(e) => eprintln!("[photogenix-midi] could not open input {name}: {e}"),
        }
    }

    let mut outputs = HashMap::new();
    if let Ok(probe_out) = MidiOutput::new(CLIENT) {
        for port in probe_out.ports() {
            let Ok(name) = probe_out.port_name(&port) else { continue };
            if !names.contains(&name) {
                continue;
            }
            let Ok(out) = MidiOutput::new(CLIENT) else { continue };
            match out.connect(&port, "photogenix-out") {
                Ok(conn) => {
                    outputs.insert(name, conn);
                }
                Err(e) => eprintln!("[photogenix-midi] could not open output {name}: {e}"),
            }
        }
    }

    *state.inputs.lock().map_err(|_| "MIDI state poisoned".to_string())? = connections;
    *state.outputs.lock().map_err(|_| "MIDI state poisoned".to_string())? = outputs;
    Ok(names)
}

/// Sends a raw message to a device (motorised faders, LED rings). Unknown devices are ignored.
#[tauri::command]
pub fn midi_send(device: String, data: Vec<u8>, state: State<'_, MidiState>) -> Result<(), String> {
    if !is_valid_message(&data) {
        return Err("Invalid MIDI message".to_string());
    }
    let mut outputs = state.outputs.lock().map_err(|_| "MIDI state poisoned".to_string())?;
    if let Some(conn) = outputs.get_mut(&device) {
        conn.send(&data).map_err(|e| format!("MIDI send failed: {e}"))?;
    }
    Ok(())
}

/// Only short channel messages (status byte + up to two 7-bit data bytes) may be sent from the page.
fn is_valid_message(data: &[u8]) -> bool {
    match data.split_first() {
        Some((status, rest)) => (0x80..0xF0).contains(status) && rest.len() <= 2 && rest.iter().all(|b| *b < 0x80),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::is_valid_message;

    #[test]
    fn accepts_channel_messages_only() {
        assert!(is_valid_message(&[0xB0, 16, 100]));
        assert!(is_valid_message(&[0x90, 40, 127]));
        assert!(!is_valid_message(&[]));
        assert!(!is_valid_message(&[0xF0, 1, 2, 3]));
        assert!(!is_valid_message(&[0xB0, 200, 1]));
        assert!(!is_valid_message(&[0x40, 1, 1]));
    }
}
