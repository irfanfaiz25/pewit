//! What a recording's file says about itself: read without a decoder, and freed of when and with what it was made. Pure.
//!
//! An MP4 is a row of boxes: four bytes of length, four of name, and what is in it, which may be boxes again. Everything here is
//! checked against the bytes that are there, because a file of an import can hold anything.

use super::{MAX_BYTES, MAX_MS, SLACK_MS};

/// What a file holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Movie {
    pub ms: u32,
}

/// Where the name and the inside of a box are.
struct Found {
    name: [u8; 4],
    named: usize,
    from: usize,
    to: usize,
}

fn number(bytes: &[u8], at: usize, size: usize) -> Option<u64> {
    let slice = bytes.get(at..at.checked_add(size)?)?;
    Some(
        slice
            .iter()
            .fold(0, |sum, byte| sum << 8 | u64::from(*byte)),
    )
}

/// The boxes between two places. `None` when one of them does not fit.
fn boxes(bytes: &[u8], mut at: usize, to: usize) -> Option<Vec<Found>> {
    let mut found = Vec::new();
    while at < to {
        let name = bytes.get(at + 4..at + 8)?.try_into().ok()?;
        let (head, length) = match number(bytes, at, 4)? {
            // As long as what is left.
            0 => (8, to - at),
            1 => (16, usize::try_from(number(bytes, at + 8, 8)?).ok()?),
            length => (8, usize::try_from(length).ok()?),
        };
        let end = at.checked_add(length)?;
        if length < head || end > to {
            return None;
        }
        found.push(Found {
            name,
            named: at + 4,
            from: at + head,
            to: end,
        });
        at = end;
    }
    Some(found)
}

/// The boxes at a path, as `["trak", "mdia"]`, inside `from..to`.
fn at_path(bytes: &[u8], from: usize, to: usize, path: &[&[u8; 4]]) -> Option<Vec<Found>> {
    let [name, rest @ ..] = path else {
        return Some(Vec::new());
    };
    let mut found = Vec::new();
    for one in boxes(bytes, from, to)? {
        if one.name != **name {
            continue;
        }
        if rest.is_empty() {
            found.push(one);
        } else {
            found.extend(at_path(bytes, one.from, one.to, rest)?);
        }
    }
    Some(found)
}

/// Where the times of a header box are, and its unit and length after them: these are wider in version 1.
fn header(bytes: &[u8], one: &Found) -> Option<(usize, usize)> {
    let wide = *bytes.get(one.from)? == 1;
    let times = if wide { 16 } else { 8 };
    let from = one.from + 4;
    (from + times <= one.to).then_some((from, times))
}

/// Reads a file. `None` unless it is what Pewit makes: one H.264 picture track, no sound, not too long and not too large.
pub fn read(bytes: &[u8]) -> Option<Movie> {
    if bytes.len() > MAX_BYTES || bytes.get(4..8) != Some(b"ftyp") {
        return None;
    }
    let find = |path: &[&[u8; 4]]| at_path(bytes, 0, bytes.len(), path);
    let [head] = find(&[b"moov", b"mvhd"])?.try_into().ok()?;
    let (from, times) = header(bytes, &head)?;
    let unit = number(bytes, from + times, 4)?;
    let length = number(bytes, from + times + 4, times / 2)?;
    let ms = length.checked_mul(1000)?.checked_div(unit)?;
    let ms = u32::try_from(ms).ok()?;
    // One track, for pictures. A second one would be sound, or something nobody saw.
    let [handler] = find(&[b"moov", b"trak", b"mdia", b"hdlr"])?
        .try_into()
        .ok()?;
    let is_picture = bytes.get(handler.from + 8..handler.from + 12) == Some(b"vide");
    let [formats] = find(&[b"moov", b"trak", b"mdia", b"minf", b"stbl", b"stsd"])?
        .try_into()
        .ok()?;
    let is_h264 = bytes.get(formats.from + 12..formats.from + 16) == Some(b"avc1");
    (is_picture && is_h264 && ms > 0 && ms <= MAX_MS + SLACK_MS).then_some(Movie { ms })
}

