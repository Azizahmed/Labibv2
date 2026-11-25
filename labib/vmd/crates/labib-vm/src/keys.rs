// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Keys as X keysyms: a combination as an agent writes it (`ctrl+l`,
//! `Return`, `ctrl+alt+t`) and text typed character by character.

/// A combination: the modifiers held, then the key.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Combo {
    pub modifiers: Vec<u32>,
    pub key: u32,
}

const NAMED: &[(&str, u32)] = &[
    ("return", 0xff0d),
    ("enter", 0xff0d),
    ("escape", 0xff1b),
    ("esc", 0xff1b),
    ("tab", 0xff09),
    ("backspace", 0xff08),
    ("delete", 0xffff),
    ("del", 0xffff),
    ("insert", 0xff63),
    ("home", 0xff50),
    ("end", 0xff57),
    ("left", 0xff51),
    ("up", 0xff52),
    ("right", 0xff53),
    ("down", 0xff54),
    ("pageup", 0xff55),
    ("page_up", 0xff55),
    ("pagedown", 0xff56),
    ("page_down", 0xff56),
    ("space", 0x0020),
    ("menu", 0xff67),
    ("print", 0xff61),
];

const MODIFIERS: &[(&str, u32)] = &[
    ("ctrl", 0xffe3),
    ("control", 0xffe3),
    ("shift", 0xffe1),
    ("alt", 0xffe9),
    ("super", 0xffeb),
    ("win", 0xffeb),
    ("meta", 0xffeb),
];

/// The keysym of one character.
pub fn char_keysym(c: char) -> u32 {
    match c {
        '\n' => 0xff0d,
        '\t' => 0xff09,
        ' '..='~' => c as u32,
        '\u{a0}'..='\u{ff}' => c as u32,
        _ => 0x0100_0000 | c as u32,
    }
}

/// Reads a combination; `None` when a part is not a key Labib knows.
pub fn combo(text: &str) -> Option<Combo> {
    let parts: Vec<&str> = text.split('+').collect();
    // `ctrl++` means ctrl and plus.
    let (mods, key) = if text.ends_with("++") {
        (&parts[..parts.len() - 2], "+")
    } else {
        let (key, mods) = parts.split_last()?;
        (mods, *key)
    };
    let mut modifiers = Vec::new();
    for m in mods {
        let m = m.trim().to_ascii_lowercase();
        let sym = MODIFIERS.iter().find(|(n, _)| *n == m)?.1;
        if !modifiers.contains(&sym) {
            modifiers.push(sym);
        }
    }
    let lower = key.trim().to_ascii_lowercase();
    let key = if let Some((_, sym)) = NAMED.iter().find(|(n, _)| *n == lower) {
        *sym
    } else if let Some(n) = lower.strip_prefix('f').and_then(|n| n.parse::<u32>().ok()) {
        if !(1..=24).contains(&n) {
            return None;
        }
        0xffbe + n - 1
    } else if let Some((_, sym)) = MODIFIERS.iter().find(|(n, _)| *n == lower) {
        *sym
    } else {
        let mut chars = key.chars();
        let c = chars.next()?;
        if chars.next().is_some() || c.is_control() {
            return None;
        }
        // With modifiers, a letter is the key itself (ctrl+L is ctrl+l).
        let c = if modifiers.is_empty() {
            c
        } else {
            c.to_ascii_lowercase()
        };
        char_keysym(c)
    };
    Some(Combo { modifiers, key })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combinations_are_read() {
        assert_eq!(
            combo("ctrl+l"),
            Some(Combo {
                modifiers: vec![0xffe3],
                key: 'l' as u32
            })
        );
        assert_eq!(combo("Return").unwrap().key, 0xff0d);
        assert_eq!(combo("ctrl+alt+t").unwrap().modifiers, vec![0xffe3, 0xffe9]);
        assert_eq!(combo("ctrl+L").unwrap().key, 'l' as u32);
        assert_eq!(combo("F5").unwrap().key, 0xffc2);
        assert_eq!(combo("ctrl++").unwrap().key, '+' as u32);
        assert_eq!(combo("super").unwrap().key, 0xffeb);
        assert_eq!(combo("A").unwrap().key, 'A' as u32);
        for bad in ["", "ctrl+", "hyper+x", "F99", "ab", "ctrl+\u{7}"] {
            assert_eq!(combo(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn characters_have_keysyms() {
        assert_eq!(char_keysym('a'), 0x61);
        assert_eq!(char_keysym('é'), 0xe9);
        assert_eq!(char_keysym('ب'), 0x0100_0628);
        assert_eq!(char_keysym('\n'), 0xff0d);
    }
}