/// Takes out when the file was made, and anything written about it. Its length stays, so nothing in it moves. False when it
/// cannot be read, and then nothing should be done with it.
pub fn forget_origin(bytes: &mut [u8]) -> bool {
    let to = bytes.len();
    let found = |bytes: &[u8]| -> Option<(Vec<Found>, Vec<Found>)> {
        let mut heads = at_path(bytes, 0, to, &[b"moov", b"mvhd"])?;
        heads.extend(at_path(bytes, 0, to, &[b"moov", b"trak", b"tkhd"])?);
        heads.extend(at_path(
            bytes,
            0,
            to,
            &[b"moov", b"trak", b"mdia", b"mdhd"],
        )?);
        let mut notes = Vec::new();
        for name in [b"udta", b"meta"] {
            notes.extend(at_path(bytes, 0, to, &[name])?);
            notes.extend(at_path(bytes, 0, to, &[b"moov", name])?);
            notes.extend(at_path(bytes, 0, to, &[b"moov", b"trak", name])?);
        }
        Some((heads, notes))
    };
    let Some((heads, notes)) = found(bytes) else {
        return false;
    };
    for head in heads {
        let Some((from, times)) = header(bytes, &head) else {
            return false;
        };
        bytes[from..from + times].fill(0);
    }
    for note in notes {
        bytes[note.named..note.named + 4].copy_from_slice(b"free");
        bytes[note.from..note.to].fill(0);
    }
    true
}

#[cfg(test)]
pub mod testing {
    fn one(name: &[u8; 4], inside: &[u8]) -> Vec<u8> {
        let mut made = u32::try_from(inside.len() + 8)
            .unwrap()
            .to_be_bytes()
            .to_vec();
        made.extend(name);
        made.extend(inside);
        made
    }

    /// The boxes of a small file of `ms`, with a time and a note in it. No decoder would show it.
    pub fn movie(ms: u32, kind: &[u8; 4], format: &[u8; 4]) -> Vec<u8> {
        let head = |rest: &[u32]| -> Vec<u8> {
            let words = [&[0, 7, 7][..], rest].concat();
            words.iter().flat_map(|word| word.to_be_bytes()).collect()
        };
        let handler = [&[0; 8][..], kind, &[0; 12]].concat();
        let formats = one(
            b"stsd",
            &[&[0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 9][..], format].concat(),
        );
        let media = [
            one(b"mdhd", &head(&[1000, ms])),
            one(b"hdlr", &handler),
            one(b"minf", &one(b"stbl", &formats)),
        ]
        .concat();
        let track = [one(b"tkhd", &head(&[1, 0, ms])), one(b"mdia", &media)].concat();
        let all = [
            one(b"mvhd", &head(&[1000, ms])),
            one(b"trak", &track),
            one(b"udta", b"made on a Mac"),
        ]
        .concat();
        [
            one(b"ftyp", b"mp42"),
            one(b"mdat", &[9; 64]),
            one(b"moov", &all),
        ]
        .concat()
    }
}

#[cfg(test)]
mod tests {
    use super::testing::movie;
    use super::*;

    #[test]
    fn only_a_silent_h264_recording_of_the_right_length_is_one() {
        let ms = |bytes: &[u8]| read(bytes).map(|movie| movie.ms);
        assert_eq!(ms(&movie(12_000, b"vide", b"avc1")), Some(12_000));
        for none in [
            movie(0, b"vide", b"avc1"),
            movie(31_001, b"vide", b"avc1"),
            movie(12_000, b"soun", b"avc1"),
            movie(12_000, b"vide", b"hvc1"),
            b"<html>".to_vec(),
            Vec::new(),
        ] {
            assert_eq!(ms(&none), None);
        }
    }

    #[test]
    fn a_damaged_file_is_none_and_never_a_crash() {
        let whole = movie(12_000, b"vide", b"avc1");
        for end in 0..whole.len() {
            let _ = read(&whole[..end]);
            forget_origin(&mut whole[..end].to_vec());
        }
        for at in 0..whole.len() {
            for value in [0, 1, 0x7f, 0xff] {
                let mut broken = whole.clone();
                broken[at] = value;
                let _ = read(&broken);
                forget_origin(&mut broken);
            }
        }
    }

    #[test]
    fn when_and_with_what_it_was_made_is_gone() {
        let mut bytes = movie(12_000, b"vide", b"avc1");
        let before = bytes.len();
        assert!(forget_origin(&mut bytes));
        assert_eq!(bytes.len(), before);
        assert_eq!(read(&bytes), Some(Movie { ms: 12_000 }));
        let has = |part: &[u8]| bytes.windows(part.len()).any(|one| one == part);
        assert!(!has(b"made on") && !has(&[0, 0, 0, 7, 0, 0, 0, 7]));
    }

    #[test]
    fn a_note_whose_length_is_written_wide_leaves_the_file_whole() {
        let mut bytes = movie(12_000, b"vide", b"avc1");
        bytes.extend([0, 0, 0, 1]);
        bytes.extend(b"udta");
        bytes.extend(21_u64.to_be_bytes());
        bytes.extend(b"a Mac");
        assert!(forget_origin(&mut bytes));
        assert_eq!(read(&bytes), Some(Movie { ms: 12_000 }));
        assert!(bytes.ends_with(&[0; 5]) && !bytes.windows(4).any(|one| one == b"udta"));
    }
}
