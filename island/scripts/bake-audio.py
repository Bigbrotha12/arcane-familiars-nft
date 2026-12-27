#!/usr/bin/env python3
"""Bake all music, SFX and ambience for Skybound Meadow.

Composes note data in Python, writes MIDI with a small writer, renders through
FluidSynth + FluidR3_GM.sf2, then ffmpeg (reverb, EQ, loudness, OGG Vorbis q5).
Everything is original; the soundfont is MIT licensed (see docs/AUDIO.md).
"""
import json
import math
import os
import random
import re
import shutil
import struct
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "audio"
CACHE = ROOT / ".cache" / "audio"
SF = "/usr/share/soundfonts/FluidR3_GM.sf2"
SR = 44100
PPQ = 480
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FLUIDSYNTH = shutil.which("fluidsynth") or "fluidsynth"

# ---------------------------------------------------------------------------
# Note / MIDI helpers
# ---------------------------------------------------------------------------
_PC = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5,
    "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10,
    "B": 11,
}


def m(name):
    """Note name (e.g. 'F#4') to MIDI number."""
    if isinstance(name, (int, np.integer)):
        return int(name)
    octave = int(name[-1])
    return 12 * (octave + 1) + _PC[name[:-1]]


def vlq(n):
    n = max(0, int(n))
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.append((n & 0x7F) | 0x80)
        n >>= 7
    return bytes(reversed(out))


class Track:
    def __init__(self, channel, program, name, pan=64, vol=100, drum=False,
                 timing_ms=7.0, vel_jitter=6, reverb=0):
        self.channel = channel
        self.program = program
        self.name = name
        self.pan = pan
        self.vol = vol
        self.drum = drum
        self.timing_ms = timing_ms
        self.vel_jitter = vel_jitter
        self.reverb = reverb
        self.notes = []
        self.ccs = []

    def note(self, beat, dur, pitch, vel=80):
        if isinstance(pitch, str):
            pitch = m(pitch)
        if dur <= 0:
            return
        self.notes.append((float(beat), float(dur), int(pitch), int(vel)))

    def chord(self, beat, dur, pitches, vel=80, spread=0.0):
        for i, p in enumerate(pitches):
            self.note(beat + i * spread, dur, p, vel)

    def cc(self, beat, num, val):
        self.ccs.append((float(beat), int(num), max(0, min(127, int(round(val))))))

    def swell(self, beat, dur, base=70, peak=100, end=75, vibrato=0):
        self.cc(beat, 11, base)
        self.cc(beat + dur * 0.45, 11, peak)
        self.cc(beat + dur * 0.98, 11, end)
        if vibrato:
            self.cc(beat, 1, 0)
            self.cc(beat + dur * 0.5, 1, vibrato)
            self.cc(beat + dur * 0.98, 1, max(0, vibrato // 2))


class Song:
    def __init__(self, name, bpm, beats_per_bar, bars, seed=1):
        self.name = name
        self.bpm = bpm
        self.beats_per_bar = beats_per_bar
        self.bars = bars
        self.loop_beats = bars * beats_per_bar
        self.seed = seed
        self.tracks = []
        self.tempo_us = int(round(60_000_000 / bpm))

    def track(self, channel, program, name, pan=64, vol=100, drum=False,
              timing_ms=7.0, vel_jitter=6):
        t = Track(channel, program, name, pan, vol, drum, timing_ms, vel_jitter)
        self.tracks.append(t)
        return t

    def loop_seconds(self):
        return self.loop_beats * self.tempo_us / 1e6

    def write_midi(self, path, passes=1, tail_beats=4, humanize=True):
        total_beats = passes * self.loop_beats + tail_beats
        end_tick = int(round(total_beats * PPQ))
        chunks = []

        # tempo / meta track
        ev = []
        ev.append((0, 0, b"\xff\x03" + vlq(len(self.name)) + self.name.encode()))
        ev.append((0, 0, b"\xff\x51\x03" + self.tempo_us.to_bytes(3, "big")))
        ts_den = 2 if self.beats_per_bar == 3 else 2  # denominator power (4 -> 2)
        ev.append((0, 0, bytes([0xFF, 0x58, 0x04, self.beats_per_bar, ts_den, 24, 8])))
        ev.append((end_tick, 0, b"\xff\x06\x00"))  # marker keeps render length
        ev.append((end_tick, 0, b"\xff\x2f\x00"))
        chunks.append(ev)

        for ti, tr in enumerate(self.tracks):
            ev = []
            ev.append((0, 0, b"\xff\x03" + vlq(len(tr.name)) + tr.name.encode()))
            if not tr.drum or tr.program:
                ev.append((0, 1, bytes([0xC0 | tr.channel, tr.program])))
            ev.append((0, 2, bytes([0xB0 | tr.channel, 7, tr.vol])))
            ev.append((0, 2, bytes([0xB0 | tr.channel, 10, tr.pan])))
            ev.append((0, 2, bytes([0xB0 | tr.channel, 91, 0])))
            rng = random.Random(self.seed * 1009 + ti * 131 + 7)
            # generate per-note humanisation once, reuse for every pass
            note_events = []
            for (b, d, p, v) in tr.notes:
                if humanize:
                    dt_ms = rng.uniform(-tr.timing_ms, tr.timing_ms)
                    dt_beats = dt_ms / 1000.0 * self.bpm / 60.0
                    vj = rng.randint(-tr.vel_jitter, tr.vel_jitter)
                    off_ms = rng.uniform(-2.0, 2.0)
                    off_beats = off_ms / 1000.0 * self.bpm / 60.0
                else:
                    dt_beats = off_beats = 0.0
                    vj = 0
                vel = max(1, min(127, v + vj))
                note_events.append((b, d, p, vel, dt_beats, off_beats))
            cc_events = list(tr.ccs)
            for ps in range(passes):
                base = ps * self.loop_beats
                # reset controllers at pass start so loop boundary is stable
                ev.append((int(round(base * PPQ)), 2, bytes([0xB0 | tr.channel, 11, 100])))
                ev.append((int(round(base * PPQ)), 2, bytes([0xB0 | tr.channel, 1, 0])))
                for (b, d, p, vel, dtb, ofb) in note_events:
                    rel_on = max(0.0, b + dtb)
                    on_b = base + rel_on
                    on_t = int(round(on_b * PPQ))
                    off_t = int(round((on_b + d + ofb) * PPQ))
                    off_t = max(on_t + 2, off_t)
                    ev.append((on_t, 5, bytes([0x90 | tr.channel, p, vel])))
                    ev.append((off_t, 3, bytes([0x80 | tr.channel, p, 0])))
                for (b, num, val) in cc_events:
                    t = int(round(max(0.0, base + b) * PPQ))
                    ev.append((t, 4, bytes([0xB0 | tr.channel, num, val])))
            ev.append((end_tick, 0, b"\xff\x2f\x00"))
            chunks.append(ev)

        data = bytearray(b"MThd" + struct.pack(">IHHH", 6, 1, len(chunks), PPQ))
        for evs in chunks:
            evs_sorted = sorted(enumerate(evs), key=lambda x: (x[1][0], x[1][1], x[0]))
            tr_bytes = bytearray()
            last_tick = 0
            for _, (tick, _, payload) in evs_sorted:
                tr_bytes += vlq(tick - last_tick) + payload
                last_tick = tick
            data += b"MTrk" + struct.pack(">I", len(tr_bytes)) + bytes(tr_bytes)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_bytes(bytes(data))


# ---------------------------------------------------------------------------
# Chord voicings
# ---------------------------------------------------------------------------
CHORDS = {
    "D": ["D", "F#", "A"],
    "E": ["E", "G#", "B"],
    "Bm": ["B", "D", "F#"],
    "G": ["G", "B", "D"],
    "A": ["A", "C#", "E"],
    "A7": ["A", "C#", "E", "G"],
    "E/D": ["E", "G#", "B"],
    "D/F#": ["D", "F#", "A"],
    "Em": ["E", "G", "B"],
    "Em7": ["E", "G", "B", "D"],
    "F#m": ["F#", "A", "C#"],
    "F#m7": ["F#", "A", "C#", "E"],
    "F#sus4": ["F#", "B", "C#"],
    "F#": ["F#", "A#", "C#"],
    "Asus4": ["A", "D", "E"],
    "C": ["C", "E", "G"],
    "C#m7b5": ["C#", "E", "G", "B"],
    "Am": ["A", "C", "E"],
    "Am7": ["A", "C", "E", "G"],
    "F": ["F", "A", "C"],
}


def chord_pitches(name, octave=3):
    return [m(pc + str(octave)) for pc in CHORDS[name]]


# ---------------------------------------------------------------------------
# THEME (D major, 3/4, 8 bars)
# ---------------------------------------------------------------------------
THEME_D = [
    [(0, 2, "D5"), (2, 1, "F#5")],
    [(0, 3, "A5")],
    [(0, 1, "G#5"), (1, 1, "A5"), (2, 1, "B5")],
    [(0, 3, "F#5")],
    [(0, 2, "E5"), (2, 1, "G5")],
    [(0, 1, "F#5"), (1, 1, "E5"), (2, 1, "D5")],
    [(0, 2, "B4"), (2, 1, "E5")],
    [(0, 3, "A4")],
]
THEME_CHORDS = ["D", "D", "E/D", "Bm", "G", "D/F#", "Em7", "Asus4 A"]

# Theme in B minor (natural minor with lydian E# colour), 3/4, 8 bars
THEME_BM = [
    [(0, 2, "B4"), (2, 1, "D5")],
    [(0, 3, "F#5")],
    [(0, 1, "F5"), (1, 1, "F#5"), (2, 1, "G5")],
    [(0, 3, "D5")],
    [(0, 2, "C#5"), (2, 1, "E5")],
    [(0, 1, "D5"), (1, 1, "C#5"), (2, 1, "B4")],
    [(0, 2, "G4"), (2, 1, "C#5")],
    [(0, 3, "F#4")],
]
THEME_BM_CHORDS = ["Bm", "Bm", "G", "Bm", "F#m7", "Bm", "Em7", "F#sus4 F#"]

# Fast 4/4 variations of the theme (8 bars)
FAST_BM = [
    [(0, .5, "B4"), (.5, .5, "D5"), (1, 1, "F#5"), (2, .5, "F#5"), (2.5, .5, "D5"), (3, 1, "B4")],
    [(0, 2, "F#5"), (2, .5, "D5"), (2.5, .5, "E5"), (3, 1, "F#5")],
    [(0, .5, "F5"), (.5, .5, "F#5"), (1, 1, "G5"), (2, .5, "G5"), (2.5, .5, "F#5"), (3, 1, "F5")],
    [(0, 2, "D5"), (2, .5, "B4"), (2.5, .5, "C#5"), (3, 1, "D5")],
    [(0, .5, "C#5"), (.5, .5, "D5"), (1, 1, "E5"), (2, .5, "E5"), (2.5, .5, "D5"), (3, 1, "C#5")],
    [(0, .5, "D5"), (.5, .5, "C#5"), (1, 1, "B4"), (2, .5, "D5"), (2.5, .5, "C#5"), (3, 1, "B4")],
    [(0, 1, "G4"), (1, .5, "G4"), (1.5, .5, "A4"), (2, 1.5, "C#5"), (3.5, .5, "E5")],
    [(0, 1.5, "F#4"), (1.5, .5, "A4"), (2, 1, "F#4"), (3, 1, "C#5")],
]
FAST_D = [
    [(0, .5, "D5"), (.5, .5, "F#5"), (1, 1, "A5"), (2, .5, "A5"), (2.5, .5, "F#5"), (3, 1, "D5")],
    [(0, 2, "A5"), (2, .5, "F#5"), (2.5, .5, "G#5"), (3, 1, "A5")],
    [(0, .5, "G#5"), (.5, .5, "A5"), (1, 1, "B5"), (2, .5, "B5"), (2.5, .5, "A5"), (3, 1, "G#5")],
    [(0, 2, "F#5"), (2, .5, "D5"), (2.5, .5, "E5"), (3, 1, "F#5")],
    [(0, .5, "E5"), (.5, .5, "F#5"), (1, 1, "G5"), (2, .5, "G5"), (2.5, .5, "F#5"), (3, 1, "E5")],
    [(0, .5, "F#5"), (.5, .5, "E5"), (1, 1, "D5"), (2, .5, "F#5"), (2.5, .5, "E5"), (3, 1, "D5")],
    [(0, 1, "B4"), (1, .5, "D5"), (1.5, .5, "B4"), (2, 1.5, "E5"), (3.5, .5, "D5")],
    [(0, 1.5, "A4"), (1.5, .5, "C#5"), (2, 1, "A4"), (3, 1, "E5")],
]


def add_melody(track, bars_notes, bar_offset, beats_per_bar, beat_offset=0.0,
               transpose=0, vel=84, accent=8, legato=0.96):
    for bi, bar in enumerate(bars_notes):
        for (b, d, p) in bar:
            pitch = m(p) + transpose
            v = vel + (accent if b == 0 else 0) + (3 if d >= 2 else 0)
            track.note((bar_offset + bi) * beats_per_bar + beat_offset + b,
                       d * legato, pitch, v)


# ---------------------------------------------------------------------------
# MUSIC: title (72 bpm, 3/4, 16 bars)
# ---------------------------------------------------------------------------
def build_title():
    s = Song("title", 72, 3, 16, seed=11)
    harp = s.track(0, 46, "harp", pan=42, vol=100, timing_ms=8, vel_jitter=7)
    cel = s.track(1, 8, "celesta", pan=68, vol=104, timing_ms=9, vel_jitter=6)
    strings = s.track(2, 48, "warm strings", pan=58, vol=82, timing_ms=12, vel_jitter=5)
    cello = s.track(3, 42, "cello", pan=50, vol=78, timing_ms=10, vel_jitter=5)
    choir = s.track(4, 53, "choir oohs", pan=78, vol=70, timing_ms=14, vel_jitter=4)

    harp_a = [
        ["D3", "A3", "D4", "F#4", "A4", "D5"],
        ["D3", "A3", "D4", "F#4", "A4", "F#5"],
        ["D3", "B3", "E4", "G#4", "B4", "E5"],
        ["B2", "F#3", "B3", "D4", "F#4", "B4"],
        ["G2", "D3", "G3", "B3", "D4", "G4"],
        ["F#2", "D3", "A3", "D4", "F#4", "A4"],
        ["E2", "B2", "G3", "B3", "D4", "G4"],
        ["A2", "E3", "A3", "D4", "C#4", "E4"],
    ]
    harp_b = [
        ["D3", "A3", "F#4", "A4", "D5", "F#5"],
        ["D3", "A3", "D4", "F#4", "A4", "D5"],
        ["D3", "B3", "E4", "G#4", "B4", "E5"],
        ["B2", "F#3", "B3", "D4", "F#4", "B4"],
        ["G2", "D3", "G3", "B3", "D4", "B4"],
        ["F#2", "D3", "A3", "D4", "F#4", "D5"],
        ["E2", "B2", "G3", "D4", "G4", "B4"],
        ["A2", "E3", "A3", "D4", "C#4", "E4"],
    ]
    for half, pats in enumerate((harp_a, harp_b)):
        for bi, pat in enumerate(pats):
            bar = half * 8 + bi
            for si, p in enumerate(pat):
                beat = bar * 3 + si * 0.5
                dur = 0.55 if si < 5 else 0.95
                vel = 64 + (12 if si == 0 else 0) + (5 if si == 3 else 0)
                if half == 1:
                    vel += 4
                harp.note(beat, dur, p, vel)
            if half == 1:
                # light grace echo
                harp.note(bar * 3 + 2.75, 0.22, pat[4], 48)

    # celesta melody, with delicate ornaments in the second 8 bars
    add_melody(cel, THEME_D, 0, 3, vel=86, accent=7, legato=0.98)
    add_melody(cel, THEME_D, 8, 3, vel=88, accent=7, legato=0.98)
    # ornaments: grace notes and echo in A'
    for bar, beat, p in [(10, 2.72, "G#5"), (12, 2.72, "F#5"), (14, 2.72, "E5")]:
        cel.note(bar * 3 + beat, 0.14, p, 52)
    cel.note(8 * 3 + 0, 0.4, "D6", 40)

    # warm string pad with voice-led 4-part chords
    voicings = [
        ["A3", "D4", "F#4", "A4"],
        ["A3", "D4", "F#4", "A4"],
        ["G#3", "B3", "E4", "G#4"],
        ["F#3", "B3", "D4", "F#4"],
        ["G3", "B3", "D4", "G4"],
        ["F#3", "A3", "D4", "F#4"],
        ["G3", "B3", "D4", "E4"],
        ["A3", "D4", "E4", "A4"],
    ]
    for half in range(2):
        for bi, v in enumerate(voicings):
            bar = half * 8 + bi
            base = bar * 3
            if bi == 7:
                strings.swell(base, 1.5, 62, 78, 68, vibrato=12)
                strings.chord(base, 1.5, ["A3", "D4", "E4", "A4"], 58)
                strings.swell(base + 1.5, 1.45, 68, 86, 72, vibrato=14)
                strings.chord(base + 1.5, 1.45, ["A3", "C#4", "E4", "A4"], 62)
            else:
                strings.swell(base, 2.9, 60 + (4 if half else 0), 84 + (4 if half else 0), 66, vibrato=12)
                strings.chord(base, 2.9, v, 58 + (4 if half else 0))
            # second half: add subtle upper shimmer
            if half == 1:
                top = m(v[3]) + 12
                strings.note(base, 2.85, top, 40)

    # cello bass roots
    roots = ["D2", "D2", "D2", "B1", "G2", "F#2", "E2", "A2"]
    for half in range(2):
        for bi, r in enumerate(roots):
            bar = half * 8 + bi
            cello.swell(bar * 3, 2.85, 68, 88, 70, vibrato=8)
            cello.note(bar * 3, 2.85, r, 62)
            if half == 1 and bi in (3, 5, 7):
                cello.note(bar * 3 + 1.5, 1.3, m(r) + 7, 48)

    # a breath of choir on bars 5-8 and 13-16
    choir_voicings = [
        ["D4", "F#4", "A4"],
        ["D4", "F#4", "A4"],
        ["E4", "G#4", "B4"],
        ["F#4", "A4", "D5"],
    ]
    for start_bar in (4, 12):
        for i, v in enumerate(choir_voicings):
            bar = start_bar + i
            choir.swell(bar * 3, 2.9, 34, 82, 40, vibrato=22)
            choir.chord(bar * 3, 2.85, v, 44)
    return s


# ---------------------------------------------------------------------------
# MUSIC: explore (96 bpm, 3/4, 32 bars, B section in B minor)
# ---------------------------------------------------------------------------
EXPLORE_CHORDS = ["D", "D", "E/D", "Bm", "G", "D/F#", "Em7", "Asus4 A"]
B_CHORDS = ["Bm", "G", "D/F#", "Em", "Bm", "G", "F#m", "F#sus4 F#"]
B_MELODY = [
    [(0, 2, "F#5"), (2, 1, "E5")],
    [(0, 3, "D5")],
    [(0, 1, "B4"), (1, 1, "D5"), (2, 1, "F#5")],
    [(0, 3, "E5")],
    [(0, 2, "G5"), (2, 1, "F#5")],
    [(0, 1, "E5"), (1, 1, "D5"), (2, 1, "B4")],
    [(0, 2, "C#5"), (2, 1, "B4")],
    [(0, 2, "A4"), (2, 1, "F#4")],
]


def _split_chord(ch):
    return ch.split(" ")


def build_explore():
    s = Song("explore", 96, 3, 32, seed=23)
    flute = s.track(0, 73, "flute", pan=52, vol=98, timing_ms=8, vel_jitter=6)
    clar = s.track(1, 71, "clarinet", pan=74, vol=96, timing_ms=8, vel_jitter=6)
    pizz = s.track(2, 45, "pizzicato", pan=44, vol=92, timing_ms=7, vel_jitter=7)
    mar = s.track(3, 12, "marimba", pan=80, vol=90, timing_ms=6, vel_jitter=7)
    bass = s.track(4, 32, "acoustic bass", pan=62, vol=86, timing_ms=6, vel_jitter=6)
    shaker = s.track(9, 0, "shaker", pan=86, vol=58, drum=True, timing_ms=4, vel_jitter=5)
    strings = s.track(5, 45, "pizz high", pan=58, vol=80, timing_ms=7, vel_jitter=7)

    def add_flute_vib(track, bars_notes, bar_offset, vel=84):
        for bi, bar in enumerate(bars_notes):
            for (b, d, p) in bar:
                beat = (bar_offset + bi) * 3 + b
                v = vel + (6 if b == 0 else 0) + (3 if d >= 2 else 0)
                track.note(beat, d * 0.95, p, v)
                if d >= 1.5:
                    track.cc(beat, 1, 8)
                    track.cc(beat + d * 0.5, 1, 30)
                    track.cc(beat + d * 0.9, 1, 12)

    # A: flute theme, bars 1-8
    add_flute_vib(flute, THEME_D, 0, vel=86)

    # A': clarinet theme, flute counter-line, bars 9-16
    for bi, bar in enumerate(THEME_D):
        for (b, d, p) in bar:
            beat = (8 + bi) * 3 + b
            v = 84 + (6 if b == 0 else 0) + (3 if d >= 2 else 0)
            clar.note(beat, d * 0.95, p, v)
            if d >= 1.5:
                clar.cc(beat, 1, 10)
                clar.cc(beat + d * 0.5, 1, 26)
                clar.cc(beat + d * 0.9, 1, 12)
    counter = [
        [(0, 2, "A4"), (2, 1, "D5")],
        [(0, 2, "E5"), (2, 1, "F#5")],
        [(0, 2, "B4"), (2, 1, "E5")],
        [(0, 2, "D5"), (2, 1, "F#5")],
        [(0, 2, "B4"), (2, 1, "D5")],
        [(0, 2, "A4"), (2, 1, "D5")],
        [(0, 2, "G4"), (2, 1, "B4")],
        [(0, 2, "A4"), (2, 1, "C#5")],
    ]
    add_flute_vib(flute, counter, 8, vel=64)

    # B: B minor, clarinet bars 17-20, flute bars 21-24
    add_flute_vib(clar, B_MELODY[:4], 16, vel=82)
    add_flute_vib(flute, B_MELODY[4:], 20, vel=82)

    # A'': flute 25-28, clarinet 29-32
    add_flute_vib(flute, THEME_D[:4], 24, vel=88)
    add_flute_vib(clar, THEME_D[4:], 28, vel=88)
    # gentle echo answers from the other instrument
    for bar, notes in [
        (25, [(2.5, 0.35, "A5"), (2.85, 0.3, "F#5")]),
        (27, [(2.5, 0.35, "B5"), (2.85, 0.3, "A5")]),
        (29, [(2.5, 0.35, "A5"), (2.85, 0.3, "G5")]),
        (31, [(2.5, 0.35, "B5"), (2.85, 0.3, "D6")]),
    ]:
        inst = clar if bar < 28 else flute
        for b, d, p in notes:
            inst.note(bar * 3 + b, d, p, 56)

    # accompaniment
    progressions = [EXPLORE_CHORDS, EXPLORE_CHORDS, B_CHORDS, EXPLORE_CHORDS]
    for sec in range(4):
        chords = progressions[sec]
        for bi, chname in enumerate(chords):
            bar = sec * 8 + bi
            base = bar * 3
            parts = _split_chord(chname)
            ch_a = parts[0]
            ch_b = parts[1] if len(parts) > 1 else parts[0]
            root_a = CHORDS[ch_a][0]
            root_b = CHORDS[ch_b][0]

            # acoustic bass: root on 1, fifth on 3 (or passing)
            bass.note(base, 1.15, root_a + "2", 82)
            fifth = _fifth_name(CHORDS[ch_b])
            if sec == 2:
                bass.note(base + 1.5, 0.5, fifth + "2", 66)
                bass.note(base + 2.0, 0.8, root_b + "2", 74)
            else:
                bass.note(base + 2.0, 0.75, fifth + "2", 72)

            # pizzicato chord plucks
            tri_a = _voicing(ch_a, 3)
            tri_b = _voicing(ch_b, 3)
            if sec == 2:
                pluck_beats = [(0.5, 0.2, 56, tri_a), (1.5, 0.22, 64, tri_b), (2.5, 0.2, 58, tri_b)]
            else:
                pluck_beats = [(0.5, 0.2, 56, tri_a), (1.5, 0.22, 66, tri_a), (2.5, 0.2, 60, tri_b)]
            for (b, d, v, tri) in pluck_beats:
                for p in tri:
                    pizz.note(base + b, d, p, v)
            # high pizzicato answer on beat 2 in some bars
            if bi % 4 == 3:
                for i, p in enumerate(_voicing(ch_b, 4)):
                    strings.note(base + 2.5 + i * 0.02, 0.2, p, 52)

            # marimba groove: broken chord pattern
            tri = _voicing(ch_a if bi != 7 or sec != 0 else ch_b, 3)
            seq = [tri[0], tri[1], tri[2], tri[1], tri[2], tri[1]]
            if sec == 2:
                seq = [tri[0], tri[2], tri[1], tri[2], tri[0], tri[1]]
            for si, p in enumerate(seq):
                beat = base + si * 0.5
                if sec == 2 and si in (1, 4):
                    continue
                vel = 72 + (10 if si in (0, 3) else 0) - (4 if si in (1, 5) else 0)
                mar.note(beat, 0.42, p, vel)
            if sec == 3 and bi % 2 == 1:
                mar.note(base + 2.75, 0.25, tri[2] + 12, 62)

            # light shaker on 8ths
            shaker_pat = [(0, 50), (0.5, 28), (1, 38), (1.5, 28), (2, 44), (2.5, 30)]
            if sec == 2:
                shaker_pat = [(0, 46), (0.5, 26), (1, 34), (1.5, 26), (2, 40), (2.5, 28)]
            for b, v in shaker_pat:
                shaker.note(base + b, 0.12, 70, v)
            if bi % 8 == 0:
                shaker.note(base, 0.3, 81, 46)
    return s


def _fifth_name(triad):
    root_pc = _PC[triad[0]]
    fifth = (root_pc + 7) % 12
    for name, pc in _PC.items():
        if pc == fifth and len(name) <= 2 and "#" not in name:
            return name
    return triad[2]


def _voicing(chord_name, octave):
    pcs = CHORDS[chord_name]
    out = []
    for pc in pcs:
        base = m(pc + str(octave))
        out.append(base)
    return out


# ---------------------------------------------------------------------------
# MUSIC: battle (138 bpm, 4/4, B minor, 32 bars, 2 stems)
# ---------------------------------------------------------------------------
BATTLE_CHORDS = {
    "A": ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
    "B": ["D", "A", "Bm", "G", "D/F#", "G", "A", "A7"],
    "D": ["Bm", "Bm", "G", "G", "Em", "Em", "F#sus4", "F#sus4 F#"],
}
BATTLE_B_MELODY = [
    [(0, 1, "A5"), (1, 1, "F#5"), (2, 1, "D5"), (3, 1, "F#5")],
    [(0, 1.5, "E5"), (1.5, .5, "C#5"), (2, 1, "E5"), (3, 1, "A4")],
    [(0, 1, "B4"), (1, 1, "D5"), (2, 1, "F#5"), (3, 1, "D5")],
    [(0, 1.5, "G5"), (1.5, .5, "F#5"), (2, 2, "D5")],
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 1.5, "D6"), (3.5, .5, "C#6")],
    [(0, 1, "B5"), (1, 1, "G5"), (2, 1, "D5"), (3, 1, "G5")],
    [(0, 1, "A5"), (1, 1, "E5"), (2, 1, "C#5"), (3, 1, "E5")],
    [(0, 1.5, "E5"), (1.5, .5, "D5"), (2, 1, "C#5"), (3, 1, "A4")],
]


def _battle_chord_at(bar):
    if bar < 8:
        return _split_chord(BATTLE_CHORDS["A"][bar])
    if bar < 16:
        return _split_chord(BATTLE_CHORDS["B"][bar - 8])
    if bar < 24:
        return _split_chord(BATTLE_CHORDS["D"][bar - 16])
    return _split_chord(BATTLE_CHORDS["A"][bar - 24])


def _root_midi(chord, octave=2):
    root = CHORDS[chord][0]
    # place root in a bass-friendly octave around C2..B2
    base = m(root + "1")
    while base < 24 + octave * 0:
        base += 12
    return base


def _bass_root(chord, low_octave=1):
    root = CHORDS[chord][0]
    p = m(root + str(low_octave))
    if p < 26:
        p += 12
    return p


def _triad_voicing(chord, octave=3):
    return [m(pc + str(octave)) for pc in CHORDS[chord][:3]]


def _smooth_voicing(chord, prev, octave=3, size=4):
    """Pick a close-position voicing above prev for voice leading."""
    pcs = CHORDS[chord]
    candidates = []
    for oc in (2, 3, 4):
        for start in range(len(pcs)):
            notes = []
            pc_list = pcs[start:] + pcs[:start]
            for i in range(size):
                pc = pc_list[i % len(pc_list)]
                octv = oc + (i // len(pc_list))
                notes.append(m(pc + str(octv)))
            notes = sorted(notes)
            if notes[0] < 48:
                continue
            candidates.append(notes)
    if not candidates:
        return _triad_voicing(chord, octave)
    if not prev:
        return min(candidates, key=lambda c: abs(sum(c) / len(c) - 64))
    return min(candidates, key=lambda c: sum(abs(a - b) for a, b in zip(c, prev)) + 0.1 * abs(sum(c) / len(c) - 64))


def _build_battle_base():
    s = Song("battle_base", 138, 4, 32, seed=31)
    bass = s.track(0, 43, "contrabass", pan=58, vol=112, timing_ms=4, vel_jitter=5)
    cello = s.track(1, 42, "cello ostinato", pan=68, vol=100, timing_ms=4, vel_jitter=5)
    timp = s.track(2, 47, "timpani", pan=52, vol=96, timing_ms=4, vel_jitter=6)
    tromb = s.track(3, 57, "low brass", pan=74, vol=92, timing_ms=5, vel_jitter=6)
    horn = s.track(4, 60, "horns", pan=82, vol=74, timing_ms=8, vel_jitter=5)
    perc = s.track(9, 0, "taiko", pan=64, vol=112, drum=True, timing_ms=3, vel_jitter=6)
    perc2 = s.track(9, 0, "toms", pan=76, vol=94, drum=True, timing_ms=3.5, vel_jitter=6)

    prev_horn = None
    for bar in range(32):
        base = bar * 4
        parts = _battle_chord_at(bar)
        ch = parts[0]
        ch2 = parts[1] if len(parts) > 1 else parts[0]
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3

        if section == 2:
            # breakdown: sparse, heavy
            ost = [(0, root, 1.0, 106), (1, root, 0.6, 70), (2, octv, 0.8, 92),
                   (2.75, root, 0.4, 68), (3.5, fifth, 0.5, 76)]
            if bar >= 22:
                ost = [(0, root, .5, 104), (.5, root, .5, 74), (1, root, .5, 80), (1.5, root, .5, 72),
                       (2, octv, .5, 98), (2.5, root, .5, 76), (3, fifth, .5, 86), (3.5, root, .5, 74)]
            for b, p, d, v in ost:
                bass.note(base + b, d * 0.85, p, v)
            cello.note(base, 1.9, root + 12, 80)
            cello.note(base + 2, 1.9, fifth + 12 if ch2 == ch else root + 12, 74)
            if bar in (16, 18, 20):
                timp.note(base, 1.0, root + 12, 88)
                timp.note(base + 2.5, 1.0, fifth + 12, 70)
            elif bar in (17, 19, 21):
                timp.note(base + 1, 1.0, root + 12, 72)
                timp.note(base + 3, 0.9, fifth + 12, 78)
            # low brass pedal swell
            tromb.swell(base, 3.8, 56, 88, 60)
            tromb.note(base, 3.7, root + 12, 64)
            tromb.note(base, 3.7, fifth + 12, 56)
            # taiko sparse
            for b, note, v in [(0, 36, 112), (0, 41, 100), (1.5, 45, 74), (2, 36, 104), (2, 43, 92), (3.5, 47, 80)]:
                perc.note(base + b, 0.3, note, v)
            if bar in (16, 20):
                perc2.note(base, 0.4, 49, 70)
        else:
            # driving eighth ostinato
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [108, 72, 84, 70, 98, 72, 88, 74]
            for i in range(8):
                bass.note(base + i * 0.5, 0.38, pat_notes[i], pat_vel[i])
            # cello quarters with octave/fifth accents
            cello_notes = [root + 12, fifth + 12, octv + 12, fifth + 12]
            cello_vel = [92, 74, 88, 76]
            if section == 1:
                cello_notes = [root + 12, fifth + 12, octv + 12, fifth + 12]
            for i in range(4):
                cello.note(base + i, 0.78, cello_notes[i], cello_vel[i])
            # timpani: downbeat root, syncopated answer
            timp.note(base, 0.9, root + 12, 100)
            timp.note(base + 1.5, 0.45, root + 12, 70)
            timp.note(base + 2.5, 0.8, fifth + 12, 88)
            if bar % 4 == 3:
                timp.note(base + 3.5, 0.4, root + 12, 84)
            # taiko / toms
            for b, note, v in [(0, 36, 116), (0, 41, 102), (1, 45, 74), (1.5, 43, 84),
                               (2, 36, 108), (2, 41, 96), (2.5, 45, 78), (3, 43, 86), (3.5, 47, 78)]:
                perc.note(base + b, 0.3, note, v)
            if bar % 2 == 1:
                perc2.note(base + 3.25, 0.25, 48, 70)
                perc2.note(base + 3.75, 0.25, 50, 76)
            # low brass stabs
            stabs = [(0, 0.35, root + 12, fifth + 12), (1.5, 0.25, fifth + 12, root + 24),
                     (2.5, 0.3, root + 12, fifth + 12)]
            if section == 1:
                tri = _triad_voicing(ch, 3)
                stabs = [(0, 0.3, tri[0], tri[2]), (1.5, 0.25, tri[1], tri[2]),
                         (2.5, 0.3, tri[0], tri[1]), (3.25, 0.2, tri[1], tri[2])]
            for b, d, p1, p2 in stabs:
                tromb.note(base + b, d, p1, 94)
                tromb.note(base + b, d, p2, 86)
            # horns sustained pad, voice-led
            v = _smooth_voicing(ch, prev_horn, size=3)
            prev_horn = v
            horn.swell(base, 3.9, 58, 86, 64, vibrato=8)
            horn.chord(base, 3.85, v, 58)
        if bar in (0, 8, 16, 24):
            perc.note(base, 0.8, 49, 88)
            perc.note(base, 0.8, 36, 110)
    return s


def _build_battle_intensity():
    s = Song("battle_intensity", 138, 4, 32, seed=37)
    violins = s.track(5, 40, "violins", pan=46, vol=104, timing_ms=6, vel_jitter=6)
    viola = s.track(6, 41, "viola", pan=68, vol=88, timing_ms=8, vel_jitter=5)
    trumpet = s.track(7, 56, "trumpet", pan=66, vol=98, timing_ms=5, vel_jitter=6)
    brass = s.track(8, 61, "brass", pan=78, vol=90, timing_ms=6, vel_jitter=6)
    choir = s.track(11, 52, "choir", pan=60, vol=76, timing_ms=10, vel_jitter=4)
    perc = s.track(9, 0, "cymbal/toms", pan=72, vol=98, drum=True, timing_ms=3, vel_jitter=6)
    perc_hi = s.track(10, 0, "hi toms", pan=54, vol=88, drum=True, timing_ms=3.5, vel_jitter=6)

    # A theme fast, bars 1-8
    add_melody(violins, FAST_BM, 0, 4, vel=92, accent=8, legato=0.94)
    # B melody D major, bars 9-16
    add_melody(violins, BATTLE_B_MELODY, 8, 4, vel=94, accent=8, legato=0.95)
    # breakdown: sustained tremolo chords, rising scale in bars 23-24
    prev = None
    for bar in range(16, 24):
        base = bar * 4
        ch = _battle_chord_at(bar)[0]
        v = _smooth_voicing(ch, prev, size=3)
        prev = v
        violins.swell(base, 3.9, 50, 102, 58, vibrato=26)
        violins.chord(base, 3.9, v, 58)
        if bar == 22:
            # rising scale pickup over F#sus4
            scale = ["F#4", "A4", "B4", "C#5", "D5", "E5", "F#5", "A5"]
            for i, p in enumerate(scale):
                violins.note(base + 2 + i * 0.25, 0.22, p, 82 + i * 4)
        if bar == 23:
            for i, p in enumerate(["B5", "C#6", "D6", "F#6"]):
                violins.note(base + i * 0.5, 0.4, p, 96)
    # A'' theme fast, bars 25-32
    add_melody(violins, FAST_BM, 24, 4, vel=96, accent=8, legato=0.94)

    # trumpet doubles / stabs
    prev_brass = None
    for bar in range(32):
        base = bar * 4
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        parts = _battle_chord_at(bar)
        ch = parts[0]
        ch2 = parts[1] if len(parts) > 1 else parts[0]
        if section == 2:
            if bar in (16, 18, 20, 22):
                brass.swell(base, 3.8, 54, 96, 62)
                brass.chord(base, 3.7, _smooth_voicing(ch, prev_brass, size=3), 66)
                prev_brass = _smooth_voicing(ch, prev_brass, size=3)
            choir.swell(base, 3.9, 44, 96, 52, vibrato=18)
            choir.chord(base, 3.85, _smooth_voicing(ch, None, size=3), 52)
            if bar == 23:
                for i, p in enumerate(["F#4", "B4", "C#5", "F#5"]):
                    brass.note(base + i * 0.5, 0.45, p, 96)
        else:
            # brass stabs on syncopated accents
            tri = _smooth_voicing(ch, None, size=3)
            hi = [p + 12 for p in tri]
            stab_beats = [(0, 0.3, 96), (1.5, 0.22, 86), (2.5, 0.28, 92)]
            if section == 1:
                stab_beats = [(0, 0.35, 98), (1, 0.25, 84), (2, 0.3, 92), (3, 0.25, 86)]
            for b, d, v in stab_beats:
                for p in hi[:2]:
                    trumpet.note(base + b, d, p, v)
                for p in tri:
                    brass.note(base + b, d, p, v - 8)
            # choir enters bars 5-8 and 25-32, plus B section
            if (bar >= 4 and bar < 8) or section in (1, 3):
                cv = _smooth_voicing(ch, None, size=3)
                choir.swell(base, 3.9, 46, 90, 54, vibrato=18)
                choir.chord(base, 3.85, cv, 54)
            # viola sustained harmony
            viola.swell(base, 3.85, 56, 82, 60)
            viola.chord(base, 3.8, _smooth_voicing(ch, None, size=2), 58)
        # extra percussion
        if bar in (0, 8, 24):
            perc.note(base, 1.0, 49, 102)
            perc.note(base, 1.0, 57, 76)
        if bar in (7, 15, 23, 31):
            fill = [(3.0, 47, 82), (3.25, 48, 86), (3.5, 50, 92), (3.75, 45, 96)]
            for b, n, v in fill:
                perc_hi.note(base + b, 0.25, n, v)
        if section != 2 and bar % 2 == 0:
            perc_hi.note(base + 1.75, 0.2, 50, 62)
            perc_hi.note(base + 2.75, 0.2, 47, 66)
    return s


# ---------------------------------------------------------------------------
# MUSIC: boss (150 bpm, 4/4, 48 bars, B minor -> D major, 2 stems)
# ---------------------------------------------------------------------------
BOSS_SECTIONS = [
    # bars 1-8: B minor theme
    ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
    # bars 9-16: B minor theme full
    ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
    # bars 17-24: B minor B section
    ["Bm", "G", "Em", "F#sus4 F#", "Bm", "G", "A", "F#sus4 F#"],
    # bars 25-32: transition to D major
    ["Bm", "G", "D/F#", "A", "Bm", "G", "A", "A7"],
    # bars 33-40: D major theme
    ["D", "D", "E/D", "Bm", "G", "D/F#", "Em7", "Asus4 A"],
    # bars 41-48: D major climax
    ["D", "A", "Bm", "G", "D/F#", "G", "A", "A7"],
]
BOSS_B_MELODY = [
    [(0, 1, "B5"), (1, 1, "A5"), (2, 2, "F#5")],
    [(0, 1.5, "G5"), (1.5, .5, "F#5"), (2, 2, "D5")],
    [(0, 1, "E5"), (1, 1, "G5"), (2, 1, "B5"), (3, 1, "G5")],
    [(0, 1.5, "F#5"), (1.5, .5, "E5"), (2, 1, "C#5"), (3, 1, "F#5")],
    [(0, 1, "D5"), (1, 1, "F#5"), (2, 1.5, "B5"), (3.5, .5, "A5")],
    [(0, 1, "G5"), (1, 1, "B5"), (2, 1, "D6"), (3, 1, "B5")],
    [(0, 1, "A5"), (1, 1, "C#6"), (2, 1, "E6"), (3, 1, "C#6")],
    [(0, .5, "C#6"), (.5, .5, "B5"), (1, 1, "A#5"), (2, 2, "F#5")],
]
BOSS_TRANSITION_MELODY = [
    [(0, 1, "B4"), (1, 1, "D5"), (2, 2, "F#5")],
    [(0, 1.5, "G5"), (1.5, .5, "F#5"), (2, 2, "D5")],
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 2, "D6")],
    [(0, 1.5, "C#6"), (1.5, .5, "B5"), (2, 2, "A5")],
    [(0, 1, "B5"), (1, 1, "A5"), (2, 2, "F#5")],
    [(0, 1, "G5"), (1, 1, "B5"), (2, 2, "D6")],
    [(0, 1, "E6"), (1, 1, "C#6"), (2, 2, "A5")],
    [(0, 2, "A5"), (2, 2, "C#6")],
]
BOSS_CLIMAX_MELODY = [
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 1.5, "D6"), (3.5, .5, "A5")],
    [(0, 1, "E5"), (1, 1, "A5"), (2, 1, "C#6"), (3, 1, "A5")],
    [(0, 1, "D6"), (1, 1, "B5"), (2, 1, "F#5"), (3, 1, "B5")],
    [(0, 1.5, "B5"), (1.5, .5, "A5"), (2, 2, "G5")],
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 2, "D6")],
    [(0, 1, "B5"), (1, 1, "D6"), (2, 1, "B5"), (3, 1, "G5")],
    [(0, 1, "A5"), (1, 1, "C#6"), (2, 1, "E6"), (3, 1, "C#6")],
    [(0, .5, "E6"), (.5, .5, "D6"), (1, 1, "C#6"), (2, 2, "A5")],
]


def _boss_chord_at(bar):
    sec = bar // 8
    idx = bar % 8
    return _split_chord(BOSS_SECTIONS[sec][idx])


def _build_boss_base():
    s = Song("boss_base", 150, 4, 48, seed=41)
    bass = s.track(0, 43, "contrabass", pan=58, vol=114, timing_ms=3.5, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=104, timing_ms=3.5, vel_jitter=5)
    timp = s.track(2, 47, "timpani", pan=50, vol=102, timing_ms=3.5, vel_jitter=6)
    tromb = s.track(3, 57, "trombone", pan=74, vol=98, timing_ms=4, vel_jitter=6)
    tuba = s.track(4, 58, "tuba", pan=62, vol=86, timing_ms=4, vel_jitter=5)
    horn = s.track(5, 60, "horns", pan=82, vol=78, timing_ms=8, vel_jitter=5)
    perc = s.track(9, 0, "taiko", pan=64, vol=116, drum=True, timing_ms=3, vel_jitter=6)
    perc2 = s.track(9, 0, "toms", pan=76, vol=94, drum=True, timing_ms=3.5, vel_jitter=6)

    prev_horn = None
    for bar in range(48):
        base = bar * 4
        parts = _boss_chord_at(bar)
        ch = parts[0]
        ch2 = parts[1] if len(parts) > 1 else parts[0]
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        sec = bar // 8

        if sec == 2 and bar % 8 in (2, 3):
            # brief breath in the B section
            bass.note(base, 1.8, root, 96)
            bass.note(base + 2, 1.7, root, 78)
            cello.note(base, 3.7, root + 12, 76)
            tromb.note(base, 3.6, root + 12, 70)
            timp.note(base, 1.0, root + 12, 86)
            perc.note(base, 0.4, 36, 108)
            perc.note(base, 0.4, 41, 92)
            perc.note(base + 2, 0.4, 36, 100)
        else:
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [110, 72, 86, 70, 100, 72, 90, 74]
            if sec in (2, 3) and bar % 2 == 1:
                pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            for i in range(8):
                bass.note(base + i * 0.5, 0.36, pat_notes[i], pat_vel[i])
            cello_notes = [root + 12, fifth + 12, octv + 12, fifth + 12]
            for i in range(4):
                cello.note(base + i, 0.8, cello_notes[i], 92 if i % 2 == 0 else 76)
            # timpani driving hits + roll
            timp.note(base, 0.9, root + 12, 106)
            timp.note(base + 1.5, 0.4, root + 12, 74)
            timp.note(base + 2, 0.8, fifth + 12, 94)
            timp.note(base + 3, 0.5, root + 12, 84)
            if bar % 4 == 3:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.22, root + 12, 70 + i * 8)
            # low brass roots/fifths, rhythmic
            tromb.note(base, 0.4, root + 12, 96)
            tromb.note(base, 0.4, fifth + 12, 88)
            tromb.note(base + 2, 0.4, root + 12, 92)
            tromb.note(base + 2.5, 0.3, fifth + 12, 84)
            tuba.note(base, 0.9, root, 86)
            tuba.note(base + 2, 0.9, root, 78)
            # taiko groove
            for b, note, v in [(0, 36, 118), (0, 41, 104), (1, 45, 76), (1.5, 43, 88),
                               (2, 36, 110), (2, 41, 98), (2.5, 45, 80), (3, 43, 88), (3.5, 47, 80)]:
                perc.note(base + b, 0.3, note, v)
            if bar % 2 == 1:
                perc2.note(base + 3.25, 0.25, 48, 72)
                perc2.note(base + 3.75, 0.25, 50, 78)
        # horns pad
        v = _smooth_voicing(ch, prev_horn, size=3)
        prev_horn = v
        horn.swell(base, 3.9, 56, 88, 62, vibrato=8)
        horn.chord(base, 3.85, v, 60)
        if bar in (0, 8, 16, 24, 32, 40):
            perc.note(base, 0.9, 49, 90)
            perc.note(base, 0.9, 36, 112)
    return s


def _build_boss_intensity():
    s = Song("boss_intensity", 150, 4, 48, seed=43)
    choir = s.track(0, 52, "choir", pan=60, vol=98, timing_ms=9, vel_jitter=5)
    choir2 = s.track(1, 53, "choir low", pan=72, vol=82, timing_ms=10, vel_jitter=4)
    brass = s.track(2, 61, "brass", pan=76, vol=100, timing_ms=5, vel_jitter=6)
    trumpet = s.track(3, 56, "trumpet", pan=64, vol=100, timing_ms=5, vel_jitter=6)
    bells = s.track(4, 14, "tubular bells", pan=80, vol=86, timing_ms=7, vel_jitter=5)
    violins = s.track(5, 40, "violins", pan=46, vol=96, timing_ms=6, vel_jitter=6)
    viola = s.track(6, 41, "viola", pan=68, vol=86, timing_ms=7, vel_jitter=5)
    perc = s.track(9, 0, "cymbals/toms", pan=72, vol=100, drum=True, timing_ms=3, vel_jitter=6)

    def add_choir_theme(bars_notes, bar_offset, vel=84, transpose=0):
        for bi, bar in enumerate(bars_notes):
            for (b, d, p) in bar:
                beat = (bar_offset + bi) * 4 + b
                v = vel + (6 if b == 0 else 0)
                choir.note(beat, d * 0.95, m(p) + transpose, v)
                if d >= 1.5:
                    choir.cc(beat, 1, 8)
                    choir.cc(beat + d * 0.5, 1, 26)
                    choir.cc(beat + d * 0.9, 1, 10)

    # S1: choir sings minor theme (3/4 theme mapped into 4/4 phrase shape)
    # use the fast minor 4/4 variation for choir so the theme is clear
    add_choir_theme(FAST_BM, 0, vel=82)
    # S2: brass + choir full, fast minor theme in brass (trumpet/brass), choir harmony
    add_melody(trumpet, FAST_BM, 8, 4, vel=96, accent=8, legato=0.94)
    add_melody(brass, FAST_BM, 8, 4, vel=86, accent=6, legato=0.92, transpose=-12)
    add_choir_theme(FAST_BM, 8, vel=76, transpose=-12)
    # S3: B minor B melody in choir + brass
    add_choir_theme(BOSS_B_MELODY, 16, vel=88)
    add_melody(brass, BOSS_B_MELODY, 16, 4, vel=84, accent=6, legato=0.92, transpose=-12)
    # S4: transition to D major
    add_choir_theme(BOSS_TRANSITION_MELODY, 24, vel=86)
    add_melody(brass, BOSS_TRANSITION_MELODY, 24, 4, vel=84, accent=6, legato=0.92, transpose=-12)
    # S5: D major theme in choir + brass + trumpet
    add_choir_theme(FAST_D, 32, vel=90)
    add_melody(trumpet, FAST_D, 32, 4, vel=98, accent=8, legato=0.94)
    add_melody(brass, FAST_D, 32, 4, vel=88, accent=6, legato=0.92, transpose=-12)
    # S6: D major climax
    add_choir_theme(BOSS_CLIMAX_MELODY, 40, vel=92)
    add_melody(trumpet, BOSS_CLIMAX_MELODY, 40, 4, vel=100, accent=8, legato=0.94)
    add_melody(brass, BOSS_CLIMAX_MELODY, 40, 4, vel=90, accent=6, legato=0.92, transpose=-12)

    # choir harmony pad + tubular bells + strings + cymbals
    prev_ch = None
    for bar in range(48):
        base = bar * 4
        parts = _boss_chord_at(bar)
        ch = parts[0]
        sec = bar // 8
        # choir low pad
        v = _smooth_voicing(ch, prev_ch, size=3)
        prev_ch = v
        if sec in (1, 2, 3, 4, 5) or bar >= 4:
            choir2.swell(base, 3.9, 40, 86, 48, vibrato=16)
            choir2.chord(base, 3.85, [p - 12 for p in v], 48)
        # tubular bells: root/third on strong bars
        if bar % 2 == 0:
            tri = CHORDS[ch]
            root_p = m(tri[0] + "4")
            bells.note(base, 2.5, root_p, 74)
            if bar % 4 == 0:
                bells.note(base, 2.5, m(tri[2] + "4") if len(tri) > 2 else root_p + 7, 64)
            if bar % 8 == 0:
                bells.note(base + 2, 2.0, m(tri[1] + "4"), 60)
        # strings high sustained harmony
        if sec != 2 or bar % 8 >= 4:
            viola.swell(base, 3.85, 54, 84, 60)
            viola.chord(base, 3.8, _smooth_voicing(ch, None, size=2), 56)
        # percussion sparkle
        if bar in (0, 8, 16, 24, 32, 40):
            perc.note(base, 1.0, 49, 104)
            perc.note(base, 1.0, 57, 82)
        if bar in (7, 15, 23, 31, 39, 47):
            for i, (b, n, vv) in enumerate([(3.0, 47, 84), (3.25, 48, 88), (3.5, 50, 94), (3.75, 45, 98)]):
                perc.note(base + b, 0.25, n, vv)
        # brass stabs on off-beats in S5/S6
        if sec in (4, 5) and bar % 2 == 1:
            tri = _smooth_voicing(ch, None, size=3)
            for b, d in [(1.5, 0.25), (3.5, 0.25)]:
                for p in tri:
                    brass.note(base + b, d, p + 12, 86)
    return s


# ---------------------------------------------------------------------------
# MUSIC: victory fanfare + calm loop, defeat
# ---------------------------------------------------------------------------
def build_victory_fanfare():
    # 8 seconds: bright D major fanfare resolving onto the theme
    s = Song("victory_fanfare", 120, 4, 4, seed=51)
    # 4 bars 4/4 at 120 = 8s. Fanfare bars 1-2, theme bar 3-4 (D5 half F#5 quarter / A5 dotted half)
    trump = s.track(0, 56, "trumpet", pan=58, vol=104, timing_ms=5, vel_jitter=6)
    horn = s.track(1, 60, "horns", pan=76, vol=92, timing_ms=6, vel_jitter=5)
    strings = s.track(2, 48, "strings", pan=64, vol=88, timing_ms=8, vel_jitter=5)
    cel = s.track(3, 8, "celesta", pan=70, vol=92, timing_ms=7, vel_jitter=5)
    harp = s.track(4, 46, "harp", pan=44, vol=96, timing_ms=7, vel_jitter=6)
    timp = s.track(5, 47, "timpani", pan=52, vol=96, timing_ms=4, vel_jitter=5)
    perc = s.track(9, 0, "cymbals", pan=66, vol=96, drum=True, timing_ms=3, vel_jitter=5)

    # bar 1: fanfare pickup D A D F# (quarters)
    for i, p in enumerate(["D5", "A5", "D6", "A5"]):
        trump.note(i, 0.45, p, 96)
        horn.note(i, 0.45, m(p) - 12, 80)
    # bar 2: A D F# A rising fanfare
    for i, p in enumerate(["A5", "D6", "F#6", "A6"]):
        trump.note(4 + i, 0.45, p, 100)
        horn.note(4 + i, 0.45, m(p) - 12, 84)
    # bar 3-4: theme in D major (stretched): D5 half F#5 quarter (beats 0,2,3) | A5 dotted half (beats 4-7)
    # Fit 3/4 theme into 4/4 + 4/4: bar3: D5 (0, 1.5) F#5 (1.5, 0.5) A5 (2, 1.5)? keep recognizable
    theme_timing = [(8, 1.5, "D5"), (9.5, 0.5, "F#5"), (10, 2.5, "A5")]
    for b, d, p in theme_timing:
        cel.note(b, d * 0.98, p, 96)
        trump.note(b, d * 0.95, m(p) - 12, 84)
        horn.note(b, d * 0.95, m(p) - 12, 74)
    # chords: D | D | D | D (triumphant)
    for bar in range(4):
        base = bar * 4
        if bar < 2:
            strings.swell(base, 3.9, 64, 96, 70)
            strings.chord(base, 3.85, ["A3", "D4", "F#4", "A4"], 66)
        else:
            strings.swell(base, 3.9, 68, 100, 72)
            strings.chord(base, 3.85, ["A3", "D4", "F#4", "A4"], 68)
        for si, p in enumerate(["D3", "A3", "D4", "F#4", "A4", "D5"]):
            harp.note(base + si * 0.5, 0.5, p, 72 + (8 if si == 0 else 0))
    # timpani roll & hits
    timp.note(0, 0.8, "D3", 96)
    timp.note(4, 0.8, "D3", 100)
    timp.note(8, 1.0, "D3", 104)
    timp.note(10, 1.5, "D3", 92)
    for i in range(8):
        timp.note(12 + i * 0.25, 0.22, "A2" if i < 4 else "D3", 66 + i * 4)
    perc.note(0, 0.9, 49, 96)
    perc.note(8, 0.9, 49, 100)
    perc.note(12, 0.9, 57, 88)
    return s


def build_victory_loop():
    # calm loop in D major, 72 bpm, 3/4, 8 bars = 20s
    s = Song("victory_loop", 72, 3, 8, seed=53)
    harp = s.track(0, 46, "harp", pan=42, vol=98, timing_ms=8, vel_jitter=6)
    cel = s.track(1, 8, "celesta", pan=68, vol=94, timing_ms=9, vel_jitter=5)
    strings = s.track(2, 48, "strings", pan=58, vol=78, timing_ms=12, vel_jitter=5)
    choir = s.track(3, 53, "choir", pan=78, vol=66, timing_ms=14, vel_jitter=4)
    cello = s.track(4, 42, "cello", pan=50, vol=72, timing_ms=10, vel_jitter=5)
    harp_pat = [
        ["D3", "A3", "D4", "F#4", "A4", "D5"],
        ["D3", "A3", "D4", "F#4", "A4", "F#5"],
        ["D3", "B3", "E4", "G#4", "B4", "E5"],
        ["B2", "F#3", "B3", "D4", "F#4", "B4"],
        ["G2", "D3", "G3", "B3", "D4", "G4"],
        ["F#2", "D3", "A3", "D4", "F#4", "A4"],
        ["E2", "B2", "G3", "B3", "D4", "G4"],
        ["A2", "E3", "A3", "D4", "C#4", "E4"],
    ]
    for bi, pat in enumerate(harp_pat):
        for si, p in enumerate(pat):
            harp.note(bi * 3 + si * 0.5, 0.55 if si < 5 else 0.95, p, 62 + (10 if si == 0 else 0))
    add_melody(cel, THEME_D, 0, 3, vel=82, accent=6, legato=0.98)
    voicings = [
        ["A3", "D4", "F#4", "A4"], ["A3", "D4", "F#4", "A4"],
        ["G#3", "B3", "E4", "G#4"], ["F#3", "B3", "D4", "F#4"],
        ["G3", "B3", "D4", "G4"], ["F#3", "A3", "D4", "F#4"],
        ["G3", "B3", "D4", "E4"], ["A3", "D4", "E4", "A4"],
    ]
    for bi, v in enumerate(voicings):
        strings.swell(bi * 3, 2.9, 56, 80, 62, vibrato=12)
        strings.chord(bi * 3, 2.85, v, 54)
        if bi in (4, 5, 6, 7):
            choir.swell(bi * 3, 2.9, 34, 72, 40, vibrato=20)
            choir.chord(bi * 3, 2.85, v[1:], 40)
    roots = ["D2", "D2", "D2", "B1", "G2", "F#2", "E2", "A2"]
    for bi, r in enumerate(roots):
        cello.swell(bi * 3, 2.85, 62, 82, 66, vibrato=8)
        cello.note(bi * 3, 2.85, r, 58)
    return s


def build_defeat():
    # 6 s solo oboe phrase in B minor, descending
    # 54 bpm, 3/4, ~2 bars = 6.67s; use 60 bpm 3/4 2 bars = 6.0s
    s = Song("defeat", 60, 3, 2, seed=59)
    oboe = s.track(0, 68, "oboe", pan=62, vol=104, timing_ms=14, vel_jitter=6)
    # bar 1: F#5 half E5 quarter ; bar 2: D5 half B4 quarter
    for b, d, p in [(0, 2, "F#5"), (2, 1, "E5"), (3, 2, "D5"), (5, 1, "B4")]:
        oboe.note(b, d * 0.97, p, 84 - int(b))
        oboe.cc(b, 1, 6)
        oboe.cc(b + d * 0.5, 1, 34)
        oboe.cc(b + d * 0.9, 1, 16)
    # add a soft cello? brief says solo cello or oboe; keep solo
    return s


def transpose_notes(bars_notes, semitones):
    return [[(b, d, m(p) + semitones) for (b, d, p) in bar] for bar in bars_notes]


# ---------------------------------------------------------------------------
# MUSIC: caves_explore, caves_battle, caves_boss (Crystal Caves)
# ---------------------------------------------------------------------------
CAVES_HARP = {
    "Bm": ["B2", "F#3", "B3", "D4", "F#4", "B4"],
    "G": ["G2", "D3", "G3", "B3", "D4", "G4"],
    "F#m7": ["F#2", "C#3", "F#3", "A3", "C#4", "E4"],
    "Em7": ["E2", "B2", "G3", "B3", "D4", "G4"],
    "F#sus4": ["F#2", "C#3", "F#3", "B3", "C#4", "F#4"],
    "F#": ["F#2", "C#3", "F#3", "A#3", "C#4", "F#4"],
    "A": ["A2", "E3", "A3", "C#4", "E4", "A4"],
    "D": ["D2", "A2", "D3", "F#3", "A3", "D4"],
}
CAVES_STRINGS = {
    "Bm": ["B2", "F#3", "B3", "D4"],
    "G": ["G2", "D3", "G3", "B3"],
    "F#m7": ["F#2", "C#3", "A3", "E4"],
    "Em7": ["E2", "B2", "G3", "D4"],
    "F#sus4": ["F#2", "C#3", "F#3", "B3"],
    "F#": ["F#2", "C#3", "F#3", "A#3"],
    "A": ["A2", "E3", "A3", "C#4"],
    "D": ["D2", "A2", "D3", "F#3"],
}
CAVES_ROOTS = {
    "Bm": "B1", "G": "G2", "F#m7": "F#2", "Em7": "E2",
    "F#sus4": "F#2", "F#": "F#2", "A": "A2", "D": "D2",
}


def build_caves_explore():
    s = Song("caves_explore", 60, 3, 20, seed=61)
    cel = s.track(0, 8, "celesta", pan=68, vol=102, timing_ms=13, vel_jitter=5)
    glass = s.track(1, 11, "glass", pan=38, vol=80, timing_ms=11, vel_jitter=5)
    harp = s.track(2, 46, "harp", pan=52, vol=94, timing_ms=9, vel_jitter=6)
    strings = s.track(3, 48, "low strings", pan=58, vol=78, timing_ms=15, vel_jitter=4)
    cello = s.track(4, 42, "cello", pan=44, vol=72, timing_ms=13, vel_jitter=4)
    choir = s.track(5, 53, "soft choir", pan=76, vol=66, timing_ms=17, vel_jitter=4)
    wood = s.track(9, 0, "wooden", pan=72, vol=58, drum=True, timing_ms=5, vel_jitter=6)
    stone = s.track(9, 0, "stone", pan=60, vol=82, drum=True, timing_ms=6, vel_jitter=6)

    bar_chords = [["Bm"], ["Bm"]]
    bar_chords += [_split_chord(c) for c in THEME_BM_CHORDS]
    bar_chords += [["G"], ["A"]]
    bar_chords += [_split_chord(c) for c in THEME_BM_CHORDS]

    for bar, chords in enumerate(bar_chords):
        base = bar * 3
        segs = []
        if len(chords) == 2:
            segs = [(0.0, 1.5, chords[0]), (1.5, 1.5, chords[1])]
        else:
            segs = [(0.0, 3.0, chords[0])]
        part = 0 if bar < 2 else 1 if bar < 10 else 2 if bar < 12 else 3
        harp_base = {0: 50, 1: 56, 2: 54, 3: 60}[part]
        for seg_i, (start, dur, ch) in enumerate(segs):
            pat = CAVES_HARP[ch]
            if dur < 2.0:
                idxs = [0, 2, 3] if seg_i == 0 else [0, 2, 4]
                for k, ni in enumerate(idxs):
                    b = base + start + k * 0.5
                    v = harp_base + (8 if k == 0 else 0) + (4 if seg_i == 1 and k == 0 else 0)
                    harp.note(b, 0.72 if k < 2 else 0.95, pat[ni], v)
            else:
                idxs = [0, 1, 2, 3, 4, 5] if part != 2 else [0, 2, 3, 4, 5, 4]
                for k, ni in enumerate(idxs):
                    b = base + k * 0.5
                    v = harp_base + (10 if k == 0 else 0) + (4 if k in (3, 5) else 0)
                    harp.note(b, 0.55 if k < 4 else 0.92, pat[ni], v)
            # low strings pad
            swell_peak = 86 + (4 if part == 3 else 0)
            strings.swell(base + start, dur * 0.96, 60, swell_peak, 66, vibrato=10)
            strings.chord(base + start, dur * 0.94, CAVES_STRINGS[ch], 56 + (4 if part == 3 else 0))
            if part == 3:
                strings.note(base + start, dur * 0.94, m(CAVES_STRINGS[ch][3]) + 12, 34)
            # cello roots
            cello.swell(base + start, dur * 0.95, 64, 86, 68, vibrato=8)
            cello.note(base + start, dur * 0.93, CAVES_ROOTS[ch], 58)
            if part == 3 and ch in ("Em7", "F#"):
                cello.note(base + start + dur * 0.5, dur * 0.4, m(CAVES_ROOTS[ch]) + 7, 44)

        # soft choir on bars 6-9 and 16-19
        if 6 <= bar <= 9 or 16 <= bar <= 19:
            for seg_i, (start, dur, ch) in enumerate(segs):
                cv = [m(pc + "3") for pc in CHORDS[ch][:3]]
                cv = [p + 12 if p < 53 else p for p in cv]
                cv = sorted(set(cv))[:3]
                if len(cv) < 3:
                    cv.append(cv[-1] + 7)
                choir.swell(base + start, dur * 0.94, 32, 76, 38, vibrato=20)
                choir.chord(base + start, dur * 0.92, cv, 42)

        # wooden and stone percussion
        if bar == 0:
            wood.note(base + 2.0, 0.25, 77, 46)
        elif 2 <= bar <= 9:
            wood.note(base + 1.0, 0.22, 77, 40 + (4 if bar % 2 == 1 else 0))
            if bar % 2 == 1:
                wood.note(base + 2.5, 0.22, 76, 32)
        elif 10 <= bar <= 11:
            wood.note(base + 1.5, 0.22, 76, 36)
        else:
            wood.note(base + 1.0, 0.22, 77, 44 + (4 if bar % 2 == 0 else 0))
            if bar % 2 == 0:
                wood.note(base + 2.5, 0.22, 76, 34)

        stone_bars = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]
        if bar in stone_bars:
            vel = 54 + (4 if part == 3 else 0)
            stone.note(base, 0.5, 41, vel)
            stone.note(base + 0.0, 0.5, 45, vel - 12)
            stone.note(base + 2.0, 0.35, 47, 30)
        elif bar in (1, 3, 5, 7, 9, 11, 13, 15, 17, 19):
            stone.note(base + 2.5, 0.3, 45, 26)

    # glass intro foreshadows the theme opening in B minor
    for b, d, p in [(0, 2, "B4"), (2, 1, "D5"), (3, 3, "F#5")]:
        glass.note(b, d * 0.98, m(p), 52)
    # celesta theme, first pass; glass shimmers on sustained notes
    add_melody(cel, THEME_BM, 2, 3, vel=82, accent=6, legato=0.97)
    for bi, bar in enumerate(THEME_BM):
        for b, d, p in bar:
            if d >= 2:
                glass.note((2 + bi) * 3 + b, d * 0.98, m(p) + 12, 44)
    # bridge bars 10-11
    bridge = [[(0, 2, "B4"), (2, 1, "D5")], [(0, 2, "C#5"), (2, 1, "E5")]]
    for bi, bar in enumerate(bridge):
        for b, d, p in bar:
            glass.note((10 + bi) * 3 + b, d * 0.98, p, 56)
    cel.note(10 * 3 + 1.5, 1.4, "G4", 48)
    cel.note(11 * 3 + 1.5, 1.4, "A4", 48)
    # reprise: celesta + glass octave
    add_melody(cel, THEME_BM, 12, 3, vel=84, accent=6, legato=0.97)
    add_melody(glass, THEME_BM, 12, 3, transpose=12, vel=48, accent=3, legato=0.99)
    return s


CAVES_BOSS_SECTIONS = [
    ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
    ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
    ["D", "A", "Bm", "G", "D/F#", "G", "A", "A7"],
    ["Bm", "G", "Em", "F#sus4 F#", "Bm", "G", "A", "F#sus4 F#"],
    ["Bm", "Bm", "G", "Bm", "F#m", "Bm", "Em", "F#sus4 F#"],
]


def _caves_boss_chord_at(bar):
    sec = bar // 8
    return _split_chord(CAVES_BOSS_SECTIONS[sec][bar % 8])


def _build_caves_battle_base():
    s = Song("caves_battle_base", 126, 4, 32, seed=67)
    bass = s.track(0, 43, "contrabass", pan=58, vol=112, timing_ms=4.5, vel_jitter=5)
    cello = s.track(1, 42, "cello ostinato", pan=68, vol=100, timing_ms=4.5, vel_jitter=5)
    timp = s.track(2, 47, "timpani", pan=52, vol=96, timing_ms=4, vel_jitter=6)
    tromb = s.track(3, 57, "low brass", pan=74, vol=92, timing_ms=5.5, vel_jitter=6)
    horn = s.track(4, 60, "horns", pan=82, vol=74, timing_ms=8, vel_jitter=5)
    harp = s.track(5, 46, "low harp", pan=46, vol=82, timing_ms=6, vel_jitter=6)
    perc = s.track(9, 0, "taiko", pan=62, vol=110, drum=True, timing_ms=3, vel_jitter=6)
    perc2 = s.track(9, 0, "toms", pan=76, vol=94, drum=True, timing_ms=3.5, vel_jitter=6)
    wood = s.track(9, 0, "woodblock", pan=44, vol=58, drum=True, timing_ms=4, vel_jitter=6)

    prev_horn = None
    for bar in range(32):
        base = bar * 4
        parts = _battle_chord_at(bar)
        ch = parts[0]
        ch2 = parts[1] if len(parts) > 1 else parts[0]
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        tri = _triad_voicing(ch, 3)

        if section == 2:
            ost = [(0, root, 1.2, 108), (1.5, root, 0.5, 68), (2, octv, 0.9, 92),
                   (3, fifth, 0.45, 78), (3.5, root, 0.4, 70)]
            if bar >= 22:
                ost = [(0, root, .5, 104), (.5, root, .5, 72), (1, root, .5, 80), (1.5, root, .5, 70),
                       (2, octv, .5, 96), (2.5, root, .5, 74), (3, fifth, .5, 86), (3.5, root, .5, 72)]
            for b, p, d, v in ost:
                bass.note(base + b, d * 0.86, p, v)
            cello.note(base, 1.9, root + 12, 80)
            cello.note(base + 2, 1.9, fifth + 12 if ch2 == ch else root + 12, 74)
            if bar in (16, 18, 20):
                timp.note(base, 1.0, root + 12, 88)
                timp.note(base + 2.5, 1.0, fifth + 12, 70)
            elif bar in (17, 19, 21):
                timp.note(base + 1, 1.0, root + 12, 72)
                timp.note(base + 3, 0.9, fifth + 12, 78)
            elif bar == 23:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.2, root + 12, 68 + i * 8)
            tromb.swell(base, 3.8, 54, 88, 60)
            tromb.note(base, 3.7, root + 12, 64)
            tromb.note(base, 3.7, fifth + 12, 56)
            for b, note, v in [(0, 36, 112), (0, 41, 100), (1.5, 45, 74), (2, 36, 104), (2.5, 43, 86), (3.5, 47, 80)]:
                perc.note(base + b, 0.3, note, v)
            if bar in (16, 20):
                perc2.note(base, 0.4, 49, 64)
            if bar >= 22:
                for b, note, v in [(0.5, 45, 68), (1, 43, 72), (1.5, 47, 76), (2.5, 45, 72), (3, 43, 76)]:
                    perc2.note(base + b, 0.25, note, v)
            wood.note(base + 1.0, 0.25, 77, 42)
            wood.note(base + 2.75, 0.25, 76, 38)
            harp.note(base + 2.5, 0.8, tri[0], 62)
            harp.note(base + 2.75, 0.7, tri[2], 54)
        else:
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [106, 70, 82, 68, 96, 70, 86, 72]
            for i in range(8):
                bass.note(base + i * 0.5, 0.38, pat_notes[i], pat_vel[i])
            cello_notes = [root + 12, fifth + 12, octv + 12, fifth + 12]
            cello_vel = [92, 74, 88, 76]
            for i in range(4):
                cello.note(base + i, 0.78, cello_notes[i], cello_vel[i])
            timp.note(base, 0.9, root + 12, 100)
            timp.note(base + 1.5, 0.45, root + 12, 68)
            timp.note(base + 2.5, 0.8, fifth + 12, 88)
            if bar % 4 == 3:
                timp.note(base + 3.5, 0.4, root + 12, 82)
            stabs = [(0, 0.35, root + 12, fifth + 12), (1.5, 0.25, fifth + 12, root + 24),
                     (2.5, 0.3, root + 12, fifth + 12)]
            if section == 1:
                stabs = [(0, 0.3, tri[0], tri[2]), (1.5, 0.25, tri[1], tri[2]),
                         (2.5, 0.3, tri[0], tri[1]), (3.25, 0.2, tri[1], tri[2])]
            for b, d, p1, p2 in stabs:
                tromb.note(base + b, d, p1, 92)
                tromb.note(base + b, d, p2, 84)
            v = _smooth_voicing(ch, prev_horn, size=3)
            prev_horn = v
            horn.swell(base, 3.9, 56, 86, 62, vibrato=8)
            horn.chord(base, 3.85, v, 56)
            for b, note, v_ in [(0, 36, 110), (0, 41, 98), (1, 45, 72), (1.5, 43, 82),
                                (2, 36, 104), (2, 41, 94), (2.5, 45, 76), (3, 43, 84), (3.5, 47, 76)]:
                perc.note(base + b, 0.3, note, v_)
            if bar % 2 == 1:
                perc2.note(base + 3.25, 0.25, 48, 68)
                perc2.note(base + 3.75, 0.25, 50, 72)
            wood.note(base + 1.0, 0.2, 77, 42 + (4 if section == 1 else 0))
            if bar % 2 == 1:
                wood.note(base + 2.75, 0.2, 76, 36)
            for b, ni in [(0.5, 0), (1.5, 1), (2.5, 2), (3.0, 1)]:
                harp.note(base + b, 0.45, tri[ni], 52 + (6 if ni == 0 else 0))
        if bar in (0, 8, 16, 24):
            perc.note(base, 0.8, 49, 86)
            perc.note(base, 0.8, 36, 108)
    return s


def _build_caves_battle_intensity():
    s = Song("caves_battle_intensity", 126, 4, 32, seed=71)
    lead = s.track(0, 42, "cello theme", pan=56, vol=106, timing_ms=5.5, vel_jitter=6)
    glass = s.track(1, 11, "glass", pan=78, vol=82, timing_ms=8, vel_jitter=5)
    cel = s.track(2, 8, "celesta", pan=64, vol=82, timing_ms=7, vel_jitter=5)
    choir = s.track(3, 53, "soft choir", pan=66, vol=76, timing_ms=9, vel_jitter=4)
    strings = s.track(4, 48, "low strings", pan=46, vol=80, timing_ms=8, vel_jitter=5)
    brass = s.track(5, 61, "brass", pan=74, vol=88, timing_ms=5.5, vel_jitter=6)
    harp = s.track(6, 46, "harp", pan=42, vol=84, timing_ms=6, vel_jitter=6)
    perc = s.track(9, 0, "stone/metal", pan=72, vol=96, drum=True, timing_ms=3, vel_jitter=6)

    add_melody(lead, FAST_BM, 0, 4, transpose=-12, vel=90, accent=8, legato=0.94)
    add_melody(lead, BATTLE_B_MELODY, 8, 4, transpose=-12, vel=88, accent=7, legato=0.94)
    add_melody(lead, FAST_BM, 24, 4, transpose=-12, vel=94, accent=8, legato=0.94)

    # celesta doubles the B and A'' themes in its own octave
    add_melody(cel, BATTLE_B_MELODY, 8, 4, vel=70, accent=6, legato=0.95)
    add_melody(cel, FAST_BM, 24, 4, vel=74, accent=6, legato=0.95)
    for bar, notes in [(1, [(3.25, 0.3, "F#5"), (3.5, 0.3, "D5")]),
                       (5, [(3.25, 0.3, "C#5"), (3.5, 0.3, "E5")])]:
        for b, d, p in notes:
            cel.note(bar * 4 + b, d, p, 52)

    prev_ch = None
    prev_brass = None
    for bar in range(32):
        base = bar * 4
        parts = _battle_chord_at(bar)
        ch = parts[0]
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        tri = _triad_voicing(ch, 3)
        # glass shimmer
        if section in (1, 3):
            for i in range(8):
                p = [tri[0], tri[1], tri[2], tri[1]][i % 4] + 12
                glass.note(base + i * 0.5, 0.4, p, 46 + (6 if i % 4 == 0 else 0))
        elif section == 0:
            for b, ni in [(0.0, 2), (1.5, 0), (2.5, 1)]:
                glass.note(base + b, 0.8, tri[ni] + 12, 50)
        else:
            for b, ni in [(0.5, 0), (2.0, 2)]:
                glass.note(base + b, 0.9, tri[ni] + 12, 46)
        # harp arpeggios
        if section in (1, 3):
            for b, ni in [(0.25, 0), (0.75, 1), (1.25, 2), (2.25, 0), (2.75, 1), (3.25, 2)]:
                harp.note(base + b, 0.42, tri[ni] + 12, 56)
        elif section == 0:
            for b, ni in [(0.5, 0), (2.5, 2)]:
                harp.note(base + b, 0.5, tri[ni] + 12, 54)
        # choir and low strings
        if section in (2,):
            cv = _smooth_voicing(ch, prev_ch, size=3)
            prev_ch = cv
            choir.swell(base, 3.9, 38, 86, 48, vibrato=18)
            choir.chord(base, 3.85, cv, 50)
            strings.swell(base, 3.9, 50, 90, 58, vibrato=12)
            strings.chord(base, 3.85, _smooth_voicing(ch, None, size=3), 58)
            brass.swell(base, 3.8, 48, 82, 56)
            brass.chord(base, 3.75, _smooth_voicing(ch, prev_brass, size=3), 56)
            prev_brass = _smooth_voicing(ch, prev_brass, size=3)
        else:
            if bar >= 4 and bar < 8 or section in (1, 3):
                cv = _smooth_voicing(ch, None, size=3)
                choir.swell(base, 3.9, 40, 84, 50, vibrato=18)
                choir.chord(base, 3.85, cv, 52)
            if section in (1, 3):
                strings.swell(base, 3.85, 54, 84, 60)
                strings.chord(base, 3.8, _smooth_voicing(ch, None, size=2), 56)
            stab_beats = [(0, 0.3, 92), (1.5, 0.22, 82), (2.5, 0.28, 88)]
            if section == 1:
                stab_beats = [(0, 0.34, 94), (1, 0.25, 82), (2, 0.3, 88), (3, 0.25, 82)]
            hi = _smooth_voicing(ch, None, size=3)
            for b, d, v in stab_beats:
                for p in hi[:2]:
                    brass.note(base + b, d, p, v)
        # percussion
        if bar in (0, 8, 24):
            perc.note(base, 1.0, 52, 74)
            perc.note(base, 1.0, 47, 80)
        if bar in (7, 15, 23, 31):
            for b, n, v in [(3.0, 47, 82), (3.25, 48, 86), (3.5, 50, 92), (3.75, 45, 96)]:
                perc.note(base + b, 0.25, n, v)
        if section in (1, 3):
            perc.note(base + 1.75, 0.2, 50, 58)
            perc.note(base + 2.75, 0.2, 47, 62)
            perc.note(base + 1.0, 0.18, 77, 40)
            perc.note(base + 3.5, 0.18, 76, 36)
        elif section == 0 and bar % 2 == 0:
            perc.note(base + 1.75, 0.2, 50, 52)
            perc.note(base + 3.0, 0.18, 77, 38)
    return s


def _build_caves_boss_base():
    s = Song("caves_boss_base", 132, 4, 40, seed=73)
    bass = s.track(0, 43, "contrabass", pan=58, vol=114, timing_ms=3.5, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=104, timing_ms=3.5, vel_jitter=5)
    timp = s.track(2, 47, "timpani", pan=50, vol=102, timing_ms=3.5, vel_jitter=6)
    tromb = s.track(3, 57, "trombone", pan=74, vol=98, timing_ms=4, vel_jitter=6)
    tuba = s.track(4, 58, "tuba", pan=62, vol=86, timing_ms=4, vel_jitter=5)
    horn = s.track(5, 60, "horns", pan=82, vol=78, timing_ms=8, vel_jitter=5)
    perc = s.track(9, 0, "taiko", pan=64, vol=114, drum=True, timing_ms=3, vel_jitter=6)
    perc2 = s.track(9, 0, "stone toms", pan=76, vol=96, drum=True, timing_ms=3.5, vel_jitter=6)
    wood = s.track(9, 0, "woodblock", pan=46, vol=60, drum=True, timing_ms=4, vel_jitter=6)

    prev_horn = None
    for bar in range(40):
        base = bar * 4
        parts = _caves_boss_chord_at(bar)
        ch = parts[0]
        ch2 = parts[1] if len(parts) > 1 else parts[0]
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        sec = bar // 8

        if sec == 3:
            if bar < 28:
                bass.note(base, 1.8, root, 106)
                bass.note(base + 2, 1.6, root, 80)
                bass.note(base + 3.5, 0.4, octv, 70)
            else:
                for i, (b, p, d, v) in enumerate([(0, root, 0.45, 104), (0.5, root, 0.4, 74),
                                                  (1, octv, 0.4, 88), (1.5, root, 0.4, 72),
                                                  (2, root, 0.45, 98), (2.5, fifth, 0.4, 80),
                                                  (3, octv, 0.4, 86), (3.5, root, 0.4, 76)]):
                    bass.note(base + b, d, p, v)
            cello.note(base, 1.85, root + 12, 82)
            cello.note(base + 2, 1.8, fifth + 12 if ch2 == ch else root + 12, 76)
            tromb.swell(base, 3.8, 54, 88, 60)
            tromb.note(base, 3.7, root + 12, 66)
            tromb.note(base, 3.7, fifth + 12, 58)
            if bar in (24, 26, 28, 30):
                timp.note(base, 1.0, root + 12, 90)
                timp.note(base + 2.5, 1.0, fifth + 12, 74)
            else:
                timp.note(base + 1, 1.0, root + 12, 74)
                timp.note(base + 3, 0.9, fifth + 12, 80)
            if bar == 31:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.2, root + 12, 70 + i * 8)
            for b, note, v in [(0, 36, 116), (0, 41, 102), (1.5, 43, 82), (2, 36, 110), (2.5, 45, 90), (3.5, 47, 82)]:
                perc.note(base + b, 0.35, note, v)
            wood.note(base + 0.75, 0.25, 77, 42)
            wood.note(base + 2.75, 0.25, 76, 40)
            if bar >= 28:
                for b, note, v in [(0.5, 45, 68), (1, 43, 72), (1.5, 47, 76), (3, 43, 74), (3.25, 48, 78)]:
                    perc2.note(base + b, 0.25, note, v)
        else:
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [110, 72, 86, 70, 100, 72, 90, 74]
            for i in range(8):
                bass.note(base + i * 0.5, 0.36, pat_notes[i], pat_vel[i])
            cello_notes = [root + 12, fifth + 12, octv + 12, fifth + 12]
            for i in range(4):
                cello.note(base + i, 0.8, cello_notes[i], 92 if i % 2 == 0 else 76)
            timp.note(base, 0.9, root + 12, 106)
            timp.note(base + 1.5, 0.4, root + 12, 74)
            timp.note(base + 2, 0.8, fifth + 12, 94)
            timp.note(base + 3, 0.5, root + 12, 84)
            if bar % 4 == 3:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.22, root + 12, 70 + i * 8)
            tromb.note(base, 0.4, root + 12, 96)
            tromb.note(base, 0.4, fifth + 12, 88)
            tromb.note(base + 2, 0.4, root + 12, 92)
            tromb.note(base + 2.5, 0.3, fifth + 12, 84)
            if sec in (1, 4):
                tromb.note(base + 1.5, 0.25, root + 12, 82)
                tromb.note(base + 3.25, 0.25, fifth + 12, 80)
            tuba.note(base, 0.9, root, 86)
            tuba.note(base + 2, 0.9, root, 78)
            for b, note, v in [(0, 36, 118), (0, 41, 104), (1, 45, 76), (1.5, 43, 88),
                               (2, 36, 110), (2, 41, 98), (2.5, 45, 80), (3, 43, 88), (3.5, 47, 80)]:
                perc.note(base + b, 0.3, note, v)
            if bar % 2 == 1:
                perc2.note(base + 3.25, 0.25, 48, 72)
                perc2.note(base + 3.75, 0.25, 50, 78)
            wood.note(base + 1.0, 0.2, 77, 44)
            if bar % 2 == 0:
                wood.note(base + 2.75, 0.2, 76, 38)
        v = _smooth_voicing(ch, prev_horn, size=3)
        prev_horn = v
        horn.swell(base, 3.9, 54, 86, 60, vibrato=8)
        horn.chord(base, 3.85, v, 58)
        if bar in (0, 8, 16, 24, 32):
            perc.note(base, 0.9, 49, 84)
            perc.note(base, 0.9, 36, 114)
    return s


def _build_caves_boss_intensity():
    s = Song("caves_boss_intensity", 132, 4, 40, seed=79)
    lead = s.track(0, 42, "cello lead", pan=56, vol=108, timing_ms=5.5, vel_jitter=6)
    choir_lead = s.track(1, 53, "choir lead", pan=62, vol=90, timing_ms=9, vel_jitter=4)
    choir_pad = s.track(2, 53, "choir pad", pan=70, vol=68, timing_ms=10, vel_jitter=4)
    cel = s.track(3, 8, "celesta", pan=44, vol=86, timing_ms=7, vel_jitter=5)
    glass = s.track(4, 11, "glass", pan=78, vol=78, timing_ms=9, vel_jitter=5)
    strings = s.track(5, 48, "low strings", pan=46, vol=82, timing_ms=9, vel_jitter=5)
    brass = s.track(6, 61, "brass", pan=72, vol=90, timing_ms=5.5, vel_jitter=6)
    harp = s.track(7, 46, "harp", pan=48, vol=88, timing_ms=6, vel_jitter=6)
    bells = s.track(8, 14, "tubular bells", pan=80, vol=70, timing_ms=8, vel_jitter=5)
    perc = s.track(9, 0, "toms/cymbals", pan=70, vol=98, drum=True, timing_ms=3, vel_jitter=6)

    add_melody(lead, FAST_BM, 0, 4, transpose=-12, vel=90, accent=8, legato=0.94)
    add_melody(lead, FAST_BM, 8, 4, transpose=-12, vel=94, accent=8, legato=0.94)
    add_melody(lead, BATTLE_B_MELODY, 16, 4, transpose=-12, vel=94, accent=8, legato=0.94)
    add_melody(lead, FAST_BM, 32, 4, transpose=-12, vel=98, accent=8, legato=0.94)

    add_melody(brass, FAST_BM, 8, 4, transpose=-12, vel=84, accent=6, legato=0.92)
    add_melody(brass, BATTLE_B_MELODY, 16, 4, transpose=-12, vel=84, accent=6, legato=0.92)
    add_melody(brass, FAST_BM, 32, 4, transpose=-12, vel=88, accent=6, legato=0.92)

    add_melody(cel, FAST_BM, 0, 4, vel=66, accent=5, legato=0.95)
    add_melody(cel, BATTLE_B_MELODY, 16, 4, vel=70, accent=6, legato=0.95)
    add_melody(cel, FAST_BM, 32, 4, vel=82, accent=6, legato=0.95)

    add_melody(choir_lead, FAST_BM, 8, 4, vel=72, accent=5, legato=0.96)
    add_melody(choir_lead, FAST_BM, 32, 4, vel=82, accent=6, legato=0.96)

    prev_pad = None
    prev_strings = None
    for bar in range(40):
        base = bar * 4
        parts = _caves_boss_chord_at(bar)
        ch = parts[0]
        sec = bar // 8
        tri = _triad_voicing(ch, 3)
        # choir pad and low strings
        vp = _smooth_voicing(ch, prev_pad, size=3)
        prev_pad = vp
        choir_pad.swell(base, 3.9, 38, 82, 46, vibrato=16)
        choir_pad.chord(base, 3.85, vp, 48)
        vs = _smooth_voicing(ch, prev_strings, size=3)
        prev_strings = vs
        strings.swell(base, 3.9, 52, 86, 58, vibrato=10)
        strings.chord(base, 3.85, vs, 56)
        # glass and harp textures
        if sec in (1, 4):
            for b, ni in [(0.0, 2), (0.75, 0), (1.5, 1), (2.5, 2), (3.25, 1)]:
                glass.note(base + b, 0.6, tri[ni] + 12, 50)
        elif sec == 2:
            for i in range(8):
                p = [tri[0], tri[1], tri[2], tri[1]][i % 4] + 12
                harp.note(base + i * 0.5, 0.38, p, 56 + (6 if i % 4 == 0 else 0))
            for b, ni in [(0.5, 2), (2.0, 0)]:
                glass.note(base + b, 0.9, tri[ni] + 24, 46)
        elif sec == 0:
            for b, ni in [(0.5, 0), (1.5, 1), (2.5, 2)]:
                glass.note(base + b, 0.8, tri[ni] + 12, 46)
        else:
            for b, ni in [(0.5, 0), (2.5, 2)]:
                glass.note(base + b, 0.9, tri[ni] + 12, 46)
            harp.note(base + 1.5, 0.7, tri[1], 52)
            harp.note(base + 3.0, 0.7, tri[2], 48)
        # tubular bells on strong bars
        if bar % 2 == 0 or sec == 4:
            root_name = CHORDS[ch][0]
            bells.note(base, 2.0, m(root_name + "4"), 58)
            if bar % 4 == 0:
                third = CHORDS[ch][1]
                bells.note(base, 2.0, m(third + "4"), 48)
        # harp sweeps in climax
        if sec == 4 and bar % 2 == 1:
            for b, ni in [(0.25, 0), (0.75, 1), (1.25, 2), (2.25, 0), (2.75, 1), (3.25, 2)]:
                harp.note(base + b, 0.4, tri[ni] + 12, 54)
        # percussion
        if bar in (0, 8, 16, 24, 32):
            perc.note(base, 1.0, 52, 78)
            perc.note(base, 1.0, 55, 70)
        if bar in (7, 15, 23, 31, 39):
            for b, n, v in [(3.0, 47, 84), (3.25, 48, 88), (3.5, 50, 94), (3.75, 45, 98)]:
                perc.note(base + b, 0.25, n, v)
        if sec in (1, 4):
            perc.note(base + 1.75, 0.2, 50, 62)
            perc.note(base + 2.75, 0.2, 47, 66)
            perc.note(base + 1.0, 0.18, 77, 42)
            perc.note(base + 3.5, 0.18, 76, 38)
        elif sec == 2 and bar % 2 == 0:
            perc.note(base + 1.5, 0.2, 48, 56)
            perc.note(base + 3.5, 0.18, 76, 36)
        elif sec == 3 and bar % 2 == 1:
            perc.note(base + 0.75, 0.2, 77, 40)
            perc.note(base + 2.75, 0.2, 76, 38)
    return s


# ---------------------------------------------------------------------------
# MUSIC: ember_explore, ember_battle, ember_boss (Ember Hollow, D mixolydian)
# ---------------------------------------------------------------------------
EMBER_THEME = [
    [(0, 2, "D5"), (2, 1, "F#5")],
    [(0, 3, "A5")],
    [(0, 1, "G5"), (1, 1, "A5"), (2, 1, "B5")],
    [(0, 3, "F#5")],
    [(0, 2, "E5"), (2, 1, "G5")],
    [(0, 1, "F#5"), (1, 1, "E5"), (2, 1, "D5")],
    [(0, 2, "B4"), (2, 1, "E5")],
    [(0, 3, "A4")],
]
EMBER_A_CHORDS = ["D", "D", "C", "Bm", "G", "D/F#", "Em7", "Am"]
EMBER_B_CHORDS = ["G", "D/F#", "Em", "C", "G", "D", "C", "Am"]
EMBER_BREAK_CHORDS = ["D", "D", "C", "D", "D", "C", "G", "Am"]
EMBER_FAST = [
    [(0, .5, "D5"), (.5, .5, "F#5"), (1, 1, "A5"), (2, .5, "A5"), (2.5, .5, "F#5"), (3, 1, "D5")],
    [(0, 2, "A5"), (2, .5, "F#5"), (2.5, .5, "G5"), (3, 1, "A5")],
    [(0, .5, "G5"), (.5, .5, "A5"), (1, 1, "B5"), (2, .5, "B5"), (2.5, .5, "A5"), (3, 1, "G5")],
    [(0, 2, "F#5"), (2, .5, "D5"), (2.5, .5, "E5"), (3, 1, "F#5")],
    [(0, .5, "E5"), (.5, .5, "F#5"), (1, 1, "G5"), (2, .5, "G5"), (2.5, .5, "F#5"), (3, 1, "E5")],
    [(0, .5, "F#5"), (.5, .5, "E5"), (1, 1, "D5"), (2, .5, "F#5"), (2.5, .5, "E5"), (3, 1, "D5")],
    [(0, 1, "B4"), (1, .5, "D5"), (1.5, .5, "B4"), (2, 1.5, "E5"), (3.5, .5, "D5")],
    [(0, 1.5, "A4"), (1.5, .5, "C5"), (2, 1, "A4"), (3, 1, "E5")],
]
EMBER_B_MELODY = [
    [(0, 1, "B4"), (1, 1, "D5"), (2, 1.5, "G5"), (3.5, .5, "A5")],
    [(0, 1, "A5"), (1, 1, "G5"), (2, 1, "F#5"), (3, 1, "D5")],
    [(0, 1.5, "E5"), (1.5, .5, "G5"), (2, 1, "E5"), (3, 1, "B4")],
    [(0, 1, "C5"), (1, 1, "E5"), (2, 2, "G5")],
    [(0, 1, "B4"), (1, 1, "D5"), (2, 1.5, "G5"), (3.5, .5, "A5")],
    [(0, 1, "A5"), (1, 1, "F#5"), (2, 1, "D5"), (3, 1, "F#5")],
    [(0, 1.5, "G5"), (1.5, .5, "E5"), (2, 1, "C5"), (3, 1, "E5")],
    [(0, 2, "A4"), (2, 1, "C5"), (3, 1, "E5")],
]
EMBER_DULC = {
    "D": ["D3", "A3", "D4", "F#4", "A4", "D5"],
    "C": ["C3", "G3", "C4", "E4", "G4", "C5"],
    "Bm": ["B2", "F#3", "B3", "D4", "F#4", "B4"],
    "G": ["G2", "D3", "G3", "B3", "D4", "G4"],
    "D/F#": ["F#2", "D3", "A3", "D4", "F#4", "A4"],
    "Em7": ["E2", "B2", "E3", "G3", "B3", "D4"],
    "Am": ["A2", "E3", "A3", "C4", "E4", "A4"],
    "Em": ["E2", "B2", "E3", "G3", "B3", "E4"],
}
EMBER_ROOTS = {
    "D": "D2", "C": "C2", "Bm": "B1", "G": "G2", "D/F#": "F#2",
    "Em7": "E2", "Am": "A2", "Em": "E2", "F": "F2",
}


def build_ember_explore():
    s = Song("ember_explore", 60, 3, 20, seed=141)
    dulc = s.track(0, 15, "dulcimer", pan=58, vol=108, timing_ms=9, vel_jitter=6)
    santur = s.track(5, 15, "santur", pan=66, vol=92, timing_ms=10, vel_jitter=6)
    cello = s.track(1, 42, "cello", pan=46, vol=90, timing_ms=12, vel_jitter=4)
    cello_lead = s.track(4, 42, "cello lead", pan=52, vol=82, timing_ms=12, vel_jitter=4)
    horn = s.track(2, 60, "warm horn", pan=74, vol=78, timing_ms=11, vel_jitter=4)
    brass = s.track(3, 61, "warm brass", pan=70, vol=64, timing_ms=10, vel_jitter=4)
    hand = s.track(9, 0, "hand drums", pan=60, vol=86, drum=True, timing_ms=5, vel_jitter=6)
    anvil = s.track(9, 0, "anvil/metal bowl", pan=76, vol=74, drum=True, timing_ms=4, vel_jitter=6)

    bar_chords = [["D"], ["D"]] + [[c] for c in EMBER_A_CHORDS] + [["C"], ["Am"]] + \
        [[c] for c in EMBER_A_CHORDS]
    prev_horn = None
    for bar, chords in enumerate(bar_chords):
        base = bar * 3
        ch = chords[0]
        part = 0 if bar < 2 else 1 if bar < 10 else 2 if bar < 12 else 3
        pat = EMBER_DULC[ch]
        root = EMBER_ROOTS[ch]
        # dulcimer arpeggio
        arp_vel = {0: 54, 1: 52, 2: 56, 3: 58}[part]
        arp = [0, 2, 3, 4, 5, 4] if part != 2 else [0, 2, 4, 3, 5, 4]
        for k, ni in enumerate(arp):
            if part in (1, 3) and k in (1, 3):
                continue
            b = base + k * 0.5
            v = arp_vel + (10 if k == 0 else 0) + (4 if k == 4 else 0)
            dulc.note(b, 0.62 if k < 4 else 0.95, pat[ni], v)
        # warm horn and brass pad
        v = _smooth_voicing(ch, prev_horn, size=3)
        prev_horn = v
        horn.swell(base, 2.86, 44, 78, 52, vibrato=6)
        horn.chord(base, 2.82, v, 50 + (4 if part == 3 else 0))
        if part in (0, 2, 3):
            brass.swell(base, 2.86, 32, 64, 40)
            brass.chord(base, 2.82, [p - 12 if p > 60 else p for p in v[:2]], 44 + (4 if part == 3 else 0))
        # cello root and fifth
        cello.swell(base, 2.86, 58, 84, 62, vibrato=7)
        cello.note(base, 2.82, root, 62 + (5 if part == 3 else 0))
        if part == 3:
            cello.note(base + 1.5, 1.3, m(root) + 7, 50)
        # sparse hand drum and metal off-beats
        if part == 0:
            hand.note(base, 0.4, 64, 64)
            if bar == 1:
                hand.note(base + 2.0, 0.35, 41, 48)
        elif part == 1:
            hand.note(base, 0.4, 64, 58)
            hand.note(base + 1.5, 0.3, 61, 36)
            hand.note(base + 2.0, 0.35, 41, 44)
            if bar % 2 == 0:
                anvil.note(base + 2.5, 0.3, 81, 34)
            else:
                anvil.note(base + 1.5, 0.25, 53, 34)
        elif part == 2:
            hand.note(base, 0.4, 64, 54)
            anvil.note(base + 2.0, 0.3, 81, 36)
        else:
            hand.note(base, 0.4, 64, 64)
            hand.note(base + 1.5, 0.3, 63, 44)
            hand.note(base + 2.0, 0.35, 41, 52)
            hand.note(base + 2.5, 0.3, 61, 40)
            anvil.note(base + 0.5, 0.25, 53, 38)
            if bar % 2 == 0:
                anvil.note(base + 2.5, 0.3, 81, 42)
            else:
                anvil.note(base + 1.5, 0.25, 56, 36)

    # intro dulcimer motif and bridge answers
    for b, d, p in [(0, 1.5, "D5"), (1.5, 0.5, "F#5"), (2, 1, "A5"), (3, 2, "F#5"), (5, 1, "A5")]:
        dulc.note(b, d * 0.97, m(p), 78 + (6 if b in (0, 3) else 0))
    for bi, bar in enumerate([[(0, 2, "G5"), (2, 1, "E5")], [(0, 2, "A5"), (2, 1, "E5")]]):
        for b, d, p in bar:
            dulc.note((10 + bi) * 3 + b, d * 0.97, m(p), 74)
    add_melody(dulc, EMBER_THEME, 2, 3, vel=86, accent=7, legato=0.97)
    add_melody(dulc, EMBER_THEME, 12, 3, vel=88, accent=7, legato=0.97)
    add_melody(santur, EMBER_THEME, 2, 3, vel=78, accent=5, legato=0.93)
    add_melody(santur, EMBER_THEME, 12, 3, vel=80, accent=5, legato=0.93)
    add_melody(cello_lead, EMBER_THEME, 12, 3, transpose=-12, vel=70, accent=5, legato=0.96)
    for bar, b, p in [(5, 2.72, "F#5"), (9, 2.72, "A5"), (15, 2.72, "G5"), (19, 2.72, "A5")]:
        dulc.note(bar * 3 + b, 0.16, m(p), 46)
    return s


def _ember_battle_chord_at(bar):
    if bar < 8:
        return EMBER_A_CHORDS[bar]
    if bar < 16:
        return EMBER_B_CHORDS[bar - 8]
    if bar < 24:
        return EMBER_BREAK_CHORDS[bar - 16]
    return EMBER_A_CHORDS[bar - 24]


def _build_ember_battle_base():
    s = Song("ember_battle_base", 128, 4, 32, seed=151)
    bass = s.track(0, 43, "contrabass", pan=58, vol=110, timing_ms=4.5, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=98, timing_ms=4.5, vel_jitter=5)
    tromb = s.track(2, 57, "trombone", pan=72, vol=90, timing_ms=5.0, vel_jitter=6)
    tuba = s.track(3, 58, "tuba", pan=62, vol=78, timing_ms=5.0, vel_jitter=5)
    horn = s.track(4, 60, "horns", pan=82, vol=76, timing_ms=8, vel_jitter=5)
    brass = s.track(5, 61, "warm brass", pan=70, vol=72, timing_ms=6, vel_jitter=5)
    dulc = s.track(6, 15, "dulcimer", pan=48, vol=96, timing_ms=5.5, vel_jitter=6)
    hand = s.track(9, 0, "hand drums", pan=62, vol=110, drum=True, timing_ms=3.5, vel_jitter=6)
    anvil = s.track(9, 0, "anvil/metal bowl", pan=74, vol=88, drum=True, timing_ms=3.5, vel_jitter=6)

    prev_horn = None
    prev_brass = None
    for bar in range(32):
        base = bar * 4
        ch = _ember_battle_chord_at(bar)
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        cro = m(EMBER_ROOTS[ch])
        pat = EMBER_DULC[ch]
        vh = _smooth_voicing(ch, prev_horn, size=3)
        prev_horn = vh
        vb = _smooth_voicing(ch, prev_brass, size=3)
        prev_brass = vb

        if section == 2:
            for b, p, d, v in [(0, root, 1.45, 108), (1.5, root, 0.42, 70), (2, octv, 1.1, 90),
                               (3, fifth, 0.42, 76), (3.5, root, 0.38, 68)]:
                bass.note(base + b, d * 0.88, p, v)
            cello.swell(base, 3.85, 54, 86, 58, vibrato=8)
            cello.note(base, 3.75, cro + 12, 74)
            cello.note(base, 3.75, cro + 19, 58)
            tromb.swell(base, 3.8, 52, 86, 58)
            tromb.note(base, 3.72, root + 12, 66)
            tromb.note(base, 3.72, fifth + 12, 58)
            tuba.swell(base, 3.8, 50, 82, 56)
            tuba.note(base, 3.7, root, 78)
            horn.swell(base, 3.88, 44, 78, 50, vibrato=6)
            horn.chord(base, 3.84, vh, 46)
            brass.swell(base, 3.86, 38, 70, 46)
            brass.chord(base, 3.8, vb, 42)
            for b, ni in [(0, 0), (1.5, 2), (2.5, 1), (3.0, 2)]:
                dulc.note(base + b, 0.7, pat[ni], 62 + (6 if b == 0 else 0))
            for b, note, v in [(0, 41, 110), (0, 64, 96), (1.5, 61, 66), (2.5, 41, 92), (3.5, 64, 72)]:
                hand.note(base + b, 0.35, note, v)
            for b, note, v in [(0, 53, 86), (1.5, 81, 50), (2.5, 56, 62), (3.5, 81, 44)]:
                anvil.note(base + b, 0.3, note, v)
        else:
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [106, 70, 84, 68, 96, 70, 88, 72]
            for i in range(8):
                bass.note(base + i * 0.5, 0.38, pat_notes[i], pat_vel[i])
            if section == 1:
                cello.swell(base, 3.86, 56, 88, 60, vibrato=8)
                cello.note(base, 3.78, cro + 12, 84)
                cello.note(base, 3.78, cro + 19, 70)
                cello.note(base + 2, 1.7, cro + 24, 66)
                stabs = [(0, 0.32, root + 12, fifth + 12), (2, 0.28, root + 12, fifth + 12)]
                tromb_swell = (44, 86, 54)
            else:
                cello_notes = [cro + 12, cro + 19, cro + 24, cro + 19]
                cello_vel = [92, 74, 88, 76]
                for i in range(4):
                    cello.note(base + i, 0.78, cello_notes[i], cello_vel[i] + (4 if section == 3 else 0))
                stabs = [(0, 0.34, root + 12, fifth + 12), (1.5, 0.24, fifth + 12, root + 24),
                         (2.5, 0.28, root + 12, fifth + 12)]
                tromb_swell = (52, 88, 58)
            tromb.swell(base, 3.86, *tromb_swell)
            tromb.chord(base, 3.78, [root + 12, fifth + 12], 54)
            for b, d, p1, p2 in stabs:
                tromb.note(base + b, d, p1, 92)
                tromb.note(base + b, d, p2, 82)
            tuba.note(base, 0.9, root, 84)
            tuba.note(base + 2, 0.9, root if section != 1 else fifth, 76)
            horn.swell(base, 3.88, 54, 86, 60, vibrato=7)
            horn.chord(base, 3.84, vh, 54 + (4 if section == 3 else 0))
            if section == 1:
                brass.swell(base, 3.86, 48, 88, 56)
                brass.chord(base, 3.8, vb, 52)
            else:
                brass.swell(base, 3.86, 42, 74, 50)
                brass.chord(base, 3.8, vb, 46)
            arp_idx = [0, 2, 4, 3, 2, 4, 3, 5] if section != 1 else [0, 2, 3, 4, 5, 4, 3, 2]
            for i, ni in enumerate(arp_idx):
                v = 60 + (12 if i in (0, 4) else 0) + (4 if section == 3 else 0)
                dulc.note(base + i * 0.5, 0.36, pat[ni], v)
            if section == 1:
                groove = [(0, 41, 96), (0, 64, 96), (0.5, 61, 58), (1, 63, 76), (1.5, 64, 66),
                          (2, 41, 88), (2, 64, 90), (2.5, 61, 60), (3, 63, 78), (3.5, 66, 68)]
            else:
                groove = [(0, 41, 104), (0, 64, 104), (0.5, 61, 62), (1, 63, 82), (1.5, 64, 70),
                          (2, 41, 98), (2, 64, 98), (2.5, 61, 64), (3, 63, 84), (3.5, 64, 74)]
                if section == 3 and bar % 2 == 1:
                    groove += [(3.75, 66, 72)]
            for b, note, v in groove:
                hand.note(base + b, 0.28, note, v)
            if section == 1:
                for b, note, v in [(0.5, 53, 54), (1.5, 81, 42), (2.5, 53, 52), (3.5, 81, 40)]:
                    anvil.note(base + b, 0.28, note, v)
            else:
                for b, note, v in [(0.5, 53, 62), (1.5, 81, 46), (2.5, 56, 52), (3.5, 81, 44)]:
                    anvil.note(base + b, 0.28, note, v + (4 if section == 3 else 0))
        if bar in (0, 8, 16, 24):
            hand.note(base, 0.8, 41, 112)
            hand.note(base, 0.8, 64, 104)
            anvil.note(base, 0.8, 53, 96)
            anvil.note(base, 0.8, 81, 64)
    return s


def _build_ember_battle_intensity():
    s = Song("ember_battle_intensity", 128, 4, 32, seed=157)
    lead = s.track(0, 42, "cello lead", pan=56, vol=106, timing_ms=5.5, vel_jitter=6)
    horn_lead = s.track(1, 60, "horn lead", pan=64, vol=86, timing_ms=7, vel_jitter=5)
    brass = s.track(2, 61, "warm brass", pan=74, vol=86, timing_ms=5.5, vel_jitter=5)
    dulc = s.track(3, 15, "dulcimer", pan=46, vol=92, timing_ms=6.5, vel_jitter=6)
    strings = s.track(4, 48, "warm strings", pan=50, vol=76, timing_ms=9, vel_jitter=5)
    horn_pad = s.track(5, 60, "horn pad", pan=80, vol=70, timing_ms=9, vel_jitter=5)
    hand = s.track(9, 0, "hand drums", pan=68, vol=96, drum=True, timing_ms=3.5, vel_jitter=6)
    anvil = s.track(9, 0, "anvil/metal bowl", pan=44, vol=92, drum=True, timing_ms=3, vel_jitter=6)

    add_melody(lead, EMBER_FAST, 0, 4, transpose=-12, vel=90, accent=8, legato=0.94)
    add_melody(lead, EMBER_B_MELODY, 8, 4, transpose=-12, vel=88, accent=7, legato=0.94)
    add_melody(lead, EMBER_FAST, 24, 4, transpose=-12, vel=94, accent=8, legato=0.94)
    add_melody(horn_lead, EMBER_FAST, 0, 4, transpose=-12, vel=68, accent=5, legato=0.95)
    add_melody(horn_lead, EMBER_B_MELODY, 8, 4, transpose=-12, vel=70, accent=5, legato=0.95)
    add_melody(horn_lead, EMBER_FAST, 24, 4, transpose=-12, vel=76, accent=6, legato=0.95)
    add_melody(dulc, EMBER_B_MELODY, 8, 4, vel=72, accent=6, legato=0.95)
    add_melody(dulc, EMBER_FAST, 24, 4, vel=76, accent=6, legato=0.95)

    prev_strings = None
    prev_pad = None
    for bar in range(32):
        base = bar * 4
        ch = _ember_battle_chord_at(bar)
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        pat = EMBER_DULC[ch]
        vs = _smooth_voicing(ch, prev_strings, size=3)
        prev_strings = vs
        vp = _smooth_voicing(ch, prev_pad, size=3)
        prev_pad = vp
        if section == 2:
            sust = [("A4", 3.2), ("F#4", 3.2), ("E4", 3.2), ("D4", 3.2),
                    ("F#4", 3.2), ("E4", 3.2), ("G4", 3.2), ("A4", 3.2)][bar - 16]
            lead.note(base, sust[1], m(sust[0]), 74)
            lead.swell(base, 3.2, 60, 84, 64, vibrato=10)
        if section in (1, 2, 3):
            strings.swell(base, 3.88, 48, 84, 56, vibrato=9)
            strings.chord(base, 3.84, vs, 54)
        horn_pad.swell(base, 3.88, 40, 78, 48, vibrato=6)
        horn_pad.chord(base, 3.84, vp, 46)
        if section in (0, 3):
            idx = [1, 3, 4, 3, 2, 4, 3, 5] if section == 3 else [1, 3, 4, 3]
            step = 0.5 if section == 3 else 1.0
            for i, ni in enumerate(idx):
                b = base + i * step
                v = 58 + (8 if i % 4 == 0 else 0) + (4 if section == 3 else 0)
                dulc.note(b, 0.34 if step == 0.5 else 0.55, pat[ni], v)
        elif section == 1:
            for i, ni in enumerate([2, 4, 3, 5, 4, 3, 4, 5]):
                dulc.note(base + i * 0.5, 0.36, pat[ni], 60 + (8 if i % 4 == 0 else 0))
        else:
            for i, ni in enumerate([1, 3, 4, 5]):
                dulc.note(base + 2 + i * 0.5, 0.5, pat[ni], 62)
        hi = _smooth_voicing(ch, None, size=3)
        if section == 2:
            brass.swell(base, 3.86, 46, 84, 54)
            brass.chord(base, 3.8, hi, 50)
        elif section == 1:
            brass.swell(base, 3.86, 50, 90, 58)
            brass.chord(base, 3.8, hi, 56)
            for p in hi[-2:]:
                brass.note(base + 3.5, 0.22, p + 12, 76)
        else:
            for b, d, v in [(0, 0.32, 92), (1.5, 0.22, 80), (2.5, 0.28, 86)]:
                for p in hi[:2]:
                    brass.note(base + b, d, p, v)
            brass.swell(base, 3.86, 42, 74, 50)
            brass.chord(base, 3.8, hi, 46)
        if section in (0, 3):
            hand.note(base + 1.75, 0.22, 63, 64)
            hand.note(base + 2.75, 0.22, 61, 58)
            if bar % 2 == 0:
                hand.note(base + 3.75, 0.2, 66, 62)
            anvil.note(base + 0.75, 0.2, 81, 46)
            anvil.note(base + 2.0, 0.2, 53, 48)
        elif section == 1:
            hand.note(base + 0.25, 0.2, 61, 56)
            hand.note(base + 1.25, 0.2, 63, 60)
            hand.note(base + 2.25, 0.2, 61, 56)
            hand.note(base + 3.25, 0.2, 66, 62)
            anvil.note(base + 1.0, 0.18, 81, 44)
            anvil.note(base + 2.0, 0.18, 53, 46)
        else:
            if bar % 2 == 0:
                anvil.note(base, 0.8, 81, 64)
            hand.note(base + 1.5, 0.25, 64, 60)
            hand.note(base + 3.0, 0.22, 61, 54)
        if bar in (0, 8, 24):
            anvil.note(base, 0.9, 53, 92)
            anvil.note(base, 0.9, 81, 70)
        if bar in (7, 15, 23, 31):
            for b, n, v in [(3.0, 66, 70), (3.25, 61, 68), (3.5, 63, 76), (3.75, 64, 82)]:
                hand.note(base + b, 0.2, n, v)
    return s


EMBER_BOSS_SECTIONS = [
    EMBER_A_CHORDS,
    EMBER_A_CHORDS,
    EMBER_B_CHORDS,
    EMBER_BREAK_CHORDS,
    EMBER_A_CHORDS,
]


def _ember_boss_chord_at(bar):
    return EMBER_BOSS_SECTIONS[bar // 8][bar % 8]


def _build_ember_boss_base():
    s = Song("ember_boss_base", 132, 4, 40, seed=163)
    bass = s.track(0, 43, "contrabass", pan=58, vol=98, timing_ms=3.5, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=90, timing_ms=3.5, vel_jitter=5)
    timp = s.track(2, 47, "timpani", pan=50, vol=88, timing_ms=3.5, vel_jitter=6)
    tromb = s.track(3, 57, "trombone", pan=74, vol=84, timing_ms=4, vel_jitter=6)
    tuba = s.track(4, 58, "tuba", pan=62, vol=74, timing_ms=4, vel_jitter=5)
    horn = s.track(5, 60, "horns", pan=82, vol=68, timing_ms=8, vel_jitter=5)
    dulc = s.track(6, 15, "dulcimer", pan=46, vol=80, timing_ms=5.5, vel_jitter=6)
    hand = s.track(9, 0, "hand drums", pan=64, vol=96, drum=True, timing_ms=3, vel_jitter=6)
    anvil = s.track(9, 0, "anvil/metal bowl", pan=76, vol=80, drum=True, timing_ms=3, vel_jitter=6)

    prev_horn = None
    for bar in range(40):
        base = bar * 4
        ch = _ember_boss_chord_at(bar)
        sec = bar // 8
        root = _bass_root(ch, 1)
        fifth = root + 7
        octv = root + 12
        cro = m(EMBER_ROOTS[ch])
        pat = EMBER_DULC[ch]
        v = _smooth_voicing(ch, prev_horn, size=3)
        prev_horn = v
        if sec == 3:
            bass.note(base, 1.9, root, 110)
            bass.note(base + 2, 1.7, root, 88)
            bass.note(base + 3.5, 0.4, octv, 70)
            cello.swell(base, 3.8, 56, 88, 60, vibrato=8)
            cello.note(base, 3.72, cro + 12, 80)
            cello.note(base, 3.72, cro + 19, 62)
            tromb.swell(base, 3.8, 54, 90, 60)
            tromb.note(base, 3.7, root + 12, 68)
            tromb.note(base, 3.7, fifth + 12, 58)
            tuba.swell(base, 3.8, 52, 86, 58)
            tuba.note(base, 3.7, root, 84)
            horn.swell(base, 3.88, 46, 80, 52, vibrato=6)
            horn.chord(base, 3.84, v, 46)
            timp.note(base, 1.1, root + 12, 112)
            timp.note(base + 2.5, 0.9, fifth + 12, 84)
            if bar == 31:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.2, root + 12, 74 + i * 8)
            for b, ni, d, vv in [(0, 0, 0.8, 64), (1.5, 2, 0.7, 56), (2.5, 4, 0.9, 60), (3.25, 3, 0.5, 48)]:
                dulc.note(base + b, d, pat[ni], vv)
            for b, note, vv in [(0, 41, 118), (0, 64, 102), (2, 41, 106), (2.5, 61, 64), (3.5, 43, 76)]:
                hand.note(base + b, 0.35, note, vv)
            for b, note, vv in [(0, 53, 100), (1.5, 81, 56), (2.5, 56, 66), (3.5, 81, 48)]:
                anvil.note(base + b, 0.35, note, vv)
        else:
            if sec == 2:
                pat_notes = [root, root, fifth, root, octv, root, fifth, octv]
                pat_vel = [104, 70, 82, 68, 92, 70, 86, 74]
            else:
                pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
                pat_vel = [110, 72, 86, 70, 100, 72, 90, 74]
            if sec == 1:
                pat_vel = [112, 76, 90, 74, 102, 76, 92, 78]
            for i in range(8):
                bass.note(base + i * 0.5, 0.36, pat_notes[i], pat_vel[i])
            cello_notes = [cro + 12, cro + 19, cro + 24, cro + 19]
            for i in range(4):
                cello.note(base + i, 0.8, cello_notes[i], (92 if i % 2 == 0 else 76) + (4 if sec in (1, 4) else 0))
            if sec == 2:
                timp_notes = [(0, root + 12, 100), (2, fifth + 12, 88), (3, root + 12, 76)]
            else:
                timp_notes = [(0, root + 12, 106), (1.5, root + 12, 74), (2, fifth + 12, 94), (3, root + 12, 84)]
                if sec in (1, 4):
                    timp_notes.append((3.5, fifth + 12, 76))
            for b, p, vv in timp_notes:
                timp.note(base + b, 0.65, p, vv)
            if bar % 4 == 3:
                for i in range(4):
                    timp.note(base + 3 + i * 0.25, 0.2, root + 12, 70 + i * 8)
            tromb.note(base, 0.42, root + 12, 96)
            tromb.note(base, 0.42, fifth + 12, 86)
            tromb.note(base + 2, 0.4, root + 12, 92)
            tromb.note(base + 2.5, 0.3, fifth + 12, 84)
            if sec in (1, 4):
                tromb.note(base + 1.5, 0.25, root + 12, 82)
                tromb.note(base + 3.25, 0.25, fifth + 12, 80)
            tuba.note(base, 0.9, root, 84)
            tuba.note(base + 2, 0.9, root, 78)
            horn.swell(base, 3.88, 54, 86, 60, vibrato=7)
            horn.chord(base, 3.84, v, 56 + (4 if sec in (1, 4) else 0))
            if sec == 2:
                for i, ni in enumerate([0, 2, 3, 4, 5, 4, 3, 2]):
                    dulc.note(base + i * 0.5, 0.42, pat[ni], 58 + (8 if i in (0, 4) else 0))
            else:
                if sec in (1, 4):
                    idx = [0, 2, 4, 5, 3, 4, 5, 3, 4, 5, 3, 4, 5, 4, 3, 2]
                    step = 0.25
                else:
                    idx = [0, 2, 3, 4, 5, 4, 3, 2]
                    step = 0.5
                for i, ni in enumerate(idx):
                    vv = 56 + (10 if i % 4 == 0 else 0) + (4 if sec == 4 else 0)
                    dulc.note(base + i * step, 0.3 if step == 0.25 else 0.45, pat[ni], vv)
            if sec == 2:
                groove = [(0, 41, 104), (0, 64, 100), (0.5, 61, 60), (1, 63, 78), (1.5, 64, 68),
                          (2, 41, 96), (2, 64, 92), (2.5, 61, 62), (3, 63, 80), (3.5, 66, 70)]
            else:
                groove = [(0, 41, 112), (0, 64, 108), (0.75, 61, 66), (1.25, 64, 74), (1.5, 41, 96),
                          (2, 41, 106), (2, 64, 100), (2.5, 63, 82), (3, 41, 94), (3.25, 61, 70),
                          (3.5, 64, 82), (3.75, 43, 78)]
                if sec == 4:
                    groove += [(1.75, 66, 68), (2.75, 66, 70)]
            for b, note, vv in groove:
                hand.note(base + b, 0.3, note, vv)
            if sec == 2:
                for b, note, vv in [(0.5, 53, 58), (1.5, 81, 44), (2.5, 53, 56), (3.5, 81, 42)]:
                    anvil.note(base + b, 0.3, note, vv)
            else:
                for b, note, vv in [(0.5, 53, 70), (1.5, 81, 52), (2.5, 56, 60), (3.5, 81, 50)]:
                    anvil.note(base + b, 0.3, note, vv + (4 if sec in (1, 4) else 0))
        if bar in (0, 8, 16, 24, 32):
            timp.note(base, 1.0, root + 12, 112)
            hand.note(base, 0.9, 41, 118)
            hand.note(base, 0.9, 64, 108)
            anvil.note(base, 0.9, 53, 104)
            anvil.note(base, 0.9, 81, 74)
    return s


def _build_ember_boss_intensity():
    s = Song("ember_boss_intensity", 132, 4, 40, seed=167)
    lead = s.track(0, 42, "cello lead", pan=56, vol=116, timing_ms=5.5, vel_jitter=6)
    horn_lead = s.track(1, 60, "horn lead", pan=62, vol=98, timing_ms=7, vel_jitter=5)
    brass = s.track(2, 61, "warm brass", pan=74, vol=104, timing_ms=5.5, vel_jitter=6)
    dulc = s.track(3, 15, "dulcimer", pan=46, vol=104, timing_ms=6, vel_jitter=6)
    strings = s.track(4, 48, "warm strings", pan=50, vol=96, timing_ms=9, vel_jitter=5)
    horn_pad = s.track(5, 60, "horn pad", pan=82, vol=84, timing_ms=9, vel_jitter=5)
    hand = s.track(9, 0, "hand drums", pan=70, vol=108, drum=True, timing_ms=3, vel_jitter=6)
    anvil = s.track(9, 0, "anvil/metal bowl", pan=44, vol=104, drum=True, timing_ms=3, vel_jitter=6)

    add_melody(lead, EMBER_FAST, 0, 4, transpose=-12, vel=90, accent=8, legato=0.94)
    add_melody(lead, EMBER_FAST, 8, 4, transpose=-12, vel=94, accent=8, legato=0.94)
    add_melody(lead, EMBER_B_MELODY, 16, 4, transpose=-12, vel=94, accent=8, legato=0.94)
    add_melody(lead, EMBER_FAST, 32, 4, transpose=-12, vel=98, accent=8, legato=0.94)
    add_melody(horn_lead, EMBER_FAST, 0, 4, transpose=-12, vel=68, accent=5, legato=0.95)
    add_melody(horn_lead, EMBER_FAST, 8, 4, transpose=-12, vel=72, accent=5, legato=0.95)
    add_melody(horn_lead, EMBER_B_MELODY, 16, 4, transpose=-12, vel=74, accent=5, legato=0.95)
    add_melody(horn_lead, EMBER_FAST, 32, 4, transpose=-12, vel=80, accent=6, legato=0.95)
    add_melody(dulc, EMBER_FAST, 8, 4, vel=68, accent=5, legato=0.95)
    add_melody(dulc, EMBER_B_MELODY, 16, 4, vel=74, accent=6, legato=0.95)
    add_melody(dulc, EMBER_FAST, 32, 4, vel=78, accent=6, legato=0.95)

    prev_strings = None
    prev_pad = None
    for bar in range(40):
        base = bar * 4
        ch = _ember_boss_chord_at(bar)
        sec = bar // 8
        pat = EMBER_DULC[ch]
        vs = _smooth_voicing(ch, prev_strings, size=3)
        prev_strings = vs
        vp = _smooth_voicing(ch, prev_pad, size=3)
        prev_pad = vp
        if sec == 3:
            sust = [("A4", 3.2), ("F#4", 3.2), ("G4", 3.2), ("F#4", 3.2),
                    ("A4", 3.2), ("E4", 3.2), ("B4", 3.2), ("A4", 3.2)][bar - 24]
            lead.note(base, sust[1], m(sust[0]), 78)
            lead.swell(base, 3.2, 60, 86, 64, vibrato=10)
        if sec in (1, 2, 3, 4):
            strings.swell(base, 3.88, 50, 88, 58, vibrato=9)
            strings.chord(base, 3.84, vs, 56 + (4 if sec == 4 else 0))
        horn_pad.swell(base, 3.88, 42, 82, 50, vibrato=6)
        horn_pad.chord(base, 3.84, vp, 48)
        if sec == 0:
            for b, ni in [(1.0, 2), (2.0, 1), (3.0, 3)]:
                dulc.note(base + b, 0.6, pat[ni], 62)
        elif sec == 1:
            for i, ni in enumerate([2, 4, 3, 5, 4, 3, 4, 5]):
                dulc.note(base + i * 0.5, 0.34, pat[ni], 60 + (8 if i % 4 == 0 else 0))
        elif sec == 2:
            for i, ni in enumerate([1, 3, 4, 5]):
                dulc.note(base + 2 + i * 0.5, 0.5, pat[ni], 64)
        elif sec == 3:
            for b, ni, d, vv in [(0, 0, 0.9, 68), (1.5, 2, 0.7, 58), (2.5, 4, 0.9, 62), (3.25, 3, 0.5, 50)]:
                dulc.note(base + b, d, pat[ni], vv)
        else:
            for i, ni in enumerate([1, 3, 4, 3, 2, 4, 3, 5]):
                dulc.note(base + i * 0.5, 0.34, pat[ni], 64 + (8 if i % 4 == 0 else 0))
        hi = _smooth_voicing(ch, None, size=3)
        if sec == 0:
            for b, d, vv in [(0, 0.3, 84), (2, 0.28, 78)]:
                for p in hi[:2]:
                    brass.note(base + b, d, p, vv)
            brass.swell(base, 3.86, 40, 72, 48)
            brass.chord(base, 3.8, hi, 44)
        elif sec in (1, 4):
            stabs = [(0, 0.32, 92), (1.5, 0.24, 82), (2.5, 0.28, 88)]
            if sec == 4:
                stabs.append((3.25, 0.22, 78))
            for b, d, vv in stabs:
                for p in hi[:2]:
                    brass.note(base + b, d, p, vv)
            brass.swell(base, 3.86, 48, 88, 56)
            brass.chord(base, 3.8, hi, 52)
        elif sec == 2:
            brass.swell(base, 3.86, 52, 92, 60)
            brass.chord(base, 3.8, hi, 58)
            for p in hi[-2:]:
                brass.note(base + 3.5, 0.22, p + 12, 78)
        else:
            brass.swell(base, 3.86, 46, 84, 54)
            brass.chord(base, 3.8, hi, 52)
        if sec == 3:
            if bar % 2 == 0:
                anvil.note(base, 0.8, 81, 66)
            hand.note(base + 1.5, 0.25, 64, 62)
            hand.note(base + 3.0, 0.22, 61, 56)
        elif sec == 2:
            hand.note(base + 0.25, 0.2, 61, 58)
            hand.note(base + 1.25, 0.2, 63, 62)
            hand.note(base + 2.25, 0.2, 61, 58)
            hand.note(base + 3.25, 0.2, 66, 64)
            anvil.note(base + 1.0, 0.18, 81, 46)
            anvil.note(base + 2.0, 0.18, 53, 48)
        else:
            hand.note(base + 1.75, 0.22, 63, 66)
            hand.note(base + 2.75, 0.22, 61, 60)
            anvil.note(base + 0.75, 0.2, 81, 48)
            anvil.note(base + 2.0, 0.2, 53, 50)
            if bar % 2 == 0:
                hand.note(base + 3.75, 0.2, 66, 64)
        if bar in (0, 8, 16, 24, 32):
            anvil.note(base, 0.9, 53, 96)
            anvil.note(base, 0.9, 81, 72)
        if bar in (7, 15, 23, 31, 39):
            for b, n, vv in [(3.0, 66, 74), (3.25, 61, 72), (3.5, 63, 80), (3.75, 64, 86)]:
                hand.note(base + b, 0.2, n, vv)
    return s


# ---------------------------------------------------------------------------
# MUSIC: frost_explore, frost_battle, frost_boss (Frostpeak Summit, D lydian)
# ---------------------------------------------------------------------------
FROST_THEME = [
    [(0, 2, "D5"), (2, 1, "F#5")],
    [(0, 3, "A5")],
    [(0, 1, "G#5"), (1, 1, "A5"), (2, 1, "B5")],
    [(0, 3, "F#5")],
    [(0, 2, "E5"), (2, 1, "G#5")],
    [(0, 1, "F#5"), (1, 1, "E5"), (2, 1, "D5")],
    [(0, 2, "B4"), (2, 1, "E5")],
    [(0, 3, "A4")],
]
FROST_A_CHORDS = ["D", "D", "E/D", "Bm", "E", "D/F#", "Em7", "A"]
FROST_B_CHORDS = ["D", "A", "Bm", "E", "D/F#", "G", "E", "A"]
FROST_BREAK_CHORDS = ["D", "D", "E", "E", "Bm", "D/F#", "Em7", "A"]
FROST_BOSS_B_CHORDS = ["Bm", "Bm", "E", "E", "D", "D/F#", "E", "A"]
FROST_FAST = [
    [(0, .5, "D5"), (.5, .5, "F#5"), (1, 1, "A5"), (2, .5, "A5"), (2.5, .5, "F#5"), (3, 1, "D5")],
    [(0, 2, "A5"), (2, .5, "F#5"), (2.5, .5, "G#5"), (3, 1, "A5")],
    [(0, .5, "G#5"), (.5, .5, "A5"), (1, 1, "B5"), (2, .5, "B5"), (2.5, .5, "A5"), (3, 1, "G#5")],
    [(0, 2, "F#5"), (2, .5, "D5"), (2.5, .5, "E5"), (3, 1, "F#5")],
    [(0, .5, "E5"), (.5, .5, "F#5"), (1, 1, "G#5"), (2, .5, "G#5"), (2.5, .5, "F#5"), (3, 1, "E5")],
    [(0, .5, "F#5"), (.5, .5, "E5"), (1, 1, "D5"), (2, .5, "F#5"), (2.5, .5, "E5"), (3, 1, "D5")],
    [(0, 1, "B4"), (1, .5, "D5"), (1.5, .5, "B4"), (2, 1.5, "E5"), (3.5, .5, "D5")],
    [(0, 1.5, "A4"), (1.5, .5, "C#5"), (2, 1, "A4"), (3, 1, "E5")],
]
FROST_B_MELODY = [
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 1, "D5"), (3, 1, "F#5")],
    [(0, 1, "E5"), (1, 1, "C#5"), (2, 1, "A4"), (3, 1, "C#5")],
    [(0, 1, "D5"), (1, 1, "F#5"), (2, 1, "B4"), (3, 1, "D5")],
    [(0, 1, "E5"), (1, 1, "G#5"), (2, 1.5, "B5"), (3.5, .5, "A5")],
    [(0, 1, "F#5"), (1, 1, "A5"), (2, 1, "D5"), (3, 1, "F#5")],
    [(0, 1, "G5"), (1, 1, "B5"), (2, 1, "D6"), (3, 1, "B5")],
    [(0, 1, "G#5"), (1, 1, "B5"), (2, 1, "E5"), (3, 1, "G#5")],
    [(0, 1.5, "A5"), (1.5, .5, "E5"), (2, 1, "C#5"), (3, 1, "A4")],
]
FROST_BOSS_B_MELODY = [
    [(0, 2, "B4"), (2, 1, "D5")],
    [(0, 3, "F#5")],
    [(0, 1, "E5"), (1, 1, "G#5"), (2, 1, "B5")],
    [(0, 3, "A5")],
    [(0, 2, "F#5"), (2, 1, "D5")],
    [(0, 1, "E5"), (1, 1, "F#5"), (2, 1, "A5")],
    [(0, 2, "B5"), (2, 1, "G#5")],
    [(0, 3, "A5")],
]
FROST_BOSS_CLIMAX = [
    [(0, 1, "D5"), (1, 1, "F#5"), (2, 1, "A5")],
    [(0, 3, "B5")],
    [(0, 1, "A5"), (1, 1, "G#5"), (2, 1, "A5")],
    [(0, 2, "F#5"), (2, 1, "D5")],
    [(0, 1, "E5"), (1, 1, "G#5"), (2, 1, "B5")],
    [(0, 2, "A5"), (2, 1, "F#5")],
    [(0, 2, "E5"), (2, 1, "B4")],
    [(0, 3, "A4")],
]
FROST_ARP = {
    "D": ["D3", "A3", "D4", "F#4", "A4", "D5"],
    "E/D": ["D3", "B3", "E4", "G#4", "B4", "E5"],
    "Bm": ["B2", "F#3", "B3", "D4", "F#4", "B4"],
    "E": ["E3", "B3", "E4", "G#4", "B4", "E5"],
    "D/F#": ["F#2", "D3", "A3", "D4", "F#4", "A4"],
    "Em7": ["E2", "B2", "G3", "B3", "D4", "G4"],
    "A": ["A2", "E3", "A3", "C#4", "E4", "A4"],
    "G": ["G2", "D3", "G3", "B3", "D4", "G4"],
}
FROST_ROOTS = {
    "D": "D2", "E/D": "D2", "Bm": "B1", "E": "E2", "D/F#": "F#2",
    "Em7": "E2", "A": "A2", "G": "G2",
}


def build_frost_explore():
    s = Song("frost_explore", 60, 3, 20, seed=181)
    cel = s.track(0, 8, "celesta", pan=70, vol=112, timing_ms=10, vel_jitter=5)
    flute = s.track(1, 73, "low wooden flute", pan=48, vol=96, timing_ms=12, vel_jitter=5)
    glass = s.track(2, 89, "glass pad", pan=34, vol=84, timing_ms=15, vel_jitter=4)
    shimmer = s.track(3, 11, "glass shimmer", pan=84, vol=78, timing_ms=11, vel_jitter=5)
    strings = s.track(4, 48, "bowed high strings", pan=58, vol=76, timing_ms=14, vel_jitter=4)
    bell = s.track(5, 14, "copper bell", pan=92, vol=66, timing_ms=13, vel_jitter=4)
    frame = s.track(9, 0, "frame drum", pan=62, vol=82, drum=True, timing_ms=6, vel_jitter=6)

    bar_chords = [["D"], ["D"]] + [[c] for c in FROST_A_CHORDS] + [["E"], ["A"]] + \
        [[c] for c in FROST_A_CHORDS]
    prev_pad = None
    prev_str = None
    for bar, chords in enumerate(bar_chords):
        base = bar * 3
        ch = chords[0]
        part = 0 if bar < 2 else 1 if bar < 10 else 2 if bar < 12 else 3
        pat = FROST_ARP[ch]
        vp = _smooth_voicing(ch, prev_pad, size=3)
        prev_pad = vp
        vs = _smooth_voicing(ch, prev_str, size=3)
        prev_str = vs
        if part == 0:
            continue
        if bar == 11:
            continue
        if part == 2:
            glass.swell(base, 2.86, 34, 66, 40, vibrato=4)
            glass.chord(base, 2.82, vp, 42)
            for b, ni in [(0, 2), (1, 4), (2, 5)]:
                shimmer.note(base + b, 0.6, pat[ni], 44)
            continue
        # glass harmonica-like pad, with breaths: bars 6 and 18 rest the pad
        pad_on = bar not in (6, 18)
        if pad_on:
            glass.swell(base, 2.86, 36 + (4 if part == 3 else 0), 68 + (6 if part == 3 else 0), 42, vibrato=3)
            glass.chord(base, 2.82, vp, 44 + (4 if part == 3 else 0))
        # sparse glass shimmer
        if part == 1:
            if bar % 2 == 0:
                for b, ni in [(0, 3), (1, 4), (2, 5)]:
                    shimmer.note(base + b, 0.55, pat[ni], 46)
        else:
            for b, ni in [(0.5, 2), (1.5, 3), (2.5, 4)]:
                shimmer.note(base + b, 0.5, pat[ni], 52)
        # low wooden flute: sustained low roots / fifths in the first pass
        if part == 1 and bar in (3, 5, 7, 9):
            flute.note(base, 2.7, pat[0], 54)
            flute.note(base + 1.5, 1.2, pat[1], 46)
        # bowed high strings enter in the reprise
        if part == 3 and bar >= 14:
            strings.swell(base, 2.85, 40, 74, 44, vibrato=18)
            strings.chord(base, 2.8, [p + 12 for p in vs[:2]], 48)
        # soft frame drum
        if part == 1:
            if bar == 2:
                frame.note(base, 0.4, 64, 50)
            elif bar == 4:
                frame.note(base, 0.4, 41, 50)
                frame.note(base + 2.0, 0.3, 64, 42)
            elif bar == 6:
                frame.note(base, 0.4, 64, 48)
            elif bar == 8:
                frame.note(base, 0.4, 41, 52)
                frame.note(base + 2.0, 0.3, 64, 44)
        else:
            if bar % 2 == 0:
                frame.note(base, 0.45, 41 if bar % 4 == 2 else 64, 56)
                frame.note(base + 2.0, 0.32, 64 if bar % 4 == 2 else 61, 42)
            else:
                frame.note(base, 0.4, 64, 52)
                if bar % 4 == 1:
                    frame.note(base + 1.5, 0.28, 61, 38)
        # far copper bell on some bars
        if bar in (0, 4, 8, 12, 16, 18):
            bp = {"D": "A4", "E/D": "B4", "Bm": "F#4", "E": "B4", "D/F#": "A4",
                  "Em7": "B4", "A": "E4"}[ch]
            bell.note(base, 2.6, bp, 46 if bar in (0, 12) else 42)

    # intro: a single soft celesta motif on bar 1 (bar 0 is bell only)
    cel.note(3, 1.2, "D5", 58)
    cel.note(4.5, 1.4, "F#5", 52)
    # theme: celesta bars 2-9, celesta + low flute octave below bars 12-19
    add_melody(cel, FROST_THEME, 2, 3, vel=84, accent=7, legato=0.98)
    add_melody(cel, FROST_THEME, 12, 3, vel=86, accent=7, legato=0.98)
    add_melody(flute, FROST_THEME, 12, 3, transpose=-12, vel=80, accent=6, legato=0.96)
    # bridge bar 10 (bar 11 is a full bar of silence)
    for b, d, p, v in [(0, 1.6, "G#5", 68), (1.7, 1.1, "B5", 60)]:
        cel.note(10 * 3 + b, d, p, v)
    flute.note(10 * 3, 2.6, "E3", 52)
    # grace ornaments in the reprise
    for bar, b, p in [(14, 2.72, "F#5"), (16, 2.72, "E5"), (18, 2.72, "A4")]:
        cel.note(bar * 3 + b, 0.15, p, 44)
    return s


def _frost_battle_chord_at(bar):
    if bar < 8:
        return FROST_A_CHORDS[bar]
    if bar < 16:
        return FROST_B_CHORDS[bar - 8]
    if bar < 24:
        return FROST_BREAK_CHORDS[bar - 16]
    return FROST_A_CHORDS[bar - 24]


def _build_frost_battle_base():
    s = Song("frost_battle_base", 128, 4, 32, seed=191)
    bass = s.track(0, 43, "contrabass", pan=58, vol=102, timing_ms=4.5, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=88, timing_ms=4.5, vel_jitter=5)
    flute = s.track(2, 73, "low wooden flute", pan=50, vol=90, timing_ms=6, vel_jitter=6)
    cel = s.track(3, 8, "celesta", pan=72, vol=88, timing_ms=5.5, vel_jitter=6)
    glass = s.track(4, 89, "glass pad", pan=34, vol=78, timing_ms=9, vel_jitter=5)
    strings = s.track(5, 48, "bowed high strings", pan=44, vol=72, timing_ms=9, vel_jitter=5)
    frame = s.track(9, 0, "frame drum", pan=62, vol=102, drum=True, timing_ms=3.5, vel_jitter=6)

    prev_glass = None
    prev_str = None
    for bar in range(32):
        base = bar * 4
        ch = _frost_battle_chord_at(bar)
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        root = m(FROST_ROOTS[ch])
        if root < 26:
            root += 12
        fifth = root + 7
        octv = root + 12
        cro = root
        pat = FROST_ARP[ch]
        hi_pat = [m(p) + 12 for p in pat]
        vg = _smooth_voicing(ch, prev_glass, size=3)
        prev_glass = vg
        vs = _smooth_voicing(ch, prev_str, size=3)
        prev_str = vs

        if section == 2:
            for b, p, d, v in [(0, root, 1.45, 104), (1.5, root, 0.42, 66), (2, octv, 1.1, 86),
                               (3, fifth, 0.42, 72), (3.5, root, 0.38, 64)]:
                bass.note(base + b, d * 0.88, p, v)
            cello.swell(base, 3.85, 52, 84, 56, vibrato=8)
            cello.note(base, 3.75, cro + 12, 72)
            cello.note(base, 3.75, fifth + 12, 56)
            glass.swell(base, 3.88, 42, 78, 48, vibrato=4)
            glass.chord(base, 3.84, vg, 48)
            strings.swell(base, 3.85, 36, 70, 42, vibrato=12)
            strings.chord(base, 3.8, [p + 12 for p in vs[:2]], 42)
            flute.note(base, 1.8, pat[0], 58)
            flute.note(base + 2, 1.6, pat[2], 52)
            for b, ni in [(0, 0), (1.5, 2), (2.5, 1), (3.0, 2)]:
                cel.note(base + b, 0.7, hi_pat[ni], 58 + (6 if b == 0 else 0))
            for b, note, v in [(0, 41, 94), (0, 64, 84), (1.5, 61, 50), (2.5, 41, 76), (3.5, 64, 58)]:
                frame.note(base + b, 0.35, note, v)
        else:
            pat_notes = [root, root, octv, root, fifth, root, octv, fifth]
            pat_vel = [104, 68, 82, 66, 94, 68, 86, 70]
            for i in range(8):
                bass.note(base + i * 0.5, 0.38, pat_notes[i], pat_vel[i])
            if section == 1:
                cello.swell(base, 3.86, 52, 84, 56, vibrato=8)
                cello.note(base, 3.78, cro + 12, 80)
                cello.note(base, 3.78, cro + 19, 66)
                cello.note(base + 2, 1.7, cro + 24, 60)
            else:
                cello_notes = [cro + 12, cro + 19, cro + 24, cro + 19]
                cello_vel = [88, 70, 84, 72]
                for i in range(4):
                    cello.note(base + i, 0.78, cello_notes[i], cello_vel[i] + (4 if section == 3 else 0))
            glass.swell(base, 3.86, 40 + (4 if section in (1, 3) else 0),
                        76 + (6 if section in (1, 3) else 0), 46, vibrato=4)
            glass.chord(base, 3.8, vg, 46 + (4 if section in (1, 3) else 0))
            strings.swell(base, 3.86, 38 + (4 if section == 1 else 0), 74, 44, vibrato=10)
            strings.chord(base, 3.8, [p + 12 for p in vs[:2]], 42 + (4 if section == 1 else 0))
            if section == 1:
                for b, ni, d in [(0, 2, 1.9), (2, 4, 1.9)]:
                    flute.note(base + b, d, pat[ni], 68 if b == 0 else 62)
            else:
                for i, ni in enumerate([2, 3, 4, 5, 4, 3, 4, 2]):
                    v = 62 + (6 if i in (0, 4) else 0) + (4 if section == 3 else 0)
                    flute.note(base + i * 0.5, 0.3, pat[ni], v)
            arp_idx = [0, 2, 4, 3, 2, 4, 3, 5] if section != 1 else [0, 2, 3, 4, 5, 4, 3, 2]
            for i, ni in enumerate(arp_idx):
                v = 58 + (10 if i in (0, 4) else 0) + (4 if section == 3 else 0)
                cel.note(base + i * 0.5, 0.36, hi_pat[ni], v)
            if section == 1:
                groove = [(0, 41, 88), (0, 64, 82), (0.5, 61, 48), (1, 63, 64), (1.5, 64, 54),
                          (2, 41, 82), (2, 64, 78), (2.5, 61, 50), (3, 63, 66), (3.5, 66, 54)]
            else:
                groove = [(0, 41, 98), (0, 64, 88), (0.5, 61, 52), (1, 63, 70), (1.5, 64, 58),
                          (2, 41, 90), (2, 64, 84), (2.5, 61, 54), (3, 63, 72), (3.5, 64, 60)]
                if section == 3 and bar % 2 == 1:
                    groove += [(3.75, 66, 60)]
            for b, note, v in groove:
                frame.note(base + b, 0.28, note, v)
        if bar in (0, 8, 16, 24):
            frame.note(base, 0.8, 41, 104)
            frame.note(base, 0.8, 64, 96)
    return s


def _build_frost_battle_intensity():
    s = Song("frost_battle_intensity", 128, 4, 32, seed=193)
    lead = s.track(0, 8, "celesta lead", pan=64, vol=116, timing_ms=5.5, vel_jitter=6)
    violin = s.track(1, 40, "bowed high strings", pan=46, vol=98, timing_ms=6.5, vel_jitter=5)
    shimmer = s.track(2, 11, "glass shimmer", pan=80, vol=90, timing_ms=6, vel_jitter=6)
    pad = s.track(3, 89, "glass pad", pan=38, vol=76, timing_ms=9, vel_jitter=5)
    choir = s.track(4, 91, "choir pad", pan=82, vol=72, timing_ms=10, vel_jitter=4)
    bell = s.track(5, 14, "copper bell", pan=88, vol=72, timing_ms=8, vel_jitter=5)
    frame = s.track(9, 0, "frame drum accents", pan=44, vol=96, drum=True, timing_ms=3.5, vel_jitter=6)

    add_melody(lead, FROST_FAST, 0, 4, vel=92, accent=8, legato=0.94)
    add_melody(lead, FROST_B_MELODY, 8, 4, vel=90, accent=7, legato=0.94)
    add_melody(lead, FROST_FAST, 24, 4, vel=95, accent=8, legato=0.94)
    add_melody(violin, FROST_FAST, 0, 4, vel=78, accent=5, legato=0.96)
    add_melody(violin, FROST_B_MELODY, 8, 4, vel=80, accent=5, legato=0.96)
    add_melody(violin, FROST_FAST, 24, 4, vel=84, accent=6, legato=0.96)

    prev_pad = None
    prev_choir = None
    prev_v = None
    sust = ["A5", "F#5", "G#5", "B5", "F#5", "D5", "B4", "E5"]
    for bar in range(32):
        base = bar * 4
        ch = _frost_battle_chord_at(bar)
        section = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        pat = FROST_ARP[ch]
        hi_pat = [m(p) + 12 for p in pat]
        vp = _smooth_voicing(ch, prev_pad, size=3)
        prev_pad = vp
        vc = _smooth_voicing(ch, prev_choir, size=3)
        prev_choir = vc
        vv = _smooth_voicing(ch, prev_v, size=3)
        prev_v = vv
        if section == 2:
            lead.note(base, 3.2, sust[bar - 16], 72)
            lead.swell(base, 3.2, 62, 86, 66, vibrato=10)
            violin.swell(base, 3.85, 56, 86, 60, vibrato=22)
            violin.chord(base, 3.8, [p + 12 for p in vv[:2]], 56)
            if bar == 22:
                for i, p in enumerate(["D4", "E4", "F#4", "G#4", "A4", "B4", "C#5", "D5"]):
                    violin.note(base + 2 + i * 0.25, 0.22, p, 78 + i * 4)
            if bar == 23:
                for i, p in enumerate(["D5", "E5", "F#5", "A5"]):
                    violin.note(base + i * 0.5, 0.4, p, 92)
            for i, ni in enumerate([1, 3, 4, 5]):
                shimmer.note(base + 2 + i * 0.5, 0.5, hi_pat[ni], 58)
            pad.swell(base, 3.88, 44, 86, 52, vibrato=4)
            pad.chord(base, 3.84, vp, 50)
            choir.swell(base, 3.88, 40, 84, 48, vibrato=14)
            choir.chord(base, 3.84, vc, 46)
            if bar % 2 == 0:
                frame.note(base, 0.8, 41, 96)
            frame.note(base + 1.5, 0.25, 64, 54)
            frame.note(base + 3.0, 0.22, 61, 48)
        else:
            if section in (0, 3):
                for i, ni in enumerate([1, 3, 4, 3, 2, 4, 3, 5]):
                    v = 58 + (8 if i % 4 == 0 else 0) + (4 if section == 3 else 0)
                    shimmer.note(base + i * 0.5, 0.34, hi_pat[ni], v)
            else:
                for i, ni in enumerate([2, 4, 3, 5, 4, 3, 4, 5]):
                    shimmer.note(base + i * 0.5, 0.36, hi_pat[ni], 60 + (8 if i % 4 == 0 else 0))
            pad.swell(base, 3.88, 40 + (4 if section in (1, 3) else 0),
                      78 + (6 if section in (1, 3) else 0), 48, vibrato=4)
            pad.chord(base, 3.84, vp, 46 + (4 if section in (1, 3) else 0))
            if section in (1, 3) or 4 <= bar < 8:
                choir.swell(base, 3.88, 38, 82, 46, vibrato=16)
                choir.chord(base, 3.84, vc, 44)
            if section in (0, 3):
                frame.note(base + 1.75, 0.22, 63, 58)
                frame.note(base + 2.75, 0.22, 61, 52)
                if bar % 2 == 0:
                    frame.note(base + 3.75, 0.2, 66, 56)
            else:
                for b, n, v in [(0.25, 61, 52), (1.25, 63, 56), (2.25, 61, 52), (3.25, 66, 58)]:
                    frame.note(base + b, 0.2, n, v)
            if bar in (7, 15, 23, 31):
                for b, n, v in [(3.0, 66, 64), (3.25, 61, 62), (3.5, 63, 70), (3.75, 64, 76)]:
                    frame.note(base + b, 0.2, n, v)
        if bar in (0, 4, 8, 12, 16, 20, 24, 28):
            bell.note(base, 2.5, pat[-1], 54 if bar % 8 == 0 else 44)
            if bar in (0, 8, 16, 24):
                bell.note(base, 2.5, pat[3], 46)
    return s


FROST_BOSS_SECTIONS = [
    FROST_A_CHORDS,
    FROST_A_CHORDS,
    FROST_BOSS_B_CHORDS,
    FROST_BOSS_B_CHORDS,
    FROST_A_CHORDS,
    FROST_A_CHORDS,
]


def _frost_boss_chord_at(bar):
    return FROST_BOSS_SECTIONS[bar // 8][bar % 8]


def _build_frost_boss_base():
    s = Song("frost_boss_base", 120, 3, 48, seed=197)
    bass = s.track(0, 43, "contrabass", pan=58, vol=96, timing_ms=4, vel_jitter=5)
    cello = s.track(1, 42, "cello", pan=68, vol=86, timing_ms=4, vel_jitter=5)
    flute = s.track(2, 73, "low wooden flute", pan=52, vol=86, timing_ms=6, vel_jitter=6)
    glass = s.track(3, 89, "glass pad", pan=34, vol=78, timing_ms=10, vel_jitter=4)
    strings = s.track(4, 48, "bowed high strings", pan=44, vol=72, timing_ms=10, vel_jitter=4)
    bell = s.track(5, 14, "copper bell", pan=92, vol=64, timing_ms=8, vel_jitter=4)
    frame = s.track(9, 0, "frame drum", pan=62, vol=96, drum=True, timing_ms=4, vel_jitter=6)

    prev_glass = None
    prev_str = None
    for bar in range(48):
        base = bar * 3
        ch = _frost_boss_chord_at(bar)
        sec = bar // 8
        root = m(FROST_ROOTS[ch])
        if root < 26:
            root += 12
        fifth = root + 7
        octv = root + 12
        cro = root
        pat = FROST_ARP[ch]
        vg = _smooth_voicing(ch, prev_glass, size=3)
        prev_glass = vg
        vs = _smooth_voicing(ch, prev_str, size=3)
        prev_str = vs

        # waltz bass: root on 1, fifth/octave on 2 and 3
        bass.note(base, 1.35, root, 92 + (6 if sec in (1, 4, 5) else 0))
        bass.note(base + 1, 0.85, octv if sec >= 4 else fifth, 62 + (4 if sec >= 2 else 0))
        bass.note(base + 2, 0.85, fifth, 66 + (4 if sec >= 2 else 0))
        # cello pad
        cello.swell(base, 2.84, 54, 82, 58, vibrato=7)
        cello.note(base, 2.78, cro + 12, 66 + (4 if sec >= 4 else 0))
        if sec >= 2:
            cello.note(base, 2.78, fifth + 12, 54)
        # glass harmonica-like pad
        glass.swell(base, 2.86, 38 + (4 if sec >= 4 else 0), 74 + (6 if sec >= 4 else 0), 44, vibrato=4)
        glass.chord(base, 2.82, vg, 44 + (4 if sec >= 4 else 0))
        # bowed high strings
        strings.swell(base, 2.85, 40 + (4 if sec >= 4 else 0), 72 + (6 if sec >= 4 else 0), 44,
                      vibrato=16)
        strings.chord(base, 2.8, [p + 12 for p in vs[:2]], 40 + (6 if sec >= 1 else 0) +
                      (4 if sec >= 4 else 0))
        # low wooden flute waltz figuration
        if sec in (2, 3):
            flute.note(base, 2.7, pat[2], 56)
            flute.note(base + 1.5, 1.2, pat[4], 48)
        else:
            for k, ni in [(0.5, 2), (1.5, 3), (2.5, 4)]:
                flute.note(base + k, 0.55, pat[ni], 52 + (4 if sec >= 4 else 0))
        # soft frame drum waltz
        if sec == 0:
            frame.note(base, 0.45, 41, 70)
            frame.note(base + 1, 0.3, 64, 36)
        else:
            frame.note(base, 0.45, 41, 84 + (8 if sec >= 4 else 0))
            frame.note(base + 1, 0.3, 64, 48 + (4 if sec >= 4 else 0))
            frame.note(base + 2, 0.32, 64 if sec < 2 else 61, 44 + (4 if sec >= 4 else 0))
            if sec >= 4 and bar % 2 == 1:
                frame.note(base + 2.5, 0.25, 61, 44)
        # far copper bell on some bars
        if bar % 8 == 0 and sec in (2, 3, 4, 5):
            bell.note(base, 2.6, pat[-1], 46)
        if bar % 8 == 4:
            bell.note(base, 2.6, pat[3], 44)
    return s


def _build_frost_boss_intensity():
    s = Song("frost_boss_intensity", 120, 3, 48, seed=199)
    lead = s.track(0, 8, "celesta lead", pan=64, vol=118, timing_ms=6, vel_jitter=6)
    violin = s.track(1, 40, "bowed high strings", pan=46, vol=100, timing_ms=7, vel_jitter=5)
    shimmer = s.track(2, 11, "glass shimmer", pan=80, vol=92, timing_ms=6, vel_jitter=6)
    choir = s.track(3, 91, "choir pad", pan=38, vol=88, timing_ms=10, vel_jitter=4)
    choir2 = s.track(4, 52, "choir aahs", pan=78, vol=84, timing_ms=11, vel_jitter=4)
    strings = s.track(5, 48, "bowed high strings pad", pan=56, vol=80, timing_ms=10, vel_jitter=4)
    bell = s.track(6, 14, "copper bell", pan=90, vol=72, timing_ms=8, vel_jitter=5)
    frame = s.track(9, 0, "frame drum accents", pan=44, vol=98, drum=True, timing_ms=4, vel_jitter=6)

    add_melody(lead, FROST_THEME, 0, 3, vel=86, accent=7, legato=0.97)
    add_melody(lead, FROST_THEME, 8, 3, vel=90, accent=7, legato=0.97)
    add_melody(lead, FROST_BOSS_B_MELODY, 16, 3, vel=88, accent=7, legato=0.97)
    add_melody(lead, FROST_BOSS_B_MELODY, 24, 3, vel=92, accent=7, legato=0.97)
    add_melody(lead, FROST_THEME, 32, 3, vel=96, accent=8, legato=0.97)
    add_melody(lead, FROST_BOSS_CLIMAX, 40, 3, vel=96, accent=8, legato=0.97)
    add_melody(violin, FROST_THEME, 8, 3, vel=78, accent=5, legato=0.96)
    add_melody(violin, FROST_BOSS_B_MELODY, 24, 3, vel=82, accent=5, legato=0.96)
    add_melody(violin, FROST_THEME, 32, 3, vel=84, accent=6, legato=0.96)
    add_melody(violin, FROST_BOSS_CLIMAX, 40, 3, vel=88, accent=6, legato=0.96)

    prev_choir = None
    prev_choir2 = None
    prev_str = None
    for bar in range(48):
        base = bar * 3
        ch = _frost_boss_chord_at(bar)
        sec = bar // 8
        pat = FROST_ARP[ch]
        hi_pat = [m(p) + 12 for p in pat]
        vc = _smooth_voicing(ch, prev_choir, size=3)
        prev_choir = vc
        vc2 = _smooth_voicing(ch, prev_choir2, size=3)
        prev_choir2 = vc2
        vs = _smooth_voicing(ch, prev_str, size=3)
        prev_str = vs

        if sec == 0:
            for b, ni in [(0.5, 3), (1.5, 4)]:
                shimmer.note(base + b, 0.6, hi_pat[ni], 46)
        elif sec in (1, 2, 3):
            for i, ni in enumerate([2, 4, 5]):
                shimmer.note(base + i, 0.55, hi_pat[ni], 50 + (4 if i == 0 else 0) + (4 if sec >= 2 else 0))
        else:
            for i, ni in enumerate([2, 3, 4, 5, 4, 3]):
                shimmer.note(base + i * 0.5, 0.34, hi_pat[ni], 54 + (8 if i == 0 else 0) +
                             (4 if sec == 5 else 0))
        # choir-like pad
        choir.swell(base, 2.86, 38 + (4 if sec >= 4 else 0), 80 + (6 if sec >= 4 else 0), 46,
                    vibrato=14)
        choir.chord(base, 2.82, vc, 46 + (4 if sec >= 1 else 0) + (4 if sec >= 4 else 0))
        if sec >= 2:
            choir2.swell(base, 2.86, 36, 78 + (6 if sec >= 4 else 0), 44, vibrato=18)
            choir2.chord(base, 2.82, vc2, 42 + (4 if sec >= 4 else 0))
        strings.swell(base, 2.85, 40 + (4 if sec >= 4 else 0), 76 + (6 if sec >= 4 else 0), 46,
                      vibrato=16)
        strings.chord(base, 2.8, [p + 12 for p in vs[:2]], 44 + (4 if sec >= 4 else 0))
        # frame drum accents in upper register
        if sec == 0:
            frame.note(base, 0.4, 64, 56)
            if bar % 2 == 1:
                frame.note(base + 2, 0.28, 61, 42)
        elif sec in (1, 2, 3):
            frame.note(base, 0.42, 64, 66 + (4 if sec >= 2 else 0))
            frame.note(base + 1, 0.28, 61, 46)
            frame.note(base + 2, 0.28, 64, 50)
        else:
            frame.note(base, 0.45, 64, 80)
            frame.note(base + 1, 0.3, 61, 54)
            frame.note(base + 2, 0.3, 63, 58)
            if bar % 2 == 1:
                frame.note(base + 2.5, 0.25, 66, 52)
        # far copper bell on some bars
        if bar in (4, 12, 20, 28, 36, 44):
            bell.note(base, 2.6, pat[-1], 48)
        if bar in (8, 24, 32, 40):
            bell.note(base, 2.6, pat[3], 50)
            bell.note(base, 2.6, pat[-1], 56)
    return s


# ---------------------------------------------------------------------------
# MUSIC: forest_explore, forest_battle, forest_boss (Shadow Forest, D dorian)
# ---------------------------------------------------------------------------
CHORDS.update({
    "Dm": ["D", "F", "A"],
    "Gm": ["G", "Bb", "D"],
    "Bb": ["Bb", "D", "F"],
})
# The theme in D dorian; bars 5-8 turn warm (C, F) and close on the major dominant.
FOREST_THEME = [
    [(0, 2, "D5"), (2, 1, "F5")],
    [(0, 3, "A5")],
    [(0, 1, "G5"), (1, 1, "A5"), (2, 1, "B5")],
    [(0, 3, "F5")],
    [(0, 2, "E5"), (2, 1, "G5")],
    [(0, 1, "F5"), (1, 1, "E5"), (2, 1, "D5")],
    [(0, 2, "B4"), (2, 1, "E5")],
    [(0, 3, "A4")],
]
FOREST_A_CHORDS = ["Dm", "Dm", "G", "Dm", "C", "F", "Em7", "A"]
FOREST_EXPLORE_CHORDS = (["Dm", "Dm"] + FOREST_A_CHORDS + ["F", "C", "Bb", "A"]
                         + FOREST_A_CHORDS + ["D", "Dm"])
# sneaky fast variation: short notes and gaps
FOREST_FAST = [
    [(0, .5, "D5"), (1, .5, "D5"), (1.5, .5, "F5"), (3, .5, "E5"), (3.5, .5, "D5")],
    [(0, 1.5, "A5"), (2, .5, "G#5"), (2.5, .5, "A5")],
    [(0, .5, "G5"), (1, .5, "A5"), (1.5, 1, "B5"), (3, .5, "A5"), (3.5, .5, "G5")],
    [(0, 1.5, "F5"), (2, .5, "D5"), (3, .5, "F5")],
    [(0, .5, "E5"), (1, .5, "E5"), (1.5, .5, "G5"), (3, 1, "C5")],
    [(0, .5, "F5"), (.5, .5, "E5"), (1.5, .5, "D5"), (2.5, 1.5, "C5")],
    [(0, 1, "B4"), (1.5, .5, "B4"), (2, 1, "E5"), (3, .5, "D5"), (3.5, .5, "B4")],
    [(0, 1.5, "A4"), (2, .5, "C#5"), (3, .5, "E5")],
]
# the run: the same shape in unbroken eighths
FOREST_RUN = [
    [(i * .5, .5, p) for i, p in enumerate("D5 E5 F5 G5 A5 F5 D5 F5".split())],
    [(i * .5, .5, p) for i, p in enumerate("A5 G5 A5 B5 C6 B5 A5 F5".split())],
    [(i * .5, .5, p) for i, p in enumerate("G5 A5 B5 D6 B5 A5 G5 B5".split())],
    [(0, .5, "A5"), (.5, .5, "F5"), (1, .5, "D5"), (1.5, .5, "F5"), (2, 2, "A5")],
    [(i * .5, .5, p) for i, p in enumerate("E5 F5 G5 C6 G5 E5 C5 E5".split())],
    [(i * .5, .5, p) for i, p in enumerate("F5 G5 A5 C6 A5 F5 E5 D5".split())],
    [(i * .5, .5, p) for i, p in enumerate("B4 D5 E5 G5 B5 G5 E5 D5".split())],
    [(0, .5, "C#5"), (.5, .5, "E5"), (1, 1, "A5"), (2.5, .5, "G5"), (3, .5, "E5"), (3.5, .5, "C#5")],
]
# The forest lullaby (4 bars, 4/4). The last stage quotes these notes.
FOREST_LULLABY = [
    [(0, 2, "A5"), (2, 1, "F5"), (3, 1, "G5")],
    [(0, 1, "A5"), (1, 1, "D6"), (2, 2, "A5")],
    [(0, 1.5, "G5"), (1.5, .5, "F5"), (2, 1, "E5"), (3, 1, "G5")],
    [(0, 1, "F5"), (1, 1, "E5"), (2, 2, "D5")],
]
# the theme's head, stretched and low, for the boss phrases between the lullabies
FOREST_BOSS_LOW = [
    [[(0, 2, "D4"), (2, 2, "F4")], [(0, 4, "A4")], [(0, 2, "Bb4"), (2, 2, "D5")], [(0, 4, "C#5")]],
    [[(0, 2, "D4"), (2, 2, "G4")], [(0, 4, "F4")], [(0, 2, "D4"), (2, 2, "F4")], [(0, 4, "E4")]],
    [[(0, 2, "D4"), (2, 2, "F4")], [(0, 4, "A4")], [(0, 2, "B4"), (2, 2, "G4")], [(0, 4, "A4")]],
]
FOREST_BOSS_CHORDS = [
    "Dm", "Dm", "Bb", "A",
    "Dm", "Bb", "C", "Dm",
    "Gm", "Dm", "Bb", "A",
    "Dm", "Bb", "C", "Dm",
    "Dm", "F", "G", "A",
    "Dm", "Bb", "C", "Dm",
]
FOREST_ROOTS = {"Dm": "D2", "D": "D2", "G": "G2", "Gm": "G2", "C": "C2", "F": "F2",
                "Em7": "E2", "A": "A1", "Bb": "Bb1"}


def _forest_tones(chord, octave=3):
    """Root, third, fifth and their octave, ascending."""
    pcs = CHORDS[chord][:3]
    root = m(pcs[0] + str(octave))
    tri = [root + ((_PC[pc] - _PC[pcs[0]]) % 12) for pc in pcs]
    return tri + [p + 12 for p in tri]


def build_forest_explore():
    s = Song("forest_explore", 72, 3, 24, seed=211)
    bclar = s.track(0, 71, "bass clarinet", pan=56, vol=112, timing_ms=8, vel_jitter=5)
    bassoon = s.track(1, 70, "bassoon", pan=74, vol=80, timing_ms=8, vel_jitter=5)
    pizz = s.track(2, 45, "pizzicato strings", pan=42, vol=100, timing_ms=6, vel_jitter=7)
    marimba = s.track(3, 12, "soft marimba", pan=86, vol=76, timing_ms=6, vel_jitter=6)
    harp = s.track(4, 46, "harp", pan=32, vol=82, timing_ms=7, vel_jitter=6)
    flute = s.track(5, 73, "low wooden flute", pan=52, vol=108, timing_ms=9, vel_jitter=5)
    cel = s.track(6, 8, "celesta", pan=78, vol=74, timing_ms=6, vel_jitter=5)
    strings = s.track(7, 49, "hushed strings", pan=62, vol=54, timing_ms=12, vel_jitter=3)

    add_melody(bclar, transpose_notes(FOREST_THEME, -12), 2, 3, vel=86, accent=6, legato=0.9)
    add_melody(flute, transpose_notes(FOREST_THEME, -12), 14, 3, vel=88, accent=6, legato=0.94)

    for bar in range(24):
        base = bar * 3
        ch = FOREST_EXPLORE_CHORDS[bar]
        root = m(FOREST_ROOTS[ch]) + 12
        tones = _forest_tones(ch, 3)
        bridge = 10 <= bar < 14
        if bar in (0, 1):
            pizz.note(base, 0.3, root, 70)
            pizz.note(base + 1, 0.3, tones[1], 52)
            if bar == 1:
                marimba.note(base + 2, 0.4, tones[5], 46)
                marimba.note(base + 2.5, 0.4, tones[3], 40)
                bclar.note(base + 2, 0.45, "A3", 56)
                bclar.note(base + 2.5, 0.45, "C#4", 62)
        elif bridge:
            if bar < 13:
                for i, ni in enumerate([0, 2, 3, 4, 5]):
                    harp.note(base + i * 0.5, 1.2, tones[ni], 62 + i * 2)
                pizz.note(base, 0.3, root, 68)
                cel.note(base + 1.5, 0.8, tones[5] + 12, 46)
                if bar > 10:
                    cel.note(base + 2.5, 0.4, tones[4] + 12, 42)
                strings.swell(base, 2.9, 30, 70, 36)
                strings.chord(base, 2.85, tones[:3], 40)
                bassoon.note(base, 2.6, root + 12, 50)
            else:  # the held breath before the reprise
                pizz.note(base, 0.3, root, 56)
        elif bar >= 22:
            if bar == 22:
                for i, ni in enumerate([0, 2, 3, 4, 5]):
                    harp.note(base + i * 0.25, 2.2, tones[ni], 60)
                strings.swell(base, 2.9, 30, 66, 30)
                strings.chord(base, 2.8, tones[:3], 40)
                cel.note(base + 1.5, 1.2, "F#5", 46)
            else:
                pizz.note(base, 0.3, root, 62)
                pizz.note(base + 1, 0.3, tones[2], 46)
        else:
            pizz.note(base, 0.3, root, 76)
            pizz.note(base + 1, 0.25, tones[1], 54)
            pizz.note(base + 1, 0.25, tones[2], 50)
            if bar % 2 == 1:
                pizz.note(base + 2.5, 0.2, tones[0], 46)
                marimba.note(base + 2, 0.4, tones[4], 50)
                marimba.note(base + 2.5, 0.4, tones[5], 42)
            if bar >= 6:
                strings.swell(base, 2.9, 28, 58, 32)
                strings.chord(base, 2.85, tones[:3], 34)
            if bar >= 14:
                for i, ni in enumerate([0, 2, 4]):
                    harp.note(base + i, 1.4, tones[ni], 52 - i * 2)
                bassoon.swell(base, 2.8, 50, 80, 55)
                bassoon.note(base, 2.6, tones[1], 46)
                if bar % 2 == 0:
                    cel.note(base + 2, 0.8, tones[4] + 12, 42)
            elif bar % 4 == 0:
                harp.note(base + 2, 1.0, tones[4], 46)
    return s


def _forest_battle_chord_at(bar):
    return FOREST_A_CHORDS[bar % 8]


def _build_forest_battle_base():
    s = Song("forest_battle_base", 132, 4, 32, seed=223)
    bass = s.track(0, 43, "contrabass", pan=58, vol=96, timing_ms=4, vel_jitter=5)
    pizz = s.track(1, 45, "pizzicato strings", pan=42, vol=104, timing_ms=4.5, vel_jitter=6)
    bassoon = s.track(2, 70, "bassoon", pan=76, vol=94, timing_ms=5, vel_jitter=5)
    cello = s.track(3, 42, "cello", pan=68, vol=72, timing_ms=6, vel_jitter=4)
    brush = s.track(9, 40, "brushes", pan=64, vol=100, drum=True, timing_ms=3.5, vel_jitter=7)
    taiko = s.track(4, 116, "soft taiko", pan=60, vol=92, timing_ms=4, vel_jitter=5)

    for bar in range(32):
        base = bar * 4
        ch = _forest_battle_chord_at(bar)
        run_sec = 8 <= bar < 16 or bar >= 24
        root = m(FOREST_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        if run_sec:
            for i, p in enumerate([0, 2, 3, 2, 0, 2, 4, 2]):
                pizz.note(base + i * 0.5, 0.3, tones[p] - 12, 92 if i % 4 == 0 else 70)
            for b, p in [(0, root), (1, root + 7), (2, root + 12), (3, root + 7)]:
                bass.note(base + b, 0.7, p, 88 if b in (0, 2) else 72)
            for b in (1.5, 3.5):
                bassoon.note(base + b, 0.3, tones[1], 68)
                bassoon.note(base + b - 1.5, 0.3, tones[0], 74)
            cello.swell(base, 3.9, 46, 76, 50, vibrato=6)
            cello.note(base, 3.8, tones[2] - 12, 60)
            for i in range(8):
                brush.note(base + i * 0.5, 0.2, 40 if i % 4 == 2 else 42, 76 if i % 4 == 2 else 48)
            brush.note(base, 0.3, 36, 66)
            brush.note(base + 2.5, 0.3, 36, 52)
            taiko.note(base, 0.6, "D2", 82)
            taiko.note(base + 2, 0.6, "D2", 66)
            if bar % 4 == 3:
                for b, v in [(3, 56), (3.25, 62), (3.5, 70), (3.75, 78)]:
                    taiko.note(base + b, 0.25, "A2", v)
        else:
            # tiptoe: notes with holes between them
            for b, p, v in [(0, root, 96), (1.5, root + 7, 70), (2, root + 12, 58),
                            (3.5, root + (1 if bar % 2 else -2), 72)]:
                pizz.note(base + b, 0.25, p + 12, v)
                bass.note(base + b, 0.35, p, v - 12)
            bassoon.note(base + 1, 0.25, tones[1], 58)
            bassoon.note(base + 3, 0.25, tones[2], 54)
            brush.note(base + 1, 0.2, 40, 52)
            brush.note(base + 3, 0.2, 40, 58)
            for b in (0.5, 2.5):
                brush.note(base + b, 0.2, 42, 34)
            if bar % 2 == 0:
                taiko.note(base, 0.6, "D2", 58)
            if bar % 8 == 7:
                for i in range(6):
                    brush.note(base + 2.5 + i * 0.25, 0.2, 40, 40 + i * 9)
        if bar % 8 == 0:
            taiko.note(base, 1.0, "D2", 96)
    return s


def _build_forest_battle_intensity():
    s = Song("forest_battle_intensity", 132, 4, 32, seed=227)
    bclar = s.track(0, 71, "bass clarinet lead", pan=54, vol=118, timing_ms=4.5, vel_jitter=5)
    flute = s.track(1, 73, "wooden flute lead", pan=48, vol=112, timing_ms=5, vel_jitter=5)
    cel = s.track(2, 8, "celesta", pan=80, vol=88, timing_ms=5, vel_jitter=5)
    marimba = s.track(3, 12, "soft marimba", pan=86, vol=78, timing_ms=4.5, vel_jitter=6)
    harp = s.track(4, 46, "harp", pan=30, vol=80, timing_ms=5, vel_jitter=6)
    strings = s.track(5, 48, "strings", pan=44, vol=68, timing_ms=8, vel_jitter=4)
    taiko = s.track(6, 116, "taiko accents", pan=68, vol=76, timing_ms=4, vel_jitter=5)
    brush = s.track(9, 40, "brush accents", pan=64, vol=78, drum=True, timing_ms=3.5, vel_jitter=7)

    add_melody(bclar, FOREST_FAST, 0, 4, vel=94, accent=7, legato=0.86)
    add_melody(flute, FOREST_RUN, 8, 4, vel=90, accent=8, legato=0.9)
    add_melody(cel, FOREST_RUN, 8, 4, vel=62, accent=6, legato=0.9)
    add_melody(flute, FOREST_FAST, 24, 4, vel=96, accent=8, legato=0.9)
    add_melody(bclar, transpose_notes(FOREST_FAST, -12), 24, 4, vel=86, accent=6, legato=0.86)
    add_melody(cel, FOREST_FAST, 24, 4, vel=64, accent=6, legato=0.9)

    for bar in range(32):
        base = bar * 4
        ch = _forest_battle_chord_at(bar)
        sec = bar // 8
        tones = _forest_tones(ch, 3)
        if sec == 0:
            marimba.note(base + 2.5, 0.3, tones[4], 54)
            marimba.note(base + 3, 0.3, tones[5], 46)
        elif sec == 2:
            # creeping again: long low phrase, then the scramble back into the run
            bclar.swell(base, 3.6, 60, 92, 66, vibrato=12)
            bclar.note(base, 3.4, tones[[0, 2, 1, 0, 2, 1, 2, 2][bar - 16]], 72)
            for i, ni in enumerate([3, 4, 5]):
                cel.note(base + 2 + i * 0.5, 0.5, tones[ni] + 12, 48)
            for i in range(4):
                marimba.note(base + i + 0.5, 0.25, tones[i % 3 + 1], 52)
            if bar == 23:
                for i, p in enumerate("A4 B4 C#5 D5 E5 F5 G5 A5".split()):
                    flute.note(base + i * 0.5, 0.4, p, 70 + i * 4)
                    taiko.note(base + i * 0.5, 0.3, "A2", 42 + i * 7)
        else:
            for i, ni in enumerate([0, 3, 1, 4, 2, 5, 3, 4]):
                marimba.note(base + i * 0.5, 0.25, tones[ni], 58 if i % 4 == 0 else 46)
            for b, ni in [(0, 0), (0.5, 2), (1, 3), (1.5, 4)]:
                harp.note(base + b, 1.0, tones[ni], 56)
            strings.swell(base, 3.85, 40, 78, 46, vibrato=10)
            strings.chord(base, 3.8, tones[:3], 46)
            taiko.note(base + 1.5, 0.3, "A2", 58)
            taiko.note(base + 3, 0.3, "A2", 66)
            brush.note(base + 1.75, 0.2, 54, 40)
            brush.note(base + 3.75, 0.2, 54, 46)
        if bar in (8, 24):
            brush.note(base, 2.0, 49, 50)
    return s


def _build_forest_boss_base():
    s = Song("forest_boss_base", 80, 4, 24, seed=229)
    bass = s.track(0, 43, "contrabass", pan=58, vol=100, timing_ms=5, vel_jitter=4)
    cello = s.track(1, 42, "cello", pan=68, vol=86, timing_ms=5, vel_jitter=4)
    tuba = s.track(2, 58, "tuba", pan=52, vol=88, timing_ms=7, vel_jitter=4)
    trombone = s.track(3, 57, "trombone", pan=76, vol=76, timing_ms=8, vel_jitter=4)
    bassoon = s.track(4, 70, "bassoon", pan=44, vol=88, timing_ms=7, vel_jitter=5)
    timp = s.track(5, 47, "timpani", pan=62, vol=92, timing_ms=4, vel_jitter=5)
    taiko = s.track(6, 116, "slow taiko", pan=64, vol=104, timing_ms=4, vel_jitter=4)

    for bar in range(24):
        base = bar * 4
        ch = FOREST_BOSS_CHORDS[bar]
        phrase = bar // 4
        root = m(FOREST_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        lullaby = phrase in (1, 3, 5)
        # heartbeat pulse
        taiko.note(base, 0.8, "D2", 100 if not lullaby else 82)
        taiko.note(base + 0.75, 0.6, "D2", 62 if not lullaby else 48)
        taiko.note(base + 2, 0.8, "A1", 80 if not lullaby else 62)
        for b, v in [(0, 92), (1, 62), (2, 80), (3, 62)]:
            bass.note(base + b, 0.75, root if b != 3 else root + 7, v)
        cello.swell(base, 3.9, 52, 86, 58, vibrato=7)
        cello.note(base, 3.8, root + 12, 68)
        cello.note(base, 3.8, root + 19, 54)
        tuba.swell(base, 3.8, 56, 90, 60)
        tuba.note(base, 3.6, root, 60 if lullaby else 76)
        if not lullaby:
            trombone.swell(base, 3.8, 44, 96, 56)
            trombone.chord(base, 3.6, tones[:3], 56 + (8 if phrase == 4 else 0))
            timp.note(base, 0.8, root if root >= 36 else root + 12, 80)
        if bar % 4 == 3:
            for i in range(6):
                timp.note(base + 2.5 + i * 0.25, 0.3, "A2", 40 + i * 8)
        if lullaby:
            bassoon.note(base + 1, 0.4, tones[2], 48)
            bassoon.note(base + 3, 0.4, tones[1], 44)
    return s


def _build_forest_boss_intensity():
    s = Song("forest_boss_intensity", 80, 4, 24, seed=233)
    cel = s.track(0, 8, "celesta lullaby", pan=72, vol=116, timing_ms=7, vel_jitter=4)
    harp = s.track(1, 46, "harp", pan=34, vol=80, timing_ms=7, vel_jitter=5)
    horn = s.track(2, 60, "horns", pan=48, vol=100, timing_ms=8, vel_jitter=4)
    brass = s.track(3, 57, "low brass", pan=80, vol=72, timing_ms=8, vel_jitter=4)
    trem = s.track(4, 44, "tremolo strings", pan=40, vol=66, timing_ms=10, vel_jitter=3)
    choir = s.track(5, 52, "hushed choir", pan=60, vol=68, timing_ms=12, vel_jitter=3)
    taiko = s.track(6, 116, "taiko accents", pan=68, vol=78, timing_ms=4, vel_jitter=5)

    for phrase in range(6):
        if phrase % 2 == 1:
            add_melody(cel, FOREST_LULLABY, phrase * 4, 4, vel=88 + phrase * 2, accent=5,
                       legato=0.98)
        else:
            add_melody(horn, FOREST_BOSS_LOW[phrase // 2], phrase * 4, 4, vel=86, accent=6,
                       legato=0.95)

    for bar in range(24):
        base = bar * 4
        ch = FOREST_BOSS_CHORDS[bar]
        phrase = bar // 4
        tones = _forest_tones(ch, 3)
        lullaby = phrase in (1, 3, 5)
        if lullaby:
            for i, ni in enumerate([0, 2, 3, 4, 3, 2, 3, 4]):
                harp.note(base + i * 0.5, 1.2, tones[ni], 48 if i % 4 == 0 else 38)
            choir.swell(base, 3.9, 36, 72, 40, vibrato=12)
            choir.chord(base, 3.85, tones[:3], 40 + (8 if phrase == 5 else 0))
        else:
            trem.swell(base, 3.9, 30, 88, 40)
            trem.chord(base, 3.85, [tones[3], tones[4]], 46 + (8 if phrase == 4 else 0))
            brass.swell(base, 3.6, 40, 100, 50)
            brass.note(base, 3.4, tones[0] - 12, 66)
            taiko.note(base + 3, 0.3, "A2", 58)
            taiko.note(base + 3.5, 0.3, "A2", 66)
            cel.note(base + 2, 1.0, tones[5] + 12, 34)
            if phrase == 4:
                for i, ni in enumerate([3, 4, 5, 4]):
                    harp.note(base + i, 1.2, tones[ni], 52)
    return s


# ---------------------------------------------------------------------------
# MUSIC: archive_explore, archive_battle, archive_boss, ending (Sunken Archive, D lydian/major)
# ---------------------------------------------------------------------------
CHORDS.update({
    "Gmaj7": ["G", "B", "D", "F#"],
    "Dmaj7": ["D", "F#", "A", "C#"],
})
ARCHIVE_ROOTS = {"D": "D2", "Dmaj7": "D2", "Dm": "D2", "E/D": "D2", "D/F#": "F#2",
                 "Bm": "B1", "G": "G2", "Gmaj7": "G2", "Em7": "E2", "A": "A1",
                 "C": "C2", "Bb": "Bb1"}
# the theme's own lydian dress: two bars of wonder, theme, bridge, reprise, coda
ARCHIVE_A_CHORDS = ["D", "D", "E/D", "Bm", "Gmaj7", "D/F#", "Em7", "A"]
ARCHIVE_EXPLORE_CHORDS = (["Dmaj7", "E/D"] + ARCHIVE_A_CHORDS + ["Gmaj7", "E/D", "Bm", "A"]
                          + ARCHIVE_A_CHORDS + ["Dmaj7", "E/D"])
ARCHIVE_BRIDGE = [
    [(0, 2, "B5"), (2, 1, "D6")],
    [(0, 3, "G#5")],
    [(0, 1, "F#5"), (1, 1, "B5"), (2, 1, "D6")],
    [(0, 2, "C#6"), (2, 1, "A5")],
]
# battle: A, B, a held-breath section on the slow theme, A
ARCHIVE_B_CHORDS = ["G", "A", "D", "Bm", "G", "E/D", "Em7", "A"]
ARCHIVE_B_MELODY = [
    [(0, 1, "B5"), (1, .5, "A5"), (1.5, .5, "G5"), (2, 1, "D5"), (3, 1, "G5")],
    [(0, 1.5, "C#5"), (1.5, .5, "E5"), (2, 2, "A5")],
    [(0, .5, "F#5"), (.5, .5, "A5"), (1, 1, "D6"), (2, .5, "C#6"), (2.5, .5, "A5"), (3, 1, "F#5")],
    [(0, 2, "B5"), (2, 1, "F#5"), (3, 1, "D5")],
    [(0, 1, "G5"), (1, .5, "B5"), (1.5, .5, "D6"), (2, 1, "B5"), (3, 1, "G5")],
    [(0, 1.5, "G#5"), (1.5, .5, "B5"), (2, 2, "E5")],
    [(0, .5, "E5"), (.5, .5, "G5"), (1, 1, "B5"), (2, 1, "D6"), (3, 1, "B5")],
    [(0, 1, "A5"), (1, 1, "E5"), (2, 1, "C#5"), (3, 1, "E5")],
]
# boss: the forest lullaby (Dm Bb C Dm) with the other guardians' heads between
ARCHIVE_BOSS_CHORDS = [
    "Dm", "Bb", "C", "Dm",
    "Dm", "Bb", "C", "Dm",
    "D", "D", "Dm", "Bb",
    "Dm", "Bb", "C", "Dm",
    "C", "D", "Bm", "A",
    "Dm", "Bb", "C", "Dm",
]
ARCHIVE_QUOTES = {
    # bar: notes. meadow (8-9), cave warden (10-11), ember titan (16-17), frost queen (18-19)
    8: [[(0, 2, "D5"), (2, 2, "F#5")], [(0, 4, "A5")]],
    10: [[(0, 2, "D5"), (2, 2, "F5")], [(0, 1, "G#5"), (1, 1, "A5"), (2, 2, "Bb5")]],
    16: [[(0, 1, "G5"), (1, 1, "A5"), (2, 2, "B5")], [(0, 4, "F#5")]],
    18: [[(0, 2, "B4"), (2, 2, "D5")], [(0, 4, "E5")]],
}
# the lullaby in major, and at last its last line
LULLABY_MAJOR = [
    [(0, 2, "A5"), (2, 1, "F#5"), (3, 1, "G5")],
    [(0, 1, "A5"), (1, 1, "D6"), (2, 2, "A5")],
    [(0, 1.5, "G5"), (1.5, .5, "F#5"), (2, 1, "E5"), (3, 1, "G5")],
    [(0, 1, "F#5"), (1, 1, "E5"), (2, 2, "D5")],
]
LULLABY_LAST_LINE = [
    [(0, 2, "B5"), (2, 1, "C#6"), (3, 1, "D6")],
    [(0, 1.5, "A5"), (1.5, .5, "G#5"), (2, 2, "B5")],
    [(0, 1, "G5"), (1, 1, "F#5"), (2, 2, "E5")],
    [(0, 4, "D5")],
]
ENDING_CHORDS = ["Dmaj7", "E/D",
                 "D", "G", "A", "D",
                 "Gmaj7", "A",
                 "D", "G", "A", "D",
                 "Gmaj7", "E/D", "A", "D",
                 "D", "D", "G", "E/D",
                 "D", "D"]


def build_archive_explore():
    s = Song("archive_explore", 72, 3, 24, seed=241)
    cel = s.track(0, 8, "celesta", pan=72, vol=122, timing_ms=6, vel_jitter=5)
    harp = s.track(1, 46, "harp", pan=34, vol=88, timing_ms=7, vel_jitter=6)
    strings = s.track(2, 49, "warm strings", pan=52, vol=66, timing_ms=12, vel_jitter=3)
    clar = s.track(3, 71, "clarinet", pan=58, vol=76, timing_ms=9, vel_jitter=4)
    vib = s.track(4, 92, "bowed vibraphone", pan=82, vol=60, timing_ms=10, vel_jitter=3)
    choir = s.track(5, 52, "soft choir", pan=64, vol=48, timing_ms=14, vel_jitter=3)
    box = s.track(6, 10, "music box", pan=44, vol=70, timing_ms=5, vel_jitter=4)
    cello = s.track(7, 42, "cello", pan=68, vol=70, timing_ms=8, vel_jitter=4)

    add_melody(cel, THEME_D, 2, 3, vel=82, accent=6, legato=0.98)
    add_melody(clar, ARCHIVE_BRIDGE, 10, 3, transpose=-12, vel=76, accent=4, legato=0.97)
    add_melody(clar, THEME_D, 14, 3, transpose=-12, vel=84, accent=5, legato=0.97)

    for bar in range(24):
        base = bar * 3
        ch = ARCHIVE_EXPLORE_CHORDS[bar]
        root = m(ARCHIVE_ROOTS[ch]) + 12
        tones = _forest_tones(ch, 3)
        wonder = bar < 2 or bar >= 22
        for i, ni in enumerate([0, 2, 3, 4, 5, 4]):
            if wonder and i > 3:
                break
            harp.note(base + i * 0.5, 1.6, tones[ni], (52 if wonder else 58) - i * 2)
        strings.swell(base, 2.95, 40, 78 if not wonder else 62, 46)
        strings.chord(base, 2.9, [tones[1], tones[2], tones[3]], 40)
        if not wonder:
            cello.swell(base, 2.9, 48, 80, 52, vibrato=8)
            cello.note(base, 2.8, root, 52)
        if 10 <= bar < 14:
            vib.swell(base, 2.95, 30, 90, 34)
            vib.chord(base, 2.9, [tones[4], tones[5]], 46)
        if bar >= 14 and not wonder:
            choir.swell(base, 2.95, 30, 70, 36, vibrato=10)
            choir.chord(base, 2.9, tones[:3], 36)
            if bar % 2 == 1:
                for i, ni in enumerate([3, 4, 5]):
                    cel.note(base + 1.5 + i * 0.5, 0.8, tones[ni] + 12, 44 + i * 3)
        if wonder:
            vib.swell(base, 2.95, 24, 76, 30)
            vib.note(base, 2.9, tones[4] + 12, 40)
        if bar in (1, 23):
            for i, p in enumerate(["A5", "B5", "G#5"]):
                box.note(base + 1.5 + i * 0.5, 1.0, p, 54 - i * 4)
        elif 2 <= bar < 10 and bar % 2 == 1:
            box.note(base + 2, 0.8, tones[5] + 12, 40)
            box.note(base + 2.5, 0.8, tones[4] + 12, 36)
    return s


def _build_archive_battle_base():
    s = Song("archive_battle_base", 128, 4, 32, seed=251)
    bass = s.track(0, 43, "contrabass pizzicato", pan=58, vol=92, timing_ms=4, vel_jitter=5)
    pizz = s.track(1, 45, "pizzicato strings", pan=40, vol=104, timing_ms=4, vel_jitter=6)
    marimba = s.track(2, 12, "marimba", pan=84, vol=90, timing_ms=4, vel_jitter=6)
    cello = s.track(3, 42, "cello", pan=68, vol=66, timing_ms=7, vel_jitter=4)
    brush = s.track(9, 40, "light drums and pages", pan=64, vol=96, drum=True,
                    timing_ms=2.5, vel_jitter=6)

    for bar in range(32):
        base = bar * 4
        sec = bar // 8
        ch = (ARCHIVE_B_CHORDS if sec == 1 else ARCHIVE_A_CHORDS)[bar % 8]
        root = m(ARCHIVE_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        quiet = sec == 2
        for i, ni in enumerate([0, 2, 3, 2, 1, 2, 4, 2]):
            if quiet and i % 2:
                continue
            pizz.note(base + i * 0.5, 0.3, tones[ni], 80 if i % 4 == 0 else 62)
        for b, p in [(0, root), (2, root + 7)] + ([] if quiet else [(3.5, root + 12)]):
            bass.note(base + b, 0.4, p + 12, 84 if b == 0 else 66)
        if not quiet:
            for i, ni in enumerate([3, 4, 5, 4, 3, 5]):
                marimba.note(base + [0.5, 1.5, 1.75, 2.5, 3, 3.5][i], 0.25, tones[ni],
                             60 if i in (1, 3) else 48)
        else:
            marimba.note(base + 1.5, 0.3, tones[4], 46)
            marimba.note(base + 3.5, 0.3, tones[5], 40)
        cello.swell(base, 3.9, 40, 70, 44, vibrato=6)
        cello.note(base, 3.8, root + 12, 50)
        # the clockwork: high and low wood block on every beat and off-beat
        for i in range(8):
            brush.note(base + i * 0.5, 0.1, 76 if i % 2 == 0 else 77,
                       (58 if i % 2 == 0 else 40) - (14 if quiet else 0))
        if not quiet:
            brush.note(base, 0.3, 36, 58)
            brush.note(base + 2.5, 0.3, 36, 44)
            brush.note(base + 1, 0.2, 38, 56)
            brush.note(base + 3, 0.2, 38, 62)
        if bar % 4 == 3:
            brush.note(base + 3, 0.9, 40, 76)
        if bar % 8 == 7:
            for i in range(4):
                brush.note(base + 2 + i * 0.5, 0.4, 40, 48 + i * 9)
    return s


def _build_archive_battle_intensity():
    s = Song("archive_battle_intensity", 128, 4, 32, seed=257)
    cel = s.track(0, 8, "celesta lead", pan=74, vol=104, timing_ms=4.5, vel_jitter=5)
    clar = s.track(1, 71, "clarinet lead", pan=52, vol=110, timing_ms=5, vel_jitter=5)
    strings = s.track(2, 48, "strings", pan=42, vol=82, timing_ms=8, vel_jitter=4)
    harp = s.track(3, 46, "harp", pan=30, vol=80, timing_ms=5, vel_jitter=6)
    horn = s.track(4, 60, "horns", pan=60, vol=64, timing_ms=8, vel_jitter=4)
    vib = s.track(5, 92, "bowed vibraphone", pan=86, vol=62, timing_ms=9, vel_jitter=3)
    choir = s.track(6, 52, "soft choir", pan=66, vol=56, timing_ms=12, vel_jitter=3)
    timp = s.track(7, 47, "timpani", pan=56, vol=72, timing_ms=4, vel_jitter=5)
    drums = s.track(9, 40, "drum accents", pan=64, vol=74, drum=True, timing_ms=3, vel_jitter=6)

    add_melody(cel, FAST_D, 0, 4, vel=82, accent=7, legato=0.9)
    add_melody(clar, FAST_D, 0, 4, transpose=-12, vel=88, accent=7, legato=0.9)
    add_melody(clar, ARCHIVE_B_MELODY, 8, 4, transpose=-12, vel=92, accent=6, legato=0.93)
    add_melody(cel, ARCHIVE_B_MELODY, 8, 4, vel=62, accent=6, legato=0.9)
    add_melody(vib, THEME_D, 16, 4, vel=70, accent=4, legato=1.2)
    add_melody(cel, FAST_D, 24, 4, vel=88, accent=8, legato=0.9)
    add_melody(clar, FAST_D, 24, 4, transpose=-12, vel=94, accent=8, legato=0.9)
    add_melody(strings, FAST_D, 24, 4, vel=70, accent=6, legato=0.95)

    for bar in range(32):
        base = bar * 4
        sec = bar // 8
        ch = (ARCHIVE_B_CHORDS if sec == 1 else ARCHIVE_A_CHORDS)[bar % 8]
        root = m(ARCHIVE_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        strings.swell(base, 3.9, 46, 82, 52, vibrato=8)
        strings.chord(base, 3.85, tones[:3], 44 if sec != 2 else 36)
        if sec == 2:
            choir.swell(base, 3.9, 30, 80, 40, vibrato=12)
            choir.chord(base, 3.85, tones[:3], 40)
            for i, ni in enumerate([3, 4, 5]):
                harp.note(base + 2 + i * 0.5, 1.2, tones[ni], 46)
            if bar == 23:
                for i in range(8):
                    timp.note(base + i * 0.5, 0.4, "A2", 34 + i * 8)
        else:
            for i, ni in enumerate([0, 2, 3, 4]):
                harp.note(base + i * 0.25, 1.0, tones[ni], 56)
            horn.swell(base, 3.6, 40, 84, 46)
            horn.chord(base, 3.5, [tones[1], tones[2]], 48 if sec == 3 else 40)
            timp.note(base, 0.6, root if root >= 38 else root + 12, 70)
        if sec == 3:
            choir.swell(base, 3.9, 40, 84, 46, vibrato=12)
            choir.chord(base, 3.85, tones[:3], 46)
        if bar in (8, 24):
            drums.note(base, 3.0, 49, 58)
        if sec in (1, 3):
            drums.note(base + 1.75, 0.2, 54, 40)
            drums.note(base + 3.75, 0.2, 54, 48)
    return s


def _build_archive_boss_base():
    s = Song("archive_boss_base", 80, 4, 24, seed=263)
    box = s.track(0, 10, "music box", pan=70, vol=110, timing_ms=7, vel_jitter=4)
    clar = s.track(1, 71, "sleepy clarinet", pan=50, vol=104, timing_ms=12, vel_jitter=4)
    harp = s.track(2, 46, "harp", pan=32, vol=72, timing_ms=7, vel_jitter=5)
    bass = s.track(3, 43, "contrabass", pan=58, vol=92, timing_ms=6, vel_jitter=4)
    cello = s.track(4, 42, "cello", pan=68, vol=80, timing_ms=7, vel_jitter=4)
    timp = s.track(5, 47, "timpani", pan=62, vol=82, timing_ms=4, vel_jitter=5)
    taiko = s.track(6, 116, "slow drum", pan=64, vol=86, timing_ms=4, vel_jitter=4)

    add_melody(box, FOREST_LULLABY, 0, 4, vel=92, accent=5, legato=0.98)
    add_melody(clar, FOREST_LULLABY, 4, 4, transpose=-12, vel=82, accent=4, legato=0.99)
    add_melody(box, FOREST_LULLABY, 12, 4, vel=90, accent=5, legato=0.98)
    add_melody(clar, FOREST_LULLABY, 12, 4, transpose=-12, vel=76, accent=4, legato=0.99)
    add_melody(box, FOREST_LULLABY, 20, 4, vel=96, accent=5, legato=0.98)
    add_melody(clar, FOREST_LULLABY, 20, 4, transpose=-12, vel=84, accent=4, legato=0.99)
    for bar, notes in ARCHIVE_QUOTES.items():
        add_melody(clar, notes, bar, 4, transpose=-12, vel=80, accent=4, legato=0.97)

    for bar in range(24):
        base = bar * 4
        ch = ARCHIVE_BOSS_CHORDS[bar]
        phrase = bar // 4
        root = m(ARCHIVE_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        for i, ni in enumerate([0, 2, 3, 4, 5, 4, 3, 2]):
            harp.note(base + i * 0.5, 1.1, tones[ni], 52 if i % 4 == 0 else 40)
        bass.note(base, 1.8, root, 78)
        bass.note(base + 2, 1.6, root + 7, 62)
        cello.swell(base, 3.9, 46, 82, 50, vibrato=7)
        cello.note(base, 3.8, root + 12, 60)
        taiko.note(base, 0.8, "D2", 74 if phrase else 58)
        if phrase >= 2:
            taiko.note(base + 2.5, 0.5, "A1", 50)
            timp.note(base, 0.8, root if root >= 38 else root + 12, 64)
        if bar % 4 == 3 and phrase in (1, 2, 4):
            for i in range(6):
                timp.note(base + 2.5 + i * 0.25, 0.3, "A2", 36 + i * 8)
    return s


def _build_archive_boss_intensity():
    s = Song("archive_boss_intensity", 80, 4, 24, seed=269)
    violins = s.track(0, 48, "violins", pan=40, vol=104, timing_ms=10, vel_jitter=4)
    low = s.track(1, 49, "low strings", pan=72, vol=76, timing_ms=10, vel_jitter=4)
    brass = s.track(2, 61, "brass section", pan=56, vol=78, timing_ms=9, vel_jitter=4)
    horn = s.track(3, 60, "horns", pan=34, vol=88, timing_ms=9, vel_jitter=4)
    trombone = s.track(4, 57, "trombone", pan=80, vol=72, timing_ms=8, vel_jitter=4)
    choir = s.track(5, 52, "choir", pan=64, vol=82, timing_ms=12, vel_jitter=3)
    bells = s.track(6, 14, "tubular bells", pan=84, vol=64, timing_ms=6, vel_jitter=4)
    timp = s.track(7, 47, "timpani accents", pan=60, vol=70, timing_ms=4, vel_jitter=5)
    drums = s.track(9, 0, "cymbals", pan=64, vol=62, drum=True, timing_ms=4, vel_jitter=4)

    for start, grand in [(0, 0), (4, 1), (12, 2), (20, 3)]:
        add_melody(violins, FOREST_LULLABY, start, 4, vel=70 + grand * 8, accent=4, legato=1.0)
        if grand:
            add_melody(horn, FOREST_LULLABY, start, 4, transpose=-12, vel=66 + grand * 7,
                       accent=5, legato=0.98)
        if grand >= 2:
            add_melody(choir, FOREST_LULLABY, start, 4, transpose=-12, vel=62 + grand * 6,
                       accent=4, legato=1.0)
    for bar, notes in ARCHIVE_QUOTES.items():
        add_melody(horn, notes, bar, 4, transpose=-12, vel=92, accent=5, legato=0.97)
        add_melody(violins, notes, bar, 4, vel=76, accent=4, legato=1.0)
    # the Moonthief's own low phrase, under the lullaby
    add_melody(trombone, [FOREST_BOSS_LOW[0][0], FOREST_BOSS_LOW[0][1]], 12, 4,
               transpose=-12, vel=82, accent=4, legato=0.96)

    for bar in range(24):
        base = bar * 4
        ch = ARCHIVE_BOSS_CHORDS[bar]
        phrase = bar // 4
        root = m(ARCHIVE_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        level = [0, 1, 1, 2, 2, 3][phrase]
        low.swell(base, 3.9, 44, 90, 52, vibrato=9)
        low.chord(base, 3.85, tones[:3], 40 + level * 7)
        choir.swell(base, 3.9, 36, 86, 44, vibrato=12)
        choir.chord(base, 3.85, [tones[1], tones[2], tones[3]], 34 + level * 8)
        if level:
            brass.swell(base, 3.7, 40, 96, 50)
            brass.chord(base, 3.6, tones[:3], 30 + level * 10)
        if level >= 2:
            trombone.note(base + 2, 1.8, root + 12, 44 + level * 6)
        if level >= 1 and bar % 4 == 0:
            bells.note(base, 3.0, tones[3] + 12, 56 + level * 6)
        if level >= 2:
            timp.note(base, 0.8, root if root >= 38 else root + 12, 52 + level * 8)
        if bar in (12, 20):
            drums.note(base, 4.0, 49, 62)
        if bar == 19:
            for i in range(8):
                timp.note(base + 2 + i * 0.25, 0.3, "A2", 36 + i * 8)
    return s


def build_ending():
    s = Song("ending", 72, 4, 22, seed=271)
    box = s.track(0, 10, "music box", pan=70, vol=124, timing_ms=8, vel_jitter=4)
    harp = s.track(1, 46, "harp", pan=34, vol=84, timing_ms=8, vel_jitter=5)
    clar = s.track(2, 71, "clarinet", pan=52, vol=82, timing_ms=10, vel_jitter=4)
    strings = s.track(3, 49, "warm strings", pan=46, vol=76, timing_ms=12, vel_jitter=3)
    cel = s.track(4, 8, "celesta", pan=80, vol=80, timing_ms=7, vel_jitter=4)
    choir = s.track(5, 52, "soft choir", pan=62, vol=60, timing_ms=14, vel_jitter=3)
    vib = s.track(6, 92, "bowed vibraphone", pan=84, vol=54, timing_ms=10, vel_jitter=3)
    cello = s.track(7, 42, "cello", pan=68, vol=76, timing_ms=9, vel_jitter=4)
    horn = s.track(8, 60, "horn", pan=58, vol=68, timing_ms=10, vel_jitter=3)

    add_melody(box, LULLABY_MAJOR, 2, 4, vel=86, accent=4, legato=0.98)
    add_melody(clar, LULLABY_MAJOR, 8, 4, transpose=-12, vel=80, accent=4, legato=0.99)
    add_melody(cel, LULLABY_MAJOR, 8, 4, vel=50, accent=4, legato=0.98)
    add_melody(box, LULLABY_LAST_LINE, 12, 4, vel=92, accent=4, legato=0.98)
    add_melody(clar, LULLABY_LAST_LINE, 12, 4, transpose=-12, vel=84, accent=4, legato=0.99)
    # he nods off: the theme's head, far away
    add_melody(cel, [[(0, 2, "D5"), (2, 2, "F#5")], [(0, 4, "A5")]], 6, 4, vel=72, accent=3,
               legato=0.98)
    # the meadow's opening, once more
    add_melody(horn, [[(0, 2, "D4"), (2, 2, "F#4")], [(0, 4, "A4")]], 16, 4, vel=70, accent=3,
               legato=0.98)
    add_melody(cel, [[(0, 2, "D5"), (2, 2, "F#5")], [(0, 4, "A5")],
                     [(0, 1, "G5"), (1, 1, "A5"), (2, 2, "B5")], [(0, 4, "G#5")]], 16, 4,
               vel=66, accent=3, legato=0.98)

    for bar in range(21):
        base = bar * 4
        ch = ENDING_CHORDS[bar]
        root = m(ARCHIVE_ROOTS[ch])
        tones = _forest_tones(ch, 3)
        last = bar == 20
        if last:
            for i, ni in enumerate([0, 2, 3, 4, 5]):
                harp.note(base + i * 0.25, 7.0, tones[ni], 56)
        else:
            for i, ni in enumerate([0, 2, 3, 4, 5, 4, 3, 2]):
                if (bar < 2 or bar in (6, 7)) and i % 2:
                    continue
                harp.note(base + i * 0.5, 1.4, tones[ni], 48 - i)
        dur = 7.4 if last else 3.9
        strings.swell(base, dur, 36, 80 if bar >= 8 else 62, 34 if last else 46)
        strings.chord(base, dur * 0.98, tones[:3], 44)
        if bar >= 8:
            cello.swell(base, dur, 44, 78, 36, vibrato=7)
            cello.note(base, dur * 0.97, root + 12, 52)
        if bar in (0, 1, 6, 7, 18, 19):
            vib.swell(base, 3.9, 26, 80, 30)
            vib.note(base, 3.8, tones[4] + 12, 42)
        if bar >= 12:
            choir.swell(base, dur, 30, 78 if bar < 18 else 60, 26, vibrato=10)
            choir.chord(base, dur * 0.98, tones[:3], 42)
    box.note(80, 3, "F#5", 62)
    box.note(81.5, 4, "A5", 54)
    box.note(83, 5, "D6", 46)
    return s


# ---------------------------------------------------------------------------
# Rendering pipeline
# ---------------------------------------------------------------------------
def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"command failed ({r.returncode}): {' '.join(map(str, cmd))}\n{r.stderr[-1500:]}")
    return r


def make_reverb_ir(path, length=1.5, decay=0.38, predelay=0.018, seed=7):
    rng = np.random.default_rng(seed)
    n = int(length * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2), dtype=np.float64)
    pre = int(predelay * SR)
    for ch in range(2):
        noise = rng.standard_normal(n)
        # damp highs slightly
        spec = np.fft.rfft(noise)
        freqs = np.fft.rfftfreq(n, 1 / SR)
        spec *= 1.0 / (1.0 + (freqs / 5200.0) ** 2) ** 0.5
        spec[freqs < 140] *= (freqs[freqs < 140] / 140.0) ** 1.5
        noise = np.fft.irfft(spec, n)
        env = np.exp(-t / decay) * (1 - np.exp(-t / 0.006))
        noise *= env
        # early reflections
        for (ms, amp) in [(13, 0.5), (21, 0.38), (34, 0.28), (49, 0.2), (71, 0.14)]:
            idx = int(ms * 1e-3 * SR) + (ch * 37)
            if idx < n:
                noise[idx] += amp * rng.standard_normal() * 2.0
        ir[pre:, ch] = noise[: n - pre]
        ir[:, ch] /= max(1e-9, np.sqrt(np.sum(ir[:, ch] ** 2)))
    write_wav(path, ir, SR)
    return path


def write_wav(path, data, sr=SR):
    """Write float array (n,) or (n, ch) as 16-bit PCM wav."""
    data = np.asarray(data, dtype=np.float64)
    if data.ndim == 1:
        data = data[:, None]
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    if peak > 0.999:
        data = data / peak * 0.999
    pcm = np.clip(data * 32767.0, -32768, 32767).astype("<i2")
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(data.shape[1])
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def read_wav(path):
    with wave.open(str(path), "rb") as w:
        nch = w.getnchannels()
        sr = w.getframerate()
        sw = w.getsampwidth()
        raw = w.readframes(w.getnframes())
    if sw == 2:
        x = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    elif sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        v = b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int8).astype(np.int32) << 16)
        x = v.astype(np.float64) / 8388608.0
    elif sw == 4:
        x = np.frombuffer(raw, dtype="<i4").astype(np.float64) / 2147483648.0
    else:
        raise ValueError("unsupported wav sample width")
    return x.reshape(-1, nch), sr


def probe_channels(path):
    p = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                        "stream=channels,sample_rate", "-of", "json", str(path)],
                       capture_output=True, text=True)
    info = json.loads(p.stdout)["streams"][0]
    return int(info["channels"]), int(info["sample_rate"])


def read_wav_float(path):
    """Read a float wav (pcm_f32le) via ffmpeg as float32 numpy."""
    r = subprocess.run([FFMPEG, "-v", "error", "-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le", "-"],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode()[-500:])
    ch, sr = probe_channels(path)
    x = np.frombuffer(r.stdout, dtype="<f4").astype(np.float64)
    return x.reshape(-1, ch), sr


def decode_audio(path):
    """Decode any audio file to float stereo/mono numpy via ffmpeg."""
    r = subprocess.run([FFMPEG, "-v", "error", "-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le", "-"],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode()[-500:])
    ch, sr = probe_channels(path)
    x = np.frombuffer(r.stdout, dtype="<f4").astype(np.float64)
    return x.reshape(-1, ch), sr


def render_fluidsynth(song, midi_path, wav_path, passes=1, tail_beats=4, gain=0.5):
    song.write_midi(midi_path, passes=passes, tail_beats=tail_beats)
    run([FLUIDSYNTH, "-ni", "-F", str(wav_path), "-O", "float", "-r", str(SR), "-g", str(gain),
         "-o", "synth.reverb.active=0", "-o", "synth.chorus.active=0", SF, str(midi_path)])
    return wav_path


def ffmpeg_process(src, dst, af, extra_in=None):
    cmd = [FFMPEG, "-y", "-v", "error", "-i", str(src)]
    if extra_in:
        cmd += ["-i", str(extra_in)]
    if extra_in:
        cmd += ["-filter_complex", af, "-map", "[out]"]
    else:
        cmd += ["-af", af]
    cmd += [str(dst)]
    run(cmd)
    return dst


def measure_loudnorm(path):
    r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", str(path), "-af",
                        "loudnorm=I=-16:TP=-1.0:LRA=14:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True)
    m = re.search(r"\{[^{}]*\}", r.stderr, re.S)
    if not m:
        raise RuntimeError("loudnorm parse failed: " + r.stderr[-500:])
    return json.loads(m.group(0))


def encode_ogg(src_wav, dst_ogg, q=5):
    run([FFMPEG, "-y", "-v", "error", "-i", str(src_wav), "-c:a", "libvorbis", "-q:a", str(q),
         "-ar", str(SR), str(dst_ogg)])
    return dst_ogg


def write_float_wav(x, path):
    x = np.asarray(x, dtype=np.float32)
    if x.ndim == 1:
        x = x[:, None]
    raw = x.astype("<f4").tobytes()
    r = subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ar", str(SR),
                        "-ac", str(x.shape[1]), "-i", "-", "-c:a", "pcm_f32le", str(path)],
                       input=raw, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode()[-400:])
    return path


def render_loop_wrapped(song, prefix, tail_beats=8, gain=0.5):
    """Render one pass and wrap its release tail onto the start: exact seamless dry loop."""
    midi = CACHE / f"{prefix}.mid"
    raw = CACHE / f"{prefix}_raw.wav"
    loop_wav = CACHE / f"{prefix}_loop.wav"
    render_fluidsynth(song, midi, raw, passes=1, tail_beats=tail_beats, gain=gain)
    x, sr = read_wav_float(raw)
    loop_sec = song.loop_seconds()
    L = int(round(loop_sec * SR))
    if len(x) < L:
        raise RuntimeError(f"render shorter than loop for {prefix}: {len(x)} < {L}")
    loop = x[:L].copy()
    tail = x[L:]
    for k in range(0, len(tail), L):
        seg = tail[k:k + L]
        loop[:len(seg)] += seg
    write_float_wav(loop, loop_wav)
    return loop_wav, L, loop_sec


def _chain_with_reverb(eq_chain, wet, trim_expr):
    parts = [f"[0:a]asplit=2[dry][src]",
             f"[src][1:a]afir=dry=0:wet={wet}:gtype=none:irnorm=-1:irlink=false[wet]",
             "[dry][wet]amix=inputs=2:weights='1 1':normalize=0"]
    tail = [eq_chain, "aresample=44100"]
    if trim_expr:
        tail.append(trim_expr)
    return ";".join(parts) + "," + ",".join(tail) + "[out]"


def _chain_no_reverb(eq_chain, trim_expr):
    parts = [eq_chain, "aresample=44100"]
    if trim_expr:
        parts.append(trim_expr)
    return "[0:a]" + ",".join(parts) + "[out]"


def loudnorm_linear_to_ogg(src_wav, dst_ogg, ir_path, eq_chain, wet, loop_len=None,
                           target_lufs=-16.0, tp=-1.0, max_samples=None, fade_out_sec=0.0):
    """Reverb + EQ via ffmpeg, sample-exact loop trim (3 repeats -> middle), linear loudness, OGG q5."""
    cache_wav = CACHE / (Path(dst_ogg).stem + "_proc.wav")
    trim_expr = ""
    if loop_len is not None:
        trim_expr = f"atrim=start_sample={loop_len}:end_sample={2 * loop_len},asetpts=PTS-STARTPTS"
    elif max_samples is not None:
        trim_expr = f"atrim=end_sample={max_samples},asetpts=PTS-STARTPTS"
        if fade_out_sec > 0:
            trim_expr += f",afade=t=out:st={max(0.0, max_samples / SR - fade_out_sec):.4f}:d={fade_out_sec}"
    cmd = [FFMPEG, "-y", "-v", "error"]
    if loop_len is not None:
        cmd += ["-stream_loop", "2"]
    cmd += ["-i", str(src_wav)]
    if ir_path is not None:
        cmd += ["-i", str(ir_path)]
        fc = _chain_with_reverb(eq_chain, wet, trim_expr)
        cmd += ["-filter_complex", fc, "-map", "[out]"]
    else:
        fc = _chain_no_reverb(eq_chain, trim_expr)
        cmd += ["-filter_complex", fc, "-map", "[out]"]
    cmd += ["-c:a", "pcm_f32le", str(cache_wav)]
    run(cmd)
    m = measure_loudnorm(cache_wav)
    input_i = float(m["input_i"])
    input_tp = float(m["input_tp"])
    gain_db = target_lufs - input_i
    max_gain_peak = tp - input_tp
    if gain_db > max_gain_peak:
        gain_db = max_gain_peak
    run([FFMPEG, "-y", "-v", "error", "-i", str(cache_wav), "-af", f"volume={gain_db:.3f}dB",
         "-c:a", "libvorbis", "-q:a", "5", "-ar", str(SR), str(dst_ogg)])
    return {"gain_db": gain_db, "measured_i": input_i, "measured_tp": input_tp, "target": target_lufs}


def limiter_gain(mix, ceiling=0.88, lookahead_ms=3.0, release_ms=90.0):
    """Look-ahead linked peak limiter gain curve (<= 1) for a stereo mix."""
    peak = np.max(np.abs(mix), axis=1)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
    W = max(1, int(lookahead_ms * 1e-3 * SR))
    g = need.copy()
    for k in range(1, W + 1):
        g[:-k] = np.minimum(g[:-k], need[k:])
    # smooth the corners with a short moving average, then release recovery
    kernel = np.hanning(W * 2 + 1)
    kernel /= kernel.sum()
    g = np.convolve(g, kernel, mode="same")
    g = np.minimum(g, need)
    rel = math.exp(-1.0 / (release_ms * 1e-3 * SR))
    out = np.empty_like(g)
    cur = 1.0
    gl = g.tolist()
    for i in range(len(gl)):
        t = gl[i]
        if t < cur:
            cur = t
        else:
            cur = t + (cur - t) * rel
        out[i] = cur
    return out


def circular_limiter_gain(x, ceiling=0.88, lookahead_ms=4.0, release_ms=120.0):
    peak = np.max(np.abs(x), axis=1)
    n = len(peak)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
    W = max(1, int(lookahead_ms * 1e-3 * SR))
    ext = np.concatenate([need, need[:W]])
    g = ext.copy()
    for k in range(1, W + 1):
        g[:-k] = np.minimum(g[:-k], ext[k:])
    g = g[:n]
    kernel = np.hanning(W * 2 + 1)
    kernel /= kernel.sum()
    pad = np.concatenate([g[-W:], g, g[:W]])
    gs = np.convolve(pad, kernel, mode="same")[W:W + n]
    gs = np.minimum(gs, need)
    rel = math.exp(-1.0 / (release_ms * 1e-3 * SR))
    out = np.empty(n)
    cur = 1.0
    for i in range(n):
        t = gs[i]
        cur = t if t < cur else t + (cur - t) * rel
    for i in range(n):
        t = gs[i]
        cur = t if t < cur else t + (cur - t) * rel
        out[i] = cur
    return out


def loudnorm_limited_loop_to_ogg(src_wav, dst_ogg, ir_path, eq_chain, wet, loop_len,
                                 target_lufs=-16.0, tp=-1.0):
    """Circular look-ahead limiter mastering for a single loop track."""
    cache_wav = CACHE / (Path(dst_ogg).stem + "_proc.wav")
    trim_expr = f"atrim=start_sample={loop_len}:end_sample={2 * loop_len},asetpts=PTS-STARTPTS"
    fc = _chain_with_reverb(eq_chain, wet, trim_expr)
    run([FFMPEG, "-y", "-v", "error", "-stream_loop", "2", "-i", str(src_wav),
         "-i", str(ir_path), "-filter_complex", fc, "-map", "[out]",
         "-c:a", "pcm_f32le", str(cache_wav)])
    x, _ = read_wav_float(cache_wav)
    tmp_mix = CACHE / (Path(dst_ogg).stem + "_mix.wav")
    master_wav = CACHE / (Path(dst_ogg).stem + "_master.wav")
    ceiling = 10 ** ((tp - 0.35) / 20.0)
    first_i = first_tp = None
    last_i = last_tp = None
    for _ in range(6):
        write_float_wav(x, tmp_mix)
        m = measure_loudnorm(tmp_mix)
        last_i = float(m["input_i"])
        last_tp = float(m["input_tp"])
        if first_i is None:
            first_i, first_tp = last_i, last_tp
        gain_db = target_lufs - last_i
        if abs(gain_db) < 0.05 and last_tp <= tp:
            break
        x = x * (10 ** (gain_db / 20.0))
        if float(np.max(np.abs(x))) > ceiling:
            g = circular_limiter_gain(x, ceiling)
            x = x * g[:, None]
    write_float_wav(x, master_wav)
    run([FFMPEG, "-y", "-v", "error", "-i", str(master_wav), "-c:a", "libvorbis", "-q:a", "5",
         "-ar", str(SR), str(dst_ogg)])
    return {"gain_db": round(target_lufs - first_i, 2), "measured_i": round(first_i, 2),
            "measured_tp": round(first_tp, 2), "target": target_lufs}


def loudnorm_pair_to_ogg(src_base, src_int, dst_base, dst_int, ir_path, eq_chain, wet,
                         loop_len, target_lufs=-16.0, tp=-1.0):
    """Reverb + EQ both stems, then master the pair with a linked limiter so base+intensity = target LUFS."""
    trim_expr = f"atrim=start_sample={loop_len}:end_sample={2 * loop_len},asetpts=PTS-STARTPTS"
    proc_wavs = []
    for src, dst in ((src_base, dst_base), (src_int, dst_int)):
        cache_wav = CACHE / (Path(dst).stem + "_proc.wav")
        fc = _chain_with_reverb(eq_chain, wet, trim_expr)
        run([FFMPEG, "-y", "-v", "error", "-stream_loop", "2", "-i", str(src),
             "-i", str(ir_path), "-filter_complex", fc, "-map", "[out]",
             "-c:a", "pcm_f32le", str(cache_wav)])
        proc_wavs.append(cache_wav)
    xb, sr = read_wav_float(proc_wavs[0])
    xi, sr2 = read_wav_float(proc_wavs[1])
    n = min(len(xb), len(xi))
    xb = xb[:n].copy()
    xi = xi[:n].copy()
    ceiling = 10 ** ((tp - 0.6) / 20.0)
    tmp_mix = CACHE / (Path(dst_base).stem + "_mix.wav")
    total_gain_db = 0.0
    last_i = None
    last_tp = None
    for it in range(4):
        mix = xb + xi
        write_float_wav(mix, tmp_mix)
        m = measure_loudnorm(tmp_mix)
        last_i = float(m["input_i"])
        last_tp = float(m["input_tp"])
        gain_db = target_lufs - last_i
        if abs(gain_db) < 0.06 and np.max(np.abs(mix)) <= ceiling:
            break
        gain = 10 ** (gain_db / 20.0)
        xb *= gain
        xi *= gain
        total_gain_db += gain_db
        mix = xb + xi
        if np.max(np.abs(mix)) > ceiling:
            g = limiter_gain(mix, ceiling)
            xb *= g[:, None]
            xi *= g[:, None]
    out_wavs = []
    for x, dst in ((xb, dst_base), (xi, dst_int)):
        wav = CACHE / (Path(dst).stem + "_master.wav")
        write_float_wav(x, wav)
        run([FFMPEG, "-y", "-v", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "5",
             "-ar", str(SR), str(dst)])
        out_wavs.append(wav)
    return {"gain_db": round(total_gain_db, 2), "measured_i": round(last_i, 2),
            "measured_tp": round(last_tp, 2), "target": target_lufs}


def trim_tail_wav(src, dst, max_seconds):
    """Trim a non-loop render to a max duration with a tiny fade out."""
    x, sr = read_wav_float(src)
    n = min(len(x), int(round(max_seconds * sr)))
    x = x[:n].copy()
    fade = int(0.02 * sr)
    if len(x) > fade:
        x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    # write float wav via ffmpeg? use raw f32 -> wav with ffmpeg
    raw = x.astype("<f4").tobytes()
    r = subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", str(x.shape[1]),
                        "-i", "-", "-c:a", "pcm_f32le", str(dst)], input=raw, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode()[-500:])
    return dst


# ---------------------------------------------------------------------------
# DSP toolkit for SFX / ambience
# ---------------------------------------------------------------------------
def freq_of(pitch):
    if isinstance(pitch, str):
        pitch = m(pitch)
    return 440.0 * 2.0 ** ((pitch - 69) / 12.0)


def tt(n):
    return np.arange(n, dtype=np.float64) / SR


def sine(freq, n, phase=0.0):
    if np.isscalar(freq):
        return np.sin(2 * np.pi * freq * tt(n) + phase)
    ph = 2 * np.pi * np.cumsum(np.asarray(freq, dtype=np.float64)) / SR
    return np.sin(ph + phase)


def saw(freq, n, phase=0.0):
    if np.isscalar(freq):
        ph = freq * tt(n) + phase
    else:
        ph = np.cumsum(np.asarray(freq, dtype=np.float64)) / SR + phase
    return 2.0 * (ph - np.floor(ph + 0.5))


def square(freq, n, duty=0.5, phase=0.0):
    if np.isscalar(freq):
        ph = freq * tt(n) + phase
    else:
        ph = np.cumsum(np.asarray(freq, dtype=np.float64)) / SR + phase
    return np.where((ph % 1.0) < duty, 1.0, -1.0)


def white(n, rng):
    return rng.standard_normal(n)


def pink(n, rng):
    w = rng.standard_normal(n)
    spec = np.fft.rfft(w)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    spec[1:] /= np.sqrt(f[1:])
    spec[0] = 0
    y = np.fft.irfft(spec, n)
    return y / (np.std(y) + 1e-9)


def _fft_gain(x, fn):
    n = len(x)
    pad = 1
    while pad < n + 4096:
        pad <<= 1
    xp = np.zeros(pad)
    xp[:n] = x
    X = np.fft.rfft(xp)
    f = np.fft.rfftfreq(pad, 1.0 / SR)
    X *= fn(np.maximum(f, 1e-6))
    return np.fft.irfft(X, pad)[:n]


def lowpass(x, cutoff, order=2):
    return _fft_gain(x, lambda f: 1.0 / np.sqrt(1.0 + (f / cutoff) ** (2 * order)))


def highpass(x, cutoff, order=2):
    return _fft_gain(x, lambda f: (f / cutoff) ** order / np.sqrt(1.0 + (f / cutoff) ** (2 * order)))


def bandpass(x, lo, hi, order=2):
    return _fft_gain(x, lambda f: (1.0 / np.sqrt(1.0 + (lo / f) ** (2 * order))) *
                                 (1.0 / np.sqrt(1.0 + (f / hi) ** (2 * order))))


def peak_eq(x, f0, gain_db, q=1.0):
    lin = 10 ** (gain_db / 20.0)
    def fn(f):
        w = f / f0
        resp = 1.0 / np.sqrt(1.0 + (q * (w - 1.0 / w)) ** 2)
        return 1.0 + (lin - 1.0) * resp
    return _fft_gain(x, fn)


def svf_bp(x, fc, q=1.0):
    """Chamberlin state-variable bandpass, fc may be an array (Hz)."""
    n = len(x)
    out = np.empty(n, dtype=np.float64)
    fcs = np.full(n, float(fc)) if np.isscalar(fc) else np.asarray(fc, dtype=np.float64)
    low = 0.0
    band = 0.0
    damp = float(q)
    for i in range(n):
        fc_i = min(max(float(fcs[i]), 20.0), SR * 0.16)
        f = 2.0 * math.sin(math.pi * fc_i / SR)
        high = x[i] - low - damp * band
        band += f * high
        low += f * band
        out[i] = band
    return out


def svf_lp(x, fc, q=1.0):
    n = len(x)
    out = np.empty(n, dtype=np.float64)
    fcs = np.full(n, float(fc)) if np.isscalar(fc) else np.asarray(fc, dtype=np.float64)
    low = 0.0
    band = 0.0
    damp = float(q)
    for i in range(n):
        fc_i = min(max(float(fcs[i]), 20.0), SR * 0.16)
        f = 2.0 * math.sin(math.pi * fc_i / SR)
        high = x[i] - low - damp * band
        band += f * high
        low += f * band
        out[i] = low
    return out


def env_adsr(n, a=0.005, d=0.05, s=0.5, r=0.05):
    a_n = max(1, int(a * SR))
    d_n = max(1, int(d * SR))
    r_n = max(1, int(r * SR))
    e = np.full(n, s, dtype=np.float64)
    if a_n > n:
        a_n = n
    e[:a_n] = np.linspace(0, 1, a_n)
    if a_n < n:
        end = min(n, a_n + d_n)
        e[a_n:end] = np.linspace(1, s, end - a_n)
    if r_n < n:
        e[-r_n:] *= np.linspace(1, 0, r_n)
    return e


def exp_env(n, tau, attack=0.002):
    t = tt(n)
    e = np.exp(-t / max(tau, 1e-4))
    a = max(1, int(attack * SR))
    if a < n:
        e[:a] *= np.linspace(0, 1, a)
    else:
        e[:] *= np.linspace(0, 1, n)
    return e


def fm_tone(fc, n, ratio=2.0, index=1.0, index_tau=0.1, phase=0.0):
    t = tt(n)
    if np.isscalar(fc):
        ph = 2 * np.pi * fc * t
    else:
        ph = 2 * np.pi * np.cumsum(np.asarray(fc, dtype=np.float64)) / SR
    idx = index * np.exp(-t / max(index_tau, 1e-4)) if index_tau else np.full(n, index)
    return np.sin(ph + idx * np.sin(ratio * ph) + phase)


def bell_tone(freq, dur, decay=0.25, bright=1.0, rng=None):
    n = max(8, int(dur * SR))
    t = tt(n)
    y = np.zeros(n)
    partials = [(1.0, 1.0, 1.0), (2.0, 0.32, 0.75), (2.76, 0.24, 0.55),
                (4.07, 0.14, 0.4), (5.4, 0.09, 0.3), (8.9, 0.04, 0.2)]
    for ratio, amp, dec in partials:
        f = freq * ratio
        if f > SR * 0.45:
            continue
        ph = rng.uniform(0, 2 * np.pi) if rng is not None else 0.0
        y += amp * (bright ** math.log2(ratio)) * np.sin(2 * np.pi * f * t + ph) * np.exp(-t / (decay * dec))
    a = max(1, int(0.002 * SR))
    if a < n:
        y[:a] *= np.linspace(0, 1, a)
    return y


def reverb_mono(x, wet=0.22, decay=0.35, length=1.0, seed=5, damp=5500.0):
    rng = np.random.default_rng(seed)
    n_ir = int(length * SR)
    t = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-t / decay) * (1 - np.exp(-t / 0.005))
    spec = np.fft.rfft(ir)
    f = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec *= 1.0 / np.sqrt(1.0 + (f / damp) ** 2)
    spec[f < 120] *= (f[f < 120] / 120.0)
    ir = np.fft.irfft(spec, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    n = len(x) + n_ir - 1
    pad = 1 << (n - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, pad) * np.fft.rfft(ir, pad), pad)[:n]
    out = np.zeros(n)
    out[:len(x)] += x
    out += wet * y
    return out


def finish_sfx(x, peak_db=-2.0, fade_in=0.0015, fade_out=0.012, trim=True):
    x = np.asarray(x, dtype=np.float64)
    x = x - np.mean(x)
    n = len(x)
    fi = min(n // 2, max(1, int(fade_in * SR)))
    fo = min(n // 2, max(1, int(fade_out * SR)))
    x[:fi] *= np.linspace(0, 1, fi) ** 0.7
    x[-fo:] *= np.linspace(1, 0, fo) ** 1.2
    if trim:
        # trim trailing near-silence but keep natural tail
        thr = np.max(np.abs(x)) * 0.0008
        idx = np.where(np.abs(x) > thr)[0]
        if len(idx):
            end = min(n, idx[-1] + int(0.02 * SR))
            x = x[:end]
    peak = np.max(np.abs(x)) + 1e-9
    x *= 10 ** (peak_db / 20.0) / peak
    return x


def add_crackles(out, rng, count, f_lo, f_hi, dur_range=(0.004, 0.02), gain=0.4, span=None):
    n = len(out)
    span = span or (0.02, 0.85)
    for _ in range(count):
        t0 = rng.uniform(span[0], span[1]) * n
        dur = rng.uniform(*dur_range)
        ln = max(8, int(dur * SR))
        start = int(t0)
        if start + ln > n:
            continue
        w = rng.standard_normal(ln) * np.exp(-np.linspace(0, 4, ln))
        fc = rng.uniform(f_lo, f_hi)
        w = bandpass(w, fc * 0.6, fc * 1.6)
        out[start:start + ln] += w * gain * rng.uniform(0.4, 1.0)


# ---------------------------------------------------------------------------
# SFX definitions (each returns mono float array)
# ---------------------------------------------------------------------------
def sfx_uiHover(rng, v):
    n = int(0.075 * SR)
    f = 1350 * rng.uniform(0.94, 1.07) * (1 + 0.05 * v)
    y = sine(f, n) * exp_env(n, 0.018, 0.003)
    y += 0.25 * sine(f * 2, n) * exp_env(n, 0.01, 0.003)
    return finish_sfx(y, peak_db=-5.0)


def sfx_uiClick(rng, v):
    n = int(0.095 * SR)
    f = 720 * rng.uniform(0.93, 1.08) * (1 + 0.04 * v)
    t = tt(n)
    fr = f * (1 + 0.25 * np.exp(-t / 0.01))
    y = sine(fr, n) * exp_env(n, 0.02, 0.0015)
    y += 0.35 * sine(fr * 2.02, n) * exp_env(n, 0.009, 0.001)
    click = highpass(white(n, rng), 2500) * exp_env(n, 0.004, 0.0005)
    y += 0.45 * click
    return finish_sfx(y, peak_db=-3.0)


def sfx_uiPick(rng, v):
    dur = 0.32
    n = int(dur * SR)
    y = np.zeros(n)
    base = rng.uniform(0.96, 1.05)
    for i, pitch in enumerate([86, 93] if v == 0 else [88, 95]):
        b = bell_tone(freq_of(pitch) * base, 0.25, decay=0.12, bright=1.1, rng=rng)
        st = int(i * 0.055 * SR)
        y[st:st + len(b)] += b[: n - st]
    return finish_sfx(reverb_mono(y, 0.16, 0.22, 0.5, seed=101 + v), peak_db=-3.0)


def sfx_swing(rng, v, variant):
    dur = [0.22, 0.26, 0.3][variant] + rng.uniform(-0.01, 0.02)
    n = int(dur * SR)
    t = tt(n) / dur
    lo = [500, 650, 420][variant] * rng.uniform(0.9, 1.1)
    hi = [2400, 2900, 1900][variant] * rng.uniform(0.9, 1.1)
    fc = lo + (hi - lo) * np.sin(np.pi * t) ** 1.4
    src = white(n, rng) * 0.8 + 0.25 * saw(fc * 0.35, n)
    y = svf_bp(src, fc, q=0.55)
    env = (np.sin(np.pi * t) ** 1.6) * (0.35 + 0.65 * np.exp(-((t - 0.35) / 0.25) ** 2))
    y *= env
    y = highpass(y, 180)
    return finish_sfx(reverb_mono(y, 0.1, 0.18, 0.4, seed=110 + v + variant * 7), peak_db=-3.0)


def _hit_core(rng, dur, thump_hi, thump_lo, thump_tau, crack_gain, sparkle_gain,
              bright=1.0, body_gain=0.8, snap_gain=0.6, low_mid=0.0, thump_gain=1.0):
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # low thump with a little second harmonic for chest
    f = thump_lo + (thump_hi - thump_lo) * np.exp(-t / 0.032)
    thump = sine(f, n) * exp_env(n, thump_tau, 0.0008)
    y += thump_gain * thump
    y += 0.18 * thump_gain * sine(f * 2.0, n) * exp_env(n, thump_tau * 0.55, 0.001)
    if low_mid > 0:
        y += low_mid * sine(f * 1.5, n) * exp_env(n, thump_tau * 0.8, 0.0012)
    # low-mid body
    body = bandpass(white(n, rng), 140, 560) * exp_env(n, 0.06, 0.0008)
    y += body_gain * body
    y += 0.35 * body_gain * bandpass(white(n, rng), 240, 900) * exp_env(n, 0.045, 0.0008)
    # mid crack (kept below the harsh range)
    crack = bandpass(white(n, rng), 650 * bright, 2400 * bright) * exp_env(n, 0.012, 0.0005)
    y += crack_gain * crack
    # sharp transient snap
    snap = bandpass(white(n, rng), 1500, 4200) * exp_env(n, 0.0032, 0.0002)
    y += snap_gain * snap
    # gentle D-major-pentatonic sparkle tail
    for i, pitch in enumerate([86, 88, 90, 93, 95]):
        f_s = freq_of(pitch) * rng.uniform(0.99, 1.01)
        tau = rng.uniform(0.035, 0.085)
        y += sparkle_gain * rng.uniform(0.22, 0.45) * sine(f_s, n, rng.uniform(0, 6)) * exp_env(n, tau, 0.002)
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.35) / 1.35
    return y


def sfx_hit(rng, v):
    dur = 0.3 + 0.03 * v
    y = _hit_core(rng, dur, 150 * (1 + 0.05 * v), 52, 0.065, 0.85, 0.2,
                  body_gain=1.65, snap_gain=0.82, low_mid=0.1, thump_gain=0.95)
    return finish_sfx(reverb_mono(y, 0.07, 0.14, 0.42, seed=130 + v), peak_db=-1.8, fade_in=0.0004)


def sfx_critHit(rng, v):
    dur = 0.46 + 0.04 * v
    y = _hit_core(rng, dur, 170 * (1 + 0.05 * v), 44, 0.09, 1.0, 0.3,
                  bright=1.05, body_gain=1.9, snap_gain=1.05, low_mid=0.12, thump_gain=0.9)
    n = len(y)
    # metallic ring
    ring = fm_tone(freq_of(88 + v * 2), n, ratio=2.76, index=1.8, index_tau=0.07)
    ring *= exp_env(n, 0.11, 0.002)
    y[:len(ring)] += 0.2 * ring[:len(y)]
    # bright chime, soft partials
    b = bell_tone(freq_of(93), 0.35, decay=0.16, bright=1.05, rng=rng)
    y[:len(b)] += 0.24 * b[:len(y)]
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.2) / 1.2
    return finish_sfx(reverb_mono(y, 0.12, 0.2, 0.55, seed=140 + v), peak_db=-2.0, fade_in=0.0004)


def sfx_hitHeavy(rng, v):
    dur = 0.42 + 0.04 * v
    n = int(dur * SR)
    t = tt(n)
    y = _hit_core(rng, dur, 118 * (1 + 0.05 * v), 38, 0.115, 0.78, 0.16,
                  bright=0.95, body_gain=5.0, snap_gain=1.0, low_mid=0.05, thump_gain=0.68)
    # extra chest thump and wooden body
    f = 52 + 18 * np.exp(-t / 0.05)
    y += 0.16 * sine(f, n) * exp_env(n, 0.17, 0.002)
    y += 1.0 * bandpass(white(n, rng), 110, 420) * exp_env(n, 0.075, 0.001)
    y = lowpass(y, 4600)
    y = np.tanh(y * 1.25) / 1.25
    return finish_sfx(reverb_mono(y, 0.08, 0.16, 0.45, seed=145 + v), peak_db=-1.5, fade_in=0.0004)


def sfx_abilityReady(rng, v):
    dur = 0.42
    n = int(dur * SR)
    y = np.zeros(n)
    notes = [(81, 0.0), (86, 0.085)] if v == 0 else [(78, 0.0), (81, 0.085)]
    for pitch, st_t in notes:
        ln = int(0.34 * SR)
        t = tt(ln)
        f = freq_of(pitch) * rng.uniform(0.996, 1.004)
        env = (1 - np.exp(-t / 0.006)) * np.exp(-t / 0.085)
        tone = np.sin(2 * np.pi * f * t) + 0.2 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.04)
        tone += 0.05 * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.02)
        tone = lowpass(tone, 3000) * env
        st = int(st_t * SR)
        if st < n:
            y[st:st + ln] += tone[: n - st] * 0.8
    return finish_sfx(reverb_mono(y, 0.11, 0.18, 0.36, seed=146 + v), peak_db=-3.5, fade_in=0.002, fade_out=0.02)


def sfx_denied(rng, v):
    dur = 0.17
    n = int(dur * SR)
    y = np.zeros(n)
    base = [185.0, 160.0][v % 2] * rng.uniform(0.96, 1.04)
    for i, st_t in enumerate([0.0, 0.075]):
        ln = int(0.045 * SR)
        t = tt(ln)
        f = base * (1.0 if i == 0 else 0.88)
        tick = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t)) * np.exp(-t / 0.012)
        tick *= (1 - np.exp(-t / 0.0015))
        tick += 0.35 * bandpass(white(ln, rng), 180, 650) * exp_env(ln, 0.006, 0.0005)
        tick = lowpass(tick, 900)
        st = int(st_t * SR)
        if st < n:
            y[st:st + ln] += tick[: n - st] * (0.85 if i == 0 else 0.7)
    y = lowpass(y, 1100)
    return finish_sfx(y, peak_db=-3.5, fade_in=0.0008, fade_out=0.02)


def sfx_tutorialStep(rng, v):
    dur = 0.52
    n = int(dur * SR)
    y = np.zeros(n)
    arp = [74, 78, 81, 86] if v == 0 else [76, 78, 81, 86]
    for i, pitch in enumerate(arp):
        f = freq_of(pitch) * rng.uniform(0.996, 1.004)
        ln = int(0.42 * SR)
        t = tt(ln)
        env = (1 - np.exp(-t / 0.004)) * np.exp(-t / 0.11)
        tone = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.06)
        tone += 0.1 * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.03)
        tone = lowpass(tone, 4200) * env
        st = int(i * 0.065 * SR)
        if st < n:
            y[st:st + ln] += tone[: n - st] * (0.62 - i * 0.04)
    y += _light_shimmer(n, rng, 0.05, scale=[86, 88, 90, 93, 95])
    return finish_sfx(reverb_mono(y, 0.18, 0.24, 0.52, seed=147 + v), peak_db=-3.0, fade_in=0.0015)


def sfx_hurt(rng, v):
    dur = 0.26
    n = int(dur * SR)
    t = tt(n)
    f = 320 * rng.uniform(0.92, 1.08) * np.exp(-t / 0.09) + 110
    src = saw(f, n) * 0.7 + sine(f * 2.01, n) * 0.2
    y = lowpass(src, 1500) * exp_env(n, 0.1, 0.004)
    y += 0.5 * bandpass(white(n, rng), 500, 1800) * exp_env(n, 0.025, 0.002)
    y = np.tanh(y * 1.3) / 1.3
    return finish_sfx(reverb_mono(y, 0.12, 0.2, 0.5, seed=150 + v), peak_db=-2.0)


def sfx_dodge(rng, v):
    dur = 0.2
    n = int(dur * SR)
    t = tt(n) / dur
    fc = 450 + 2300 * np.sin(np.pi * t) ** 1.2 * (1 + 0.08 * v)
    y = svf_bp(white(n, rng), fc, q=0.7) * (np.sin(np.pi * t) ** 1.5)
    y += 0.15 * svf_bp(white(n, rng), fc * 0.5, q=1.0) * (np.sin(np.pi * t) ** 2)
    return finish_sfx(y, peak_db=-3.0)


def sfx_swap(rng, v):
    dur = 0.3
    n = int(dur * SR)
    y = np.zeros(n)
    t = tt(int(0.09 * SR))
    f = 500 + 900 * (t / t[-1]) ** 1.5
    ch = sine(f, len(t)) * env_adsr(len(t), 0.004, 0.03, 0.5, 0.03)
    y[:len(ch)] += 0.35 * ch
    for i, pitch in enumerate([86, 93]):
        b = bell_tone(freq_of(pitch + v * 2), 0.22, decay=0.11, bright=1.2, rng=rng)
        st = int((0.05 + i * 0.055) * SR)
        y[st:st + len(b)] += 0.5 * b[: n - st]
    return finish_sfx(reverb_mono(y, 0.22, 0.28, 0.7, seed=160 + v), peak_db=-2.5)


def _crackle_noise(rng, n, density=0.6, f_lo=1800, f_hi=5200):
    out = np.zeros(n)
    count = int(n / SR * 60 * density)
    add_crackles(out, rng, count, f_lo, f_hi, dur_range=(0.002, 0.012), gain=0.6)
    return out


def sfx_fireCast(rng, v):
    dur = 0.34
    n = int(dur * SR)
    t = tt(n) / dur
    fc = 260 + 800 * np.sin(np.pi * t) ** 1.1 * (1 + 0.15 * v)
    y = svf_bp(white(n, rng), fc, q=0.6) * (np.sin(np.pi * t) ** 1.2) * 0.8
    y += 0.55 * sine(85 + 30 * np.exp(-t / 0.1), n) * np.sin(np.pi * t) ** 0.8 * 0.6
    y += _crackle_noise(rng, n, density=0.8) * 0.55
    y = np.tanh(y * 1.2) / 1.2
    return finish_sfx(reverb_mono(y, 0.12, 0.25, 0.6, seed=170 + v), peak_db=-2.5)


def sfx_fireBurst(rng, v):
    dur = 0.62
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # fwoomp
    f = 48 + 90 * np.exp(-t / 0.07)
    y += 1.0 * sine(f, n) * exp_env(n, 0.14, 0.004)
    # whoosh
    tt01 = t / dur
    fc = 220 + 1400 * np.sin(np.pi * tt01) ** 1.2 * (1 + 0.1 * v)
    y += 0.75 * svf_bp(white(n, rng), fc, q=0.55) * (np.sin(np.pi * tt01) ** 1.3)
    y += 0.35 * lowpass(white(n, rng), 900) * np.exp(-t / 0.2)
    y += _crackle_noise(rng, n, density=1.1) * np.exp(-t / 0.32) * 0.7
    y = np.tanh(y * 1.15) / 1.15
    return finish_sfx(reverb_mono(y, 0.17, 0.3, 0.8, seed=180 + v), peak_db=-2.0)


def _bubble(freq, dur, rng, rise=0.35):
    n = max(16, int(dur * SR))
    t = tt(n) / dur
    f = freq * (1 + rise * t ** 1.4)
    y = sine(f, n) * np.exp(-t * 4.5) * (1 - np.exp(-t * 80))
    return y


def sfx_waterCast(rng, v):
    dur = 0.32
    n = int(dur * SR)
    y = np.zeros(n)
    for i in range(5 + v):
        f = rng.uniform(420, 950) * (1 + 0.05 * i)
        b = _bubble(f, rng.uniform(0.045, 0.085), rng)
        st = int(rng.uniform(0.0, 0.14) * SR)
        if st + len(b) <= n:
            y[st:st + len(b)] += b * rng.uniform(0.4, 0.8)
    t = tt(n) / dur
    y += 0.35 * bandpass(white(n, rng), 500, 2200) * np.sin(np.pi * t) ** 1.3
    return finish_sfx(reverb_mono(y, 0.16, 0.24, 0.6, seed=190 + v), peak_db=-2.5)


def sfx_waterBurst(rng, v):
    dur = 0.58
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # splash
    y += 0.85 * bandpass(white(n, rng), 400, 4200) * exp_env(n, 0.11, 0.004)
    y += 0.5 * lowpass(white(n, rng), 700) * exp_env(n, 0.16, 0.003)
    y += 0.45 * sine(70 + 60 * np.exp(-t / 0.04), n) * exp_env(n, 0.1, 0.003)
    # bubbly resonances
    for i in range(11 + v * 2):
        f = rng.uniform(280, 1250)
        b = _bubble(f, rng.uniform(0.04, 0.1), rng, rise=rng.uniform(0.2, 0.5))
        st = int(rng.uniform(0.01, 0.36) * SR)
        if st + len(b) <= n:
            y[st:st + len(b)] += b * rng.uniform(0.3, 0.75)
    y = np.tanh(y * 1.1) / 1.1
    return finish_sfx(reverb_mono(y, 0.18, 0.28, 0.8, seed=200 + v), peak_db=-2.0)


def _light_shimmer(n, rng, gain=0.3, scale=None):
    scale = scale or [86, 88, 90, 93, 95, 98, 100]
    y = np.zeros(n)
    t = tt(n)
    for i in range(5):
        pitch = scale[int(rng.integers(0, len(scale)))]
        f = freq_of(pitch) * rng.uniform(0.998, 1.002)
        trem = 0.5 + 0.5 * np.sin(2 * np.pi * rng.uniform(5, 11) * t + rng.uniform(0, 6))
        y += gain * rng.uniform(0.25, 0.5) * np.sin(2 * np.pi * f * t) * trem * np.exp(-t / rng.uniform(0.12, 0.28))
    return y


def sfx_lightCast(rng, v):
    dur = 0.46
    n = int(dur * SR)
    y = np.zeros(n)
    notes = [86, 93, 95] if v == 0 else [88, 90, 95]
    for i, pitch in enumerate(notes):
        b = bell_tone(freq_of(pitch), 0.42, decay=0.16, bright=1.15, rng=rng)
        st = int(i * 0.025 * SR)
        y[st:st + len(b)] += b[: n - st] * (0.65 - i * 0.08)
    y += _light_shimmer(n, rng, 0.16)
    return finish_sfx(reverb_mono(y, 0.3, 0.38, 1.0, seed=210 + v), peak_db=-2.5)


def sfx_lightBurst(rng, v):
    dur = 0.72
    n = int(dur * SR)
    y = np.zeros(n)
    notes = [86, 93, 95, 100, 102] if v == 0 else [88, 90, 95, 98, 100]
    for i, pitch in enumerate(notes):
        b = bell_tone(freq_of(pitch), 0.6, decay=0.24, bright=1.25, rng=rng)
        st = int(i * 0.018 * SR)
        y[st:st + len(b)] += b[: n - st] * (0.62 - i * 0.06)
    y += _light_shimmer(n, rng, 0.25)
    y += 0.25 * highpass(white(n, rng), 5000) * exp_env(n, 0.15, 0.004)
    return finish_sfx(reverb_mono(y, 0.34, 0.45, 1.2, seed=220 + v), peak_db=-2.0)


def sfx_windCast(rng, v):
    dur = 0.34
    n = int(dur * SR)
    t = tt(n) / dur
    fc = 420 + 1500 * np.sin(np.pi * t) ** 1.2 * (1 + 0.12 * v)
    y = svf_bp(white(n, rng), fc, q=0.28) * (np.sin(np.pi * t) ** 1.3)
    y += 0.3 * svf_bp(white(n, rng), fc * 2.1, q=0.4) * (np.sin(np.pi * t) ** 1.5)
    return finish_sfx(reverb_mono(y, 0.12, 0.22, 0.5, seed=230 + v), peak_db=-3.0)


def sfx_earthSlam(rng, v):
    dur = 0.58
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    f = 36 + 60 * np.exp(-t / 0.06)
    y += 1.1 * sine(f, n) * exp_env(n, 0.16, 0.003)
    y += 0.7 * lowpass(white(n, rng), 550) * exp_env(n, 0.055, 0.002)
    y += 0.55 * bandpass(white(n, rng), 700, 2600) * exp_env(n, 0.03, 0.0015)
    add_crackles(y, rng, 14 + v * 3, 700, 2800, dur_range=(0.006, 0.025), gain=0.5, span=(0.05, 0.6))
    y = np.tanh(y * 1.25) / 1.25
    return finish_sfx(reverb_mono(y, 0.16, 0.28, 0.8, seed=240 + v), peak_db=-1.5)


def sfx_steam(rng, v):
    dur = 0.62
    n = int(dur * SR)
    t = tt(n)
    y = highpass(white(n, rng), 1600) * (1 - np.exp(-t / 0.015)) * np.exp(-t / 0.22)
    y += 0.5 * bandpass(white(n, rng), 2200, 6500) * (1 - np.exp(-t / 0.02)) * np.exp(-t / 0.15)
    # whistle
    f = 1900 * (1 + 0.15 * np.exp(-t / 0.2)) * (1 + 0.05 * v)
    y += 0.25 * sine(f, n) * exp_env(n, 0.16, 0.02)
    y += 0.2 * sine(f * 1.51, n) * exp_env(n, 0.1, 0.02)
    return finish_sfx(reverb_mono(y, 0.16, 0.26, 0.7, seed=250 + v), peak_db=-3.0)


def sfx_prism(rng, v):
    dur = 0.8
    n = int(dur * SR)
    y = np.zeros(n)
    notes = [86, 88, 90, 93, 95, 98] if v == 0 else [86, 90, 93, 95, 98, 100]
    for i, pitch in enumerate(notes):
        b = bell_tone(freq_of(pitch), 0.55, decay=0.2, bright=1.35, rng=rng)
        st = int(i * 0.052 * SR)
        y[st:st + len(b)] += b[: n - st] * (0.65 - i * 0.05)
    y += _light_shimmer(n, rng, 0.22, scale=[90, 93, 95, 98, 100, 102])
    return finish_sfx(reverb_mono(y, 0.36, 0.45, 1.2, seed=260 + v), peak_db=-2.0)


def sfx_solarFlare(rng, v):
    dur = 1.05
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # rising roar
    tt01 = np.minimum(t / 0.35, 1.0)
    fc = 180 + 2400 * tt01 ** 1.6
    rise_env = np.where(t < 0.35, (t / 0.35) ** 1.8, np.exp(-(t - 0.35) / 0.22))
    y += 0.8 * svf_bp(white(n, rng), fc, q=0.4) * rise_env
    # boom
    boom_t = np.maximum(t - 0.18, 0)
    boom = sine(34 + 75 * np.exp(-boom_t / 0.09), n) * np.exp(-boom_t / 0.22) * (t >= 0.18)
    y += 1.0 * boom
    # bright bell chord
    for i, pitch in enumerate([86, 90, 93, 98, 100]):
        b = bell_tone(freq_of(pitch), 0.8, decay=0.3, bright=1.3, rng=rng)
        st = int((0.18 + i * 0.015) * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * 0.42
    y += _light_shimmer(n, rng, 0.25, scale=[90, 93, 95, 98, 100, 102])
    y = np.tanh(y * 1.15) / 1.15
    return finish_sfx(reverb_mono(y, 0.28, 0.42, 1.3, seed=270), peak_db=-1.5)


def sfx_heal(rng, v):
    dur = 0.78
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # warm pad D major
    for i, pitch in enumerate([62, 66, 69, 74]):
        f = freq_of(pitch + v)
        vib = 1 + 0.004 * np.sin(2 * np.pi * (4.5 + i * 0.3) * t)
        pad = np.sin(2 * np.pi * f * t * vib) + 0.25 * np.sin(4 * np.pi * f * t * vib)
        y += pad * (1 - np.exp(-t / 0.12)) * np.exp(-t / 0.55) * 0.13
    # rising bells
    for i, pitch in enumerate([74, 78, 81, 86, 90]):
        b = bell_tone(freq_of(pitch + v), 0.55, decay=0.2, bright=1.05, rng=rng)
        st = int(i * 0.075 * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * (0.45 - i * 0.04)
    y += _light_shimmer(n, rng, 0.1, scale=[81, 86, 90, 93, 95])
    return finish_sfx(reverb_mono(y, 0.34, 0.42, 1.2, seed=280 + v), peak_db=-3.0)


def sfx_warn(rng, v):
    dur = 0.34
    n = int(dur * SR)
    y = np.zeros(n)
    for i, st_t in enumerate([0.0, 0.15]):
        ln = int(0.12 * SR)
        t = tt(ln)
        f = 880 * (1.0 if i == 0 else 0.92)
        beep = (sine(f, ln) + 0.3 * sine(f * 2, ln) + 0.12 * square(f, ln)) * env_adsr(ln, 0.006, 0.02, 0.75, 0.025)
        st = int(st_t * SR)
        y[st:st + ln] += beep * 0.7
    y = lowpass(y, 4200)
    return finish_sfx(reverb_mono(y, 0.12, 0.22, 0.5, seed=290), peak_db=-3.5)


def sfx_tameLoop(rng, v):
    # circular (seamless) 1.8 s rising purr with D pentatonic bells
    dur = 1.8
    n = int(dur * SR)
    t = tt(n)
    # rising purr 60 -> 80 Hz over the loop (126 cycles total, phase-continuous)
    f = 60.0 + (20.0 / dur) * t
    ph = 2 * np.pi * (60.0 * t + 0.5 * (20.0 / dur) * t * t)
    purr = np.sin(ph) + 0.45 * np.sin(2 * ph) + 0.22 * np.sin(3 * ph) + 0.1 * np.sin(4 * ph)
    # tremolo purr amplitude at 27.777 Hz (50 cycles / loop)
    trem = 0.55 + 0.45 * np.sin(2 * np.pi * 50.0 * t / dur)
    env = np.sin(np.pi * t / dur) ** 1.3
    purr = purr * trem * env * 0.55
    purr = lowpass(purr, 700)
    # low breath noise circular
    nz = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) *
                      (1.0 / np.sqrt(1.0 + (np.fft.rfftfreq(n, 1.0 / SR) / 650.0) ** 2)) /
                      np.sqrt(1.0 + (np.fft.rfftfreq(n, 1.0 / SR) / 1400.0) ** 2), n)
    nz /= np.std(nz) + 1e-9
    y = purr + 0.045 * nz * env
    # bells (quantized to integer cycles per loop, wrapped circularly)
    bells = [86, 90, 93, 95, 98, 100]
    for i in range(6):
        pitch = bells[i % len(bells)]
        f_b = round(freq_of(pitch) * dur) / dur
        st = int([0.12, 0.42, 0.72, 1.02, 1.28, 1.5][i] * SR)
        ln = int(0.75 * SR)
        tb = tt(ln)
        b = np.sin(2 * np.pi * f_b * tb) * np.exp(-tb / 0.16)
        b += 0.3 * np.sin(2 * np.pi * f_b * 2.0 * tb) * np.exp(-tb / 0.09)
        b[:int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))
        idx = (st + np.arange(ln)) % n
        np.add.at(y, idx, 0.28 * b * (0.8 + 0.2 * (i % 2)))
    # circular reverb
    n_ir = int(0.8 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.25)
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 2800.0) ** 2)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    # wrap IR to loop length
    ir_wrap = np.zeros(n)
    for k in range(0, n_ir, n):
        seg = ir[k:k + n]
        ir_wrap[:len(seg)] += seg
    wet = np.fft.irfft(np.fft.rfft(y, n) * np.fft.rfft(ir_wrap, n), n)
    y = y + 0.12 * wet
    # keep loop edges continuous: envelope is zero at seam; no global fades needed
    y = y - np.mean(y)
    peak = np.max(np.abs(y)) + 1e-9
    y *= 10 ** (-3.0 / 20.0) / peak
    return y


def sfx_tameSuccess(rng, v):
    dur = 0.9
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # warm D major swell
    for i, pitch in enumerate([62, 66, 69, 74]):
        f = freq_of(pitch)
        y += 0.14 * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * \
             (1 - np.exp(-t / 0.08)) * np.exp(-t / 0.5)
    for i, pitch in enumerate([74, 78, 81, 83, 86, 90]):
        b = bell_tone(freq_of(pitch), 0.65, decay=0.22, bright=1.15, rng=rng)
        st = int(i * 0.06 * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * (0.52 - i * 0.04)
    y += _light_shimmer(n, rng, 0.14, scale=[86, 88, 90, 93, 95, 98])
    return finish_sfx(reverb_mono(y, 0.34, 0.42, 1.2, seed=300), peak_db=-2.5)


def sfx_enemyFaint(rng, v):
    dur = 0.46
    n = int(dur * SR)
    t = tt(n)
    f = (520 - 60 * v) * np.exp(-t / 0.18) + 130
    y = sine(f, n) * exp_env(n, 0.13, 0.01) * 0.7
    y += 0.2 * sine(f * 2.01, n) * exp_env(n, 0.07, 0.01)
    y += 0.5 * lowpass(white(n, rng), 900) * exp_env(n, 0.06, 0.006)
    y += 0.45 * sine(65 + 30 * np.exp(-t / 0.04), n) * exp_env(n, 0.08, 0.004)
    return finish_sfx(reverb_mono(y, 0.14, 0.24, 0.6, seed=310 + v), peak_db=-2.5)


def sfx_heroFaint(rng, v):
    dur = 0.8
    n = int(dur * SR)
    y = np.zeros(n)
    for i, pitch in enumerate([71, 66, 62, 59]):
        b = bell_tone(freq_of(pitch), 0.5, decay=0.2, bright=0.9, rng=rng)
        st = int(i * 0.11 * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * (0.6 - i * 0.07)
    t = tt(n)
    y += 0.5 * sine(42 + 40 * np.exp(-t / 0.08), n) * exp_env(n, 0.14, 0.004)
    return finish_sfx(reverb_mono(y, 0.26, 0.36, 1.0, seed=320), peak_db=-2.5)


def sfx_bridge(rng, v):
    dur = 1.35
    n = int(dur * SR)
    y = np.zeros(n)
    t = tt(n)
    # rising airy shimmer
    tt01 = t / dur
    y += 0.35 * svf_bp(white(n, rng), 500 + 2800 * tt01 ** 1.4, q=0.5) * (np.sin(np.pi * tt01) ** 1.2)
    # warm pad D major swell
    for i, pitch in enumerate([62, 69, 74]):
        f = freq_of(pitch)
        y += 0.12 * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * \
             np.sin(np.pi * tt01) ** 1.1
    # rising pentatonic bell run
    for i, pitch in enumerate([74, 76, 78, 81, 83, 86, 88, 90, 93, 95]):
        b = bell_tone(freq_of(pitch), 0.55, decay=0.18, bright=1.2, rng=rng)
        st = int((0.04 + i * 0.075) * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * (0.36 + i * 0.02)
    y += _light_shimmer(n, rng, 0.16, scale=[86, 90, 93, 95, 98])
    return finish_sfx(reverb_mono(y, 0.34, 0.42, 1.2, seed=330), peak_db=-2.5)


def sfx_barrier(rng, v):
    dur = 0.95
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # resonant hum
    for i, (f, amp) in enumerate([(147, 0.35), (220, 0.28), (294, 0.2), (440, 0.12)]):
        y += amp * np.sin(2 * np.pi * f * t + i * 0.5) * (1 - np.exp(-t / 0.04)) * np.exp(-t / 0.45)
        y += amp * 0.4 * np.sin(2 * np.pi * f * 1.005 * t) * (1 - np.exp(-t / 0.04)) * np.exp(-t / 0.45)
    # glassy ping
    for pitch in [86, 93, 95]:
        b = bell_tone(freq_of(pitch), 0.65, decay=0.22, bright=1.3, rng=rng)
        y[:len(b)] += 0.4 * b[:len(y)]
    tt01 = t / dur
    y += 0.25 * svf_bp(white(n, rng), 700 + 1800 * np.sin(np.pi * tt01), q=0.4) * np.sin(np.pi * tt01) ** 1.5
    return finish_sfx(reverb_mono(y, 0.3, 0.4, 1.1, seed=340), peak_db=-2.5)


def sfx_arenaClear(rng, v):
    dur = 1.45
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # bright chime fanfare D major
    for i, pitch in enumerate([74, 81, 86, 90, 93, 98]):
        b = bell_tone(freq_of(pitch), 0.95, decay=0.32, bright=1.25, rng=rng)
        st = int((0.02 + i * 0.09) * SR)
        if st < n:
            y[st:st + len(b)] += b[: n - st] * (0.55 - i * 0.04)
    # warm chord swell
    for i, pitch in enumerate([62, 66, 69, 74]):
        f = freq_of(pitch)
        y += 0.11 * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * \
             (1 - np.exp(-t / 0.1)) * np.exp(-t / 0.6)
    # soft timpani D
    y += 0.45 * sine(44 + 50 * np.exp(-t / 0.08), n) * exp_env(n, 0.22, 0.004)
    y += _light_shimmer(n, rng, 0.15, scale=[86, 90, 93, 95, 98, 102])
    return finish_sfx(reverb_mono(y, 0.34, 0.45, 1.3, seed=350), peak_db=-2.0)


def sfx_bossRoar(rng, v):
    dur = 1.5
    n = int(dur * SR)
    t = tt(n)
    tt01 = t / dur
    # growl source: low saw with pitch envelope and roughness
    f0 = 92 - 38 * tt01 + 8 * np.sin(2 * np.pi * 5.5 * t) * np.exp(-t / 0.6)
    src = saw(f0, n) * 0.6 + saw(f0 * 1.007, n) * 0.3 + 0.35 * white(n, rng)
    # growl AM
    am = 0.6 + 0.4 * np.sin(2 * np.pi * (28 + 8 * np.exp(-t / 0.4)) * t)
    src *= am
    # three formants with sweeps
    f1 = 420 + 240 * np.sin(np.pi * tt01) ** 1.2
    f2 = 1150 - 280 * tt01
    f3 = 2550 - 500 * tt01
    y = 1.0 * svf_bp(src, f1, q=0.25)
    y += 0.65 * svf_bp(src, f2, q=0.22)
    y += 0.35 * svf_bp(src, f3, q=0.2)
    # breath layer
    y += 0.35 * bandpass(white(n, rng), 250, 3200) * am
    # sub
    y += 0.85 * sine(38 + 24 * np.exp(-t / 0.25), n) * np.exp(-t / 0.5)
    env = (1 - np.exp(-t / 0.025)) * np.exp(-t / 0.85) * np.clip((dur - t) / 0.38, 0, 1) ** 1.4
    y *= env
    y = np.tanh(y * 2.4) / 2.4
    return finish_sfx(reverb_mono(y, 0.22, 0.34, 1.0, seed=360), peak_db=-1.5)


def sfx_bossCharge(rng, v):
    dur = 0.85
    n = int(dur * SR)
    t = tt(n)
    tt01 = t / dur
    y = np.zeros(n)
    fc = 130 + 650 * tt01 ** 1.5
    y += 0.9 * svf_bp(white(n, rng), fc, q=0.45) * (np.sin(np.pi * tt01) ** 1.2)
    y += 0.5 * sine(48 + 40 * np.exp(-t / 0.1), n) * np.exp(-t / 0.35)
    # gallop thumps
    for i, st_t in enumerate([0.08, 0.28, 0.48, 0.68]):
        ln = int(0.12 * SR)
        tt_ = tt(ln)
        th = sine(62 + 40 * np.exp(-tt_ / 0.025), ln) * exp_env(ln, 0.05, 0.002)
        st = int(st_t * SR)
        if st + ln <= n:
            y[st:st + ln] += 0.8 * th * (0.8 + 0.1 * i)
    y = np.tanh(y * 1.2) / 1.2
    return finish_sfx(reverb_mono(y, 0.16, 0.28, 0.8, seed=370), peak_db=-2.0)


def sfx_bossPhase(rng, v):
    dur = 1.75
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # big boom
    y += 1.1 * sine(30 + 55 * np.exp(-t / 0.12), n) * exp_env(n, 0.32, 0.004)
    y += 0.6 * lowpass(white(n, rng), 500) * exp_env(n, 0.18, 0.004)
    # crash
    y += 0.45 * highpass(white(n, rng), 1800) * exp_env(n, 0.35, 0.01)
    # dark choir cluster (B minor)
    for i, pitch in enumerate([47, 54, 59, 62, 66]):
        f = freq_of(pitch)
        vib = 1 + 0.006 * np.sin(2 * np.pi * (4.2 + i * 0.2) * t)
        src = np.sin(2 * np.pi * f * t * vib) + 0.5 * saw(f * vib, n)
        src = lowpass(src, 900 + i * 120)
        y += 0.16 * src * (1 - np.exp(-t / 0.12)) * np.exp(-t / 0.9)
    # bells
    for i, pitch in enumerate([74, 78, 81, 86]):
        b = bell_tone(freq_of(pitch), 1.1, decay=0.4, bright=1.15, rng=rng)
        st = int(i * 0.04 * SR)
        y[st:st + len(b)] += 0.3 * b[: n - st]
    y = np.tanh(y * 1.15) / 1.15
    return finish_sfx(reverb_mono(y, 0.3, 0.45, 1.3, seed=380), peak_db=-1.5)


def _synth_brass(freq, dur, rng, attack=0.03, release=0.12, bright=1.0):
    n = int(dur * SR)
    t = tt(n)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(t / 0.2, 1.0)
    src = saw(freq * vib, n) + 0.5 * saw(freq * 2.001 * vib, n) + 0.25 * square(freq * vib, n, 0.4)
    y = lowpass(src, 1400 * bright)
    env = env_adsr(n, attack, 0.08, 0.78, release)
    return y * env


def sfx_victory(rng, v):
    dur = 1.9
    n = int(dur * SR)
    y = np.zeros(n)
    # D major fanfare: D4 A4 D5 F#5, then A5 D6
    seq = [(0.0, 0.13, 62), (0.14, 0.13, 69), (0.28, 0.13, 74), (0.42, 0.22, 78),
           (0.66, 0.3, 81), (0.98, 0.7, 86)]
    for st_t, d, pitch in seq:
        for octv, g in ((0, 0.5), (-12, 0.35)):
            br = _synth_brass(freq_of(pitch + octv), d + 0.15, rng, attack=0.015, release=0.09, bright=1.2)
            st = int(st_t * SR)
            if st < n:
                y[st:st + len(br)] += g * br[: n - st]
    # chime sparkle
    for i, pitch in enumerate([86, 90, 93, 98]):
        b = bell_tone(freq_of(pitch), 0.6, decay=0.22, bright=1.2, rng=rng)
        st = int((0.85 + i * 0.07) * SR)
        if st < n:
            y[st:st + len(b)] += 0.28 * b[: n - st]
    y = np.tanh(y * 1.1) / 1.1
    return finish_sfx(reverb_mono(y, 0.26, 0.38, 1.1, seed=390), peak_db=-2.0)


def sfx_defeat(rng, v):
    dur = 2.05
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # descending oboe/cello-like phrase in B minor: F#4 E4 D4 B3
    seq = [(0.0, 0.45, 66), (0.45, 0.45, 64), (0.9, 0.5, 62), (1.4, 0.65, 59)]
    for st_t, d, pitch in seq:
        ln = int((d + 0.1) * SR)
        tt_ = tt(ln)
        f = freq_of(pitch) * (1 + 0.005 * np.sin(2 * np.pi * 5.0 * tt_) * np.minimum(tt_ / 0.15, 1))
        src = saw(f, ln) * 0.4 + np.sin(2 * np.pi * f * tt_) * 0.6 + 0.2 * square(f, ln, 0.35)
        src = lowpass(src, 1100)
        env = env_adsr(ln, 0.05, 0.1, 0.75, 0.14)
        st = int(st_t * SR)
        if st < n:
            y[st:st + ln] += 0.55 * src[: n - st] * env[: n - st]
    return finish_sfx(reverb_mono(y, 0.3, 0.42, 1.2, seed=400), peak_db=-3.0)


def sfx_footstep(rng, v):
    dur = 0.115
    n = int(dur * SR)
    t = tt(n)
    f = [120, 105, 95][v % 3] * rng.uniform(0.94, 1.06)
    y = sine(f * (0.55 + 0.45 * np.exp(-t / 0.018)), n) * exp_env(n, 0.03, 0.002)
    y += 0.7 * lowpass(white(n, rng), 550) * exp_env(n, 0.018, 0.0015)
    y += 0.25 * bandpass(white(n, rng), 900, 2600) * exp_env(n, 0.008, 0.001)
    return finish_sfx(y, peak_db=-4.0, fade_out=0.008)


def sfx_gale(rng, v):
    total = 1.05 + 0.08 * v
    n = int(total * SR)
    y = np.zeros(n)
    # inward airy suction: rising bandpass noise that swells toward the burst
    sn = int((0.48 + 0.04 * v) * SR)
    ts = tt(sn)
    u = ts / (sn / SR)
    fc = (250 + 1650 * u ** 1.75) * (1 + 0.07 * v)
    suction = svf_bp(white(sn, rng), fc, q=0.42) * (u ** 1.7)
    air = svf_bp(white(sn, rng), fc * 1.75, q=0.5) * (u ** 2.1)
    hum = sine(90 + 75 * u, sn) * (u ** 1.45)
    y[:sn] += suction * 0.95 + air * 0.42 + hum * 0.32
    # soft burst
    bst = int(0.44 * SR)
    bn = min(n - bst, int(0.62 * SR))
    tb = tt(bn)
    burst_noise = bandpass(white(bn, rng), 420, 3200) * exp_env(bn, 0.12, 0.005)
    burst_body = bandpass(white(bn, rng), 160, 700) * exp_env(bn, 0.16, 0.008)
    burst_thump = sine(62 + 38 * np.exp(-tb / 0.06), bn) * exp_env(bn, 0.11, 0.004)
    shimmer = np.zeros(bn)
    for i, pitch in enumerate([86, 88, 90] if v == 0 else [88, 90, 93]):
        f = freq_of(pitch) * rng.uniform(0.995, 1.005)
        shimmer += (0.08 - i * 0.015) * np.sin(2 * np.pi * f * tb + i) * np.exp(-tb / (0.14 + i * 0.03))
    y[bst:bst + bn] += burst_noise * 0.85 + burst_body * 0.6 + burst_thump * 0.55 + shimmer
    # airy tail
    y += bandpass(white(n, rng), 380, 2200) * exp_env(n, 0.3, 0.04) * 0.16
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.1) / 1.1
    return finish_sfx(reverb_mono(y, 0.24, 0.32, 0.8, seed=410 + v), peak_db=-3.0, fade_in=0.004, fade_out=0.03)


def sfx_bloom(rng, v):
    dur = 1.0 + 0.05 * v
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # warm low note (D2/A2/D3 or D2/G2/D3)
    notes = [(38, 0.42), (45, 0.24), (50, 0.16)] if v == 0 else [(38, 0.4), (43, 0.2), (50, 0.18)]
    for pitch, amp in notes:
        f = freq_of(pitch)
        env = (1 - np.exp(-t / 0.055)) * np.exp(-t / 0.48)
        tone = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
        y += amp * lowpass(tone, 620) * env
    # woody stick-slip creak
    cn = int(0.36 * SR)
    tc = tt(cn)
    uc = tc / 0.36
    rate = (27 + 5 * v) * (1 + 0.04 * np.sin(2 * np.pi * 6 * tc))
    f_creak = (145 + 120 * uc ** 1.4) * (1 + 0.05 * v)
    slip = 0.3 + 0.7 * (0.5 + 0.5 * np.sin(2 * np.pi * rate * tc)) ** 2.2
    creak = bandpass(saw(f_creak, cn) * slip, 240, 1300)
    creak += 0.35 * bandpass(white(cn, rng), 320, 1400) * (0.4 + 0.6 * np.sin(2 * np.pi * rate * tc) ** 2)
    creak *= np.sin(np.pi * uc) ** 1.25
    y[:cn] += creak * 0.72
    # leafy pop + rustle
    pst = int((0.31 + 0.03 * v) * SR)
    pn = min(n - pst, int(0.5 * SR))
    tp = tt(pn)
    pop = bandpass(white(pn, rng), 700, 4200) * exp_env(pn, 0.05, 0.002)
    pop += 0.45 * bandpass(white(pn, rng), 1500, 5000) * exp_env(pn, 0.022, 0.001)
    pop += 0.45 * sine(115 + 65 * np.exp(-tp / 0.045), pn) * exp_env(pn, 0.07, 0.002)
    rustle = np.zeros(pn)
    add_crackles(rustle, rng, 10 + 3 * v, 1700, 4800, dur_range=(0.008, 0.03), gain=0.35, span=(0.04, 0.8))
    pop += rustle * 0.65
    y[pst:pst + pn] += pop * 0.95
    y = lowpass(y, 5000)
    y = np.tanh(y * 1.12) / 1.12
    return finish_sfx(reverb_mono(y, 0.22, 0.3, 0.8, seed=420 + v), peak_db=-2.2, fade_in=0.002, fade_out=0.03)


def sfx_firestorm(rng, v):
    """A roar that climbs and turns: fire caught in a whirlwind."""
    dur = 1.0
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    turn = 0.62 + 0.38 * np.sin(2 * np.pi * (5.5 + 5 * u) * t + v)
    fc = 260 + 1500 * u ** 0.7
    y = 0.9 * svf_bp(white(n, rng), fc, q=0.5) * turn * np.sin(np.pi * np.minimum(1, u * 1.05)) ** 0.8
    y += 0.8 * lowpass(white(n, rng), 420) * turn * np.exp(-t / 0.4)
    y += 0.95 * sine(52 + 95 * np.exp(-t / 0.08), n) * exp_env(n, 0.17, 0.004)
    y += _crackle_noise(rng, n, density=1.2) * np.exp(-t / 0.5) * 0.7
    y = np.tanh(y * 1.2) / 1.2
    return finish_sfx(reverb_mono(y, 0.18, 0.3, 0.8, seed=880 + v), peak_db=-2.4, fade_out=0.06)


def sfx_maelstrom(rng, v):
    """Water pulled round and down: the pitch sinks while the bubbles hurry."""
    dur = 1.1
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    turn = 0.55 + 0.45 * np.sin(2 * np.pi * (4 + 6 * u) * t + v)
    fc = 1500 - 1150 * u ** 0.8
    y = 0.85 * svf_bp(white(n, rng), fc, q=0.4) * turn * np.sin(np.pi * np.minimum(1, u + 0.12)) ** 0.9
    y += 0.6 * bandpass(white(n, rng), 380, 3400) * exp_env(n, 0.1, 0.004)
    y += 0.55 * sine(150 - 95 * u, n) * np.exp(-t / 0.5) * (0.6 + 0.4 * turn)
    for i in range(20):
        w = (i + rng.uniform(0, 0.8)) / 20
        b = _bubble(rng.uniform(620, 1000) * (1 - 0.6 * w), rng.uniform(0.05, 0.1), rng, rise=0.3)
        st = int((0.08 + 0.85 * w ** 0.8) * (n - len(b)))
        y[st:st + len(b)] += b * rng.uniform(0.35, 0.65)
    y = np.tanh(y * 1.1) / 1.1
    return finish_sfx(reverb_mono(y, 0.2, 0.32, 0.8, seed=890 + v), peak_db=-2.6, fade_out=0.06)


def sfx_aurora(rng, v):
    """Glassy voices that open into a wide chord over a breath of wind."""
    dur = 1.3
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    y = 0.3 * svf_bp(white(n, rng), 900 + 1500 * np.sin(np.pi * u), q=0.35) * np.sin(np.pi * u) ** 1.4
    notes = [62, 69, 74, 78, 81] if v == 0 else [62, 67, 74, 79, 83]
    for i, pitch in enumerate(notes):
        f = freq_of(pitch)
        late = np.maximum(0, t - i * 0.05)
        env = (1 - np.exp(-late / 0.09)) * np.exp(-late / 0.55)
        for cents in (-5, 6):
            g = f * 2 ** (cents / 1200)
            y += 0.15 * np.sin(2 * np.pi * g * t + i) * env
        y += 0.05 * np.sin(4 * np.pi * f * t) * env * (0.5 + 0.5 * np.sin(2 * np.pi * 6 * t + i))
    y += _light_shimmer(n, rng, 0.14)
    return finish_sfx(reverb_mono(y, 0.36, 0.45, 1.2, seed=900 + v), peak_db=-3.2, fade_in=0.004, fade_out=0.09)


def sfx_magmaBurst(rng, v):
    """The ground cracks, then throws up something thick and hot."""
    dur = 0.95
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    y += 0.8 * bandpass(white(n, rng), 600, 2400) * exp_env(n, 0.02, 0.001)
    y += 1.1 * sine(34 + 62 * np.exp(-t / 0.07), n) * exp_env(n, 0.24, 0.003)
    rn = n - int(0.09 * SR)
    ur = tt(rn) / (rn / SR)
    y[-rn:] += 0.8 * svf_bp(white(rn, rng), 190 + 520 * np.exp(-ur * 3), q=0.5) * np.exp(-ur * 3.2)
    for i in range(9):
        b = _bubble(rng.uniform(95, 210), rng.uniform(0.07, 0.13), rng, rise=0.9)
        st = int(rng.uniform(0.12, 0.72) * (n - len(b)))
        y[st:st + len(b)] += b * rng.uniform(0.4, 0.8)
    add_crackles(y, rng, 16 + 3 * v, 600, 2600, dur_range=(0.006, 0.03), gain=0.5, span=(0.03, 0.7))
    y = np.tanh(y * 1.25) / 1.25
    return finish_sfx(reverb_mono(y, 0.16, 0.3, 0.7, seed=910 + v), peak_db=-2.0, fade_out=0.05)


def sfx_crystalBloom(rng, v):
    """Five crystals snap open one after another, on a warm low note."""
    dur = 1.05
    n = int(dur * SR)
    t = tt(n)
    f0 = freq_of(50)
    y = 0.34 * lowpass(np.sin(2 * np.pi * f0 * t) + 0.3 * np.sin(4 * np.pi * f0 * t), 700)
    y *= (1 - np.exp(-t / 0.03)) * np.exp(-t / 0.4)
    notes = [74, 78, 81, 86, 90] if v == 0 else [74, 79, 83, 86, 91]
    for i, pitch in enumerate(notes):
        st = int((0.02 + i * 0.055) * SR)
        cn = int(0.03 * SR)
        y[st:st + cn] += 0.4 * bandpass(white(cn, rng), 2200, 6000) * exp_env(cn, 0.007, 0.0006)
        b = bell_tone(freq_of(pitch), 0.6, decay=0.24, bright=1.1, rng=rng)[: n - st]
        y[st:st + len(b)] += b * 0.42
    return finish_sfx(reverb_mono(y, 0.3, 0.4, 1.0, seed=920 + v), peak_db=-2.6, fade_out=0.07)


def sfx_blightBurn(rng, v):
    """Dry, dark leaves catch, and a clean breath follows."""
    dur = 0.75
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    y = 0.7 * svf_bp(white(n, rng), 500 + 2600 * u, q=0.45) * np.sin(np.pi * u) ** 1.1
    y += _crackle_noise(rng, n, density=1.5) * np.exp(-t / 0.22) * 0.65
    for i, pitch in enumerate([81, 86] if v == 0 else [83, 86]):
        b = bell_tone(freq_of(pitch), 0.45, decay=0.18, bright=0.8, rng=rng)
        st = int((0.16 + i * 0.07) * SR)
        b = b[: n - st]
        y[st:st + len(b)] += b * 0.3
    return finish_sfx(reverb_mono(y, 0.24, 0.32, 0.8, seed=930 + v), peak_db=-3.2, fade_out=0.05)


def sfx_lightsOut(rng, v):
    """Glass notes fall and choke, and the room breathes in."""
    dur = 1.3
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    y = 0.4 * svf_bp(white(n, rng), 1500 - 1250 * u, q=0.6) * np.sin(np.pi * u) ** 1.4
    y += 0.35 * np.sin(2 * np.pi * (95 * t - 22 * t * t)) * np.sin(np.pi * u) ** 1.2
    for i, pitch in enumerate([83, 78, 74, 66]):
        b = bell_tone(freq_of(pitch), 0.5, decay=0.15, bright=0.6, rng=rng)
        st = int((0.04 + i * 0.13) * SR)
        b = b[: n - st]
        y[st:st + len(b)] += b * (0.4 - i * 0.05)
    return finish_sfx(reverb_mono(y, 0.3, 0.45, 0.6, seed=940 + v), peak_db=-3.2, fade_out=0.08)


def sfx_lavaTide(rng, v):
    """Two slow horn calls out of the ground over a rumble that comes closer."""
    dur = 2.2
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    y = 0.5 * lowpass(white(n, rng), 210) * u ** 1.3 * (1 - u ** 10)
    y += 0.22 * np.sin(2 * np.pi * (38 * t + 5 * t * t)) * np.sin(np.pi * u) ** 0.8
    for i, (start, pitch) in enumerate([(0.0, 38), (0.85, 41)]):
        st = int(start * SR)
        m = n - st
        k = tt(m) / 1.15
        env = np.where(k < 1, np.sin(np.pi * np.clip(k, 0, 1)) ** 0.7, 0)
        f = freq_of(pitch)
        ph = 2 * np.pi * f * tt(m) + 0.05 * np.sin(2 * np.pi * 4.6 * tt(m))
        horn = sum(np.sin(h * ph) / h ** 1.25 for h in range(1, 7))
        y[st:] += 0.34 * lowpass(horn, 700 + 220 * i) * env
    add_crackles(y, rng, 20, 450, 1900, dur_range=(0.003, 0.01), gain=0.16, span=(0.35, 0.95))
    return finish_sfx(reverb_mono(np.tanh(y * 1.1), 0.24, 0.4, 0.7, seed=950 + v), peak_db=-2.6, fade_out=0.08)


def sfx_whiteout(rng, v):
    """Wind that climbs from a moan to a howl, with ice ticking in it."""
    dur = 2.3
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    air = white(n, rng)
    swell = u ** 1.4 * (1 - u ** 12)
    y = 0.55 * lowpass(air, 520) * swell + 0.2 * highpass(lowpass(air, 5200), 1900) * swell ** 2
    for base, gain, wob in [(311, 0.2, 1.9), (466, 0.13, 2.7), (698, 0.07, 3.3)]:
        f = base * (0.72 + 0.5 * u ** 1.5) * (1 + 0.035 * np.sin(2 * np.pi * wob * t + base))
        ph = 2 * np.pi * np.cumsum(f) / SR
        y += gain * np.sin(ph) * swell * (0.65 + 0.35 * np.sin(2 * np.pi * wob * 0.8 * t))
    add_crackles(y, rng, 22, 2600, 6800, dur_range=(0.002, 0.007), gain=0.12, span=(0.3, 0.95))
    return finish_sfx(reverb_mono(np.tanh(y * 1.1), 0.26, 0.45, 0.6, seed=960 + v), peak_db=-3.0, fade_out=0.1)


def sfx_shadowHunt(rng, v):
    """A breath drawn in the dark that turns into a low growl, with two dull steps."""
    dur = 1.25
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    air = white(n, rng)
    draw = np.clip(u / 0.42, 0, 1) ** 2.2 * np.clip((0.5 - u) / 0.08, 0, 1)
    y = 0.42 * highpass(lowpass(air, 2600), 500) * draw
    f = (74 - 6 * v) * (1.12 - 0.24 * u)
    ph = 2 * np.pi * np.cumsum(f) / SR
    growl = np.clip((u - 0.36) / 0.12, 0, 1) * np.clip((1 - u) / 0.4, 0, 1)
    rasp = 0.55 + 0.45 * np.sin(2 * np.pi * (23 + 3 * v) * t)
    y += 0.5 * np.tanh(2.2 * (np.sin(ph) + 0.5 * np.sin(2 * ph + 0.4) + 0.3 * np.sin(3 * ph))) * growl * rasp
    y += 0.14 * highpass(lowpass(air, 900), 160) * growl
    for at in (0.52, 0.8):
        w = np.clip(t - at, 0, None)
        y += 0.5 * np.sin(2 * np.pi * (88 * w - 40 * w ** 2)) * np.exp(-w * 26) * (t >= at)
    return finish_sfx(reverb_mono(np.tanh(y), 0.24, 0.35, 0.5, seed=970 + v), peak_db=-3.0, fade_out=0.1)


def sfx_redPen(rng, v):
    """A nib that tears a long wet line across paper, and the flick at its end."""
    dur = 0.85
    n = int(dur * SR)
    t = tt(n)
    air = white(n, rng)
    run = np.clip(t / 0.03, 0, 1) * np.clip((0.34 - t) / 0.05, 0, 1)
    grain = 0.55 + 0.45 * np.sin(2 * np.pi * (58 + 9 * v) * t + 2.2 * np.sin(2 * np.pi * 13 * t))
    scratch = highpass(lowpass(air, 5200 - 500 * v), 1300) * run * grain
    f = 300 + 520 * np.clip(t / 0.34, 0, 1)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = 0.75 * scratch + 0.16 * np.sin(ph) * run
    w = np.clip(t - 0.33, 0, None)
    y += 0.7 * np.sin(2 * np.pi * (120 * w - 70 * w ** 2)) * np.exp(-w * 17) * (t >= 0.33)
    y += 0.4 * highpass(lowpass(air, 3200), 600) * np.exp(-w * 26) * (t >= 0.33)
    for k in range(4):
        d = 0.42 + 0.07 * k + 0.02 * v
        s = np.clip(t - d, 0, None)
        y += 0.09 * np.sin(2 * np.pi * (620 + 130 * k) * s * (1 + 1.4 * s)) * np.exp(-s * 48) * (t >= d)
    return finish_sfx(reverb_mono(np.tanh(y * 1.1), 0.2, 0.3, 0.45, seed=980 + v), peak_db=-3.0, fade_out=0.08)


def sfx_crystalChime(rng, v):
    dur = 0.62
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    seq = [([71, 78, 83], [0.0, 0.035, 0.075]), ([74, 81, 86], [0.0, 0.035, 0.075])][v % 2]
    pitches, starts = seq
    for i, (pitch, st_t) in enumerate(zip(pitches, starts)):
        f = freq_of(pitch) * rng.uniform(0.999, 1.001)
        ln = min(n - int(st_t * SR), int(0.55 * SR))
        tl = tt(ln)
        b = bell_tone(f, 0.55, decay=0.24, bright=0.95, rng=rng)[:ln]
        warm = (np.sin(2 * np.pi * f * tl) + 0.22 * np.sin(4 * np.pi * f * tl)) * \
            (1 - np.exp(-tl / 0.007)) * np.exp(-tl / 0.27)
        st = int(st_t * SR)
        gain = [0.58, 0.34, 0.26][i]
        bl = len(b)
        y[st:st + bl] += gain * (0.7 * b + 0.5 * warm[:bl])
    # subtle glass sparkle on the octave
    for i, pitch in enumerate(pitches[-1:]):
        f = freq_of(pitch + 12)
        y += 0.06 * np.sin(2 * np.pi * f * t + 0.3) * np.exp(-t / 0.16) * (1 - np.exp(-t / 0.015))
    y = lowpass(y, 4200)
    z = reverb_mono(y, 0.3, 0.3, 0.55, seed=430 + v)[:int(0.78 * SR)]
    return finish_sfx(z, peak_db=-2.5, fade_in=0.003, fade_out=0.06)


def sfx_resonance(rng, v):
    dur = 1.4
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # deep body: B minor root and fifth with a soft sub thump
    for pitch, amp, tau in [(35, 0.46, 0.42), (47, 0.24, 0.36), (50, 0.15, 0.3), (54, 0.11, 0.26)]:
        f = freq_of(pitch)
        tone = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
        y += amp * tone * (1 - np.exp(-t / 0.012)) * np.exp(-t / tau)
    y += 0.3 * sine(58 + 26 * np.exp(-t / 0.07), n) * exp_env(n, 0.26, 0.004)
    # four crystals answer in a B minor 7 chord, then octave shimmer
    answers = [71, 74, 78, 81]
    for i, pitch in enumerate(answers):
        st = int(i * 0.085 * SR)
        ln = min(n - st, int(1.15 * SR))
        b = bell_tone(freq_of(pitch), 1.15, decay=0.34, bright=1.12, rng=rng)[:ln]
        y[st:st + ln] += 0.42 * b
        hi = bell_tone(freq_of(pitch + 12), 0.95, decay=0.42, bright=1.28, rng=rng)
        hl = min(len(hi), n - st)
        y[st:st + hl] += 0.16 * hi[:hl]
    # chord swell and shimmer
    for i, pitch in enumerate([59, 62, 66, 69]):
        f = freq_of(pitch)
        vib = 1 + 0.004 * np.sin(2 * np.pi * (4.2 + i * 0.3) * t)
        pad = np.sin(2 * np.pi * f * t * vib) + 0.25 * np.sin(4 * np.pi * f * t * vib)
        y += 0.11 * pad * (1 - np.exp(-t / 0.16)) * np.exp(-t / 0.55)
    y += _light_shimmer(n, rng, 0.15, scale=[83, 86, 88, 90, 93, 95])
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.12) / 1.12
    z = reverb_mono(y, 0.34, 0.45, 0.9, seed=440 + v)[:int(1.42 * SR)]
    return finish_sfx(z, peak_db=-1.8, fade_in=0.002, fade_out=0.07)


def sfx_rockfall(rng, v):
    dur = 0.9
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # first crack and a smaller answering crack
    cn = int(0.1 * SR)
    tc = tt(cn)
    crack = bandpass(white(cn, rng), 800, 4200) * exp_env(cn, 0.012, 0.0004)
    crack += 0.45 * bandpass(white(cn, rng), 1500, 5200) * exp_env(cn, 0.004, 0.0003)
    crack += 0.35 * sine(1300 * np.exp(-tc / 0.025) + 420, cn) * exp_env(cn, 0.01, 0.0004)
    y[:cn] += 0.85 * crack
    c2 = int((0.035 + 0.012 * v) * SR)
    c2n = min(n - c2, int(0.07 * SR))
    y[c2:c2 + c2n] += 0.45 * bandpass(white(c2n, rng), 1000, 4600) * exp_env(c2n, 0.008, 0.0004)
    # whoosh of falling debris
    wn = int(0.38 * SR)
    tw = tt(wn) / 0.38
    fc = 260 + 1100 * np.sin(np.pi * tw) ** 1.15 + 120 * (1 - tw)
    whoosh = svf_bp(white(wn, rng), fc * (1 + 0.06 * v), q=0.45) * (np.sin(np.pi * tw) ** 1.3)
    y[:wn] += 0.6 * whoosh
    # stone crash
    cst = int((0.31 + 0.03 * v) * SR)
    ln = n - cst
    tl = tt(ln)
    crash = 1.0 * sine(42 + 68 * np.exp(-tl / 0.055), ln) * exp_env(ln, 0.17, 0.002)
    crash += 0.85 * lowpass(white(ln, rng), 700) * exp_env(ln, 0.075, 0.0015)
    crash += 0.8 * bandpass(white(ln, rng), 500, 3000) * exp_env(ln, 0.036, 0.001)
    crash += 0.35 * bandpass(white(ln, rng), 2000, 5200) * exp_env(ln, 0.02, 0.0008)
    add_crackles(crash, rng, 20 + 5 * v, 700, 3800, dur_range=(0.006, 0.03), gain=0.5, span=(0.03, 0.86))
    y[cst:] += 0.96 * crash
    y += 0.16 * lowpass(white(n, rng), 180) * exp_env(n, 0.26, 0.02)
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.14) / 1.14
    z = reverb_mono(y, 0.22, 0.26, 0.5, seed=450 + v)[:int(0.92 * SR)]
    return finish_sfx(z, peak_db=-1.8, fade_in=0.0006, fade_out=0.05)


def sfx_lavaHarden(rng, v):
    dur = 0.7
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # sizzle cooling to crust
    sizzle = svf_bp(white(n, rng), 2200 + 1500 * np.exp(-t / 0.09), q=0.8) * \
        (1 - np.exp(-t / 0.004)) * np.exp(-t / 0.11)
    sizzle += 0.55 * bandpass(white(n, rng), 1500, 4800) * (1 - np.exp(-t / 0.003)) * np.exp(-t / 0.075)
    y += 0.85 * sizzle
    add_crackles(y, rng, 18, 1400, 3800, dur_range=(0.002, 0.008), gain=0.16, span=(0.0, 0.3))
    # clear glassy ring emerging as the crust seals
    pitches = [86, 93, 98] if v == 0 else [88, 95, 100]
    for i, pitch in enumerate(pitches):
        f = freq_of(pitch) * rng.uniform(0.998, 1.002)
        st = int((0.10 + 0.02 * i) * SR)
        ln = n - st
        tl = tt(ln)
        tone = np.sin(2 * np.pi * f * tl) + 0.22 * np.sin(4 * np.pi * f * tl) + \
            0.12 * np.sin(2 * np.pi * f * 2.76 * tl)
        env = (1 - np.exp(-tl / 0.006)) * np.exp(-tl / (0.21 - 0.03 * i))
        y[st:] += [0.46, 0.26, 0.14][i] * tone * env
    y = lowpass(y, 6800)
    y = np.tanh(y * 1.08) / 1.08
    z = reverb_mono(y, 0.16, 0.24, 0.5, seed=510 + v)[:n]
    return finish_sfx(z, peak_db=-2.2, fade_in=0.002, fade_out=0.05, trim=False)


def sfx_glassShatter(rng, v):
    dur = 0.8
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # low thump under the burst
    f = 44 + 80 * np.exp(-t / 0.03)
    y += 0.78 * sine(f, n) * exp_env(n, 0.13, 0.0015)
    y += 0.2 * sine(f * 2, n) * exp_env(n, 0.06, 0.0015)
    # bright burst, kept smooth above 5 kHz
    y += 1.0 * bandpass(white(n, rng), 1200, 4800) * exp_env(n, 0.034, 0.0006)
    y += 0.5 * bandpass(white(n, rng), 600, 2800) * exp_env(n, 0.062, 0.0008)
    # glass shards
    scale = [86, 88, 90, 93, 95, 98, 100]
    for _ in range(20 + 4 * v):
        st_t = 0.012 + 0.46 * rng.random() ** 1.6
        st = int(st_t * SR)
        ln = min(n - st, int(rng.uniform(0.06, 0.18) * SR))
        if ln < 32:
            continue
        tl = tt(ln)
        fs = freq_of(int(rng.choice(scale))) * rng.uniform(0.985, 1.015)
        shard = (np.sin(2 * np.pi * fs * tl) + 0.3 * np.sin(2 * np.pi * fs * 2.37 * tl)) * \
            np.exp(-tl / rng.uniform(0.025, 0.065)) * (1 - np.exp(-tl / 0.0015))
        amp = rng.uniform(0.10, 0.27) * (1.0 - st_t * 1.4)
        y[st:st + ln] += amp * shard
    for tt0 in (0.09, 0.24):
        st = int(tt0 * SR)
        ln = min(n - st, int(0.10 * SR))
        if ln > 16:
            tl = tt(ln)
            y[st:st + ln] += 0.14 * bandpass(rng.standard_normal(ln), 2200, 4200) * np.exp(-tl / 0.024)
    y = lowpass(y, 5400)
    y = np.tanh(y * 1.16) / 1.16
    z = reverb_mono(y, 0.18, 0.26, 0.55, seed=520 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.0008, fade_out=0.05, trim=False)


def sfx_lavaSurge(rng, v):
    dur = 1.4
    n = int(dur * SR)
    t = tt(n)
    u = np.clip(t / dur, 0.0, 1.0)
    y = np.zeros(n)
    swell = np.where(u < 0.82, (u / 0.82) ** 1.25, np.cos(np.clip((u - 0.82) / 0.18, 0, 1) * np.pi / 2) ** 1.2)
    fc = 130 + 920 * u ** 1.55 * (1 + 0.08 * v) + 55 * np.sin(2 * np.pi * 4.2 * t)
    rush = svf_bp(white(n, rng), fc, q=0.55) * swell * (0.3 + 0.7 * u)
    y += 1.1 * rush
    y += 0.38 * sine(50 + 40 * u ** 1.4, n) * swell
    y += 0.3 * lowpass(white(n, rng), 380) * swell
    for _ in range(36 + 6 * v):
        bt = 0.05 + 1.15 * rng.random() ** 0.8
        f0 = rng.uniform(160, 520) * (1 + 0.3 * bt / 1.4)
        b = _bubble(f0, rng.uniform(0.04, 0.09), rng, rise=rng.uniform(0.35, 0.8))
        st = int(bt * SR)
        if st + len(b) <= n:
            y[st:st + len(b)] += b * rng.uniform(0.26, 0.62) * (0.45 + 0.55 * bt / 1.3)
    add_crackles(y, rng, 26 + 4 * v, 450, 2200, dur_range=(0.003, 0.01), gain=0.24, span=(0.05, 0.9))
    y = highpass(y, 24)
    y = lowpass(y, 5000)
    y = np.tanh(y * 1.12) / 1.12
    z = reverb_mono(y, 0.2, 0.3, 0.8, seed=530 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.004, fade_out=0.06, trim=False)


def sfx_kettleWhistle(rng, v):
    dur = 1.2
    n = int(dur * SR)
    t = tt(n)
    u = np.clip(t / dur, 0.0, 1.0)
    f0, f1 = [(590.0, 890.0), (630.0, 940.0)][v % 2]
    x = np.clip((u - 0.06) / 0.70, 0.0, 1.0)
    smooth = x * x * (3 - 2 * x)
    vibr = 1 + 0.012 * np.sin(2 * np.pi * (5.8 + 0.4 * v) * t + 0.4) * np.clip(x * 2, 0, 1)
    f = (f0 + (f1 - f0) * smooth) * vibr
    f *= 1 + 0.028 * np.exp(-((u - 0.93) / 0.035) ** 2)
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sin(ph) + 0.2 * np.sin(2 * ph + 0.3)
    env = (1 - np.exp(-t / 0.06)) * (0.76 + 0.24 * smooth) * \
        (1 + 0.035 * np.sin(2 * np.pi * 7.5 * t + 0.5) * smooth)
    rel = 1 - np.clip((t - 1.0) / 0.2, 0, 1) ** 1.5 * (3 - 2 * np.clip((t - 1.0) / 0.2, 0, 1)) * 0.999
    y = tone * env * rel
    breath = bandpass(white(n, rng), 500, 1700) * 0.06 * env * rel
    chuff = bandpass(white(n, rng), 420, 1500) * exp_env(n, 0.045, 0.004) * 0.12
    y = y + breath + chuff
    y = np.tanh(y * 1.05) / 1.05
    y = lowpass(y, 1750, 6)
    z = reverb_mono(y, 0.14, 0.22, 0.4, seed=540 + v, damp=1800.0)[:n]
    z = lowpass(z, 1750, 4)
    return finish_sfx(z, peak_db=-2.5, fade_in=0.02, fade_out=0.06, trim=False)


def sfx_freeze(rng, v):
    dur = 0.4
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    crackle = bandpass(white(n, rng), 1400, 5200) * (1 - np.exp(-t / 0.002)) * np.exp(-t / 0.055)
    y += 0.5 * crackle
    add_crackles(y, rng, 16 + 3 * v, 1800, 4600, dur_range=(0.002, 0.008), gain=0.35, span=(0.0, 0.55))
    scale = [86, 88, 90, 93, 95, 98] if v == 0 else [88, 90, 93, 95, 98, 100]
    for _ in range(5 + 2 * v):
        st_t = 0.01 + 0.20 * rng.random()
        st = int(st_t * SR)
        ln = min(n - st, int(0.05 * SR))
        if ln < 16:
            continue
        tl = tt(ln)
        f = freq_of(int(rng.choice(scale))) * rng.uniform(0.99, 1.01)
        ping = (np.sin(2 * np.pi * f * tl) + 0.25 * np.sin(2 * np.pi * 2.2 * f * tl)) * \
            np.exp(-tl / rng.uniform(0.006, 0.014)) * (1 - np.exp(-tl / 0.0008))
        y[st:st + ln] += rng.uniform(0.12, 0.24) * ping
    # clear closing tick: short noise click plus a glassy ping
    tick_t = 0.30 + 0.015 * v
    st = int(tick_t * SR)
    ln = n - st
    tl = tt(ln)
    tick = 0.8 * bandpass(rng.standard_normal(ln), 2200, 5600) * np.exp(-tl / 0.003) * \
        (1 - np.exp(-tl / 0.0002))
    f_tick = freq_of(93 if v == 0 else 95) * rng.uniform(0.998, 1.002)
    tick += 0.55 * (np.sin(2 * np.pi * f_tick * tl) + 0.3 * np.sin(2 * np.pi * 2.76 * f_tick * tl)) * \
        np.exp(-tl / 0.018) * (1 - np.exp(-tl / 0.0006))
    tick += 0.2 * np.sin(2 * np.pi * f_tick * 0.5 * tl) * np.exp(-tl / 0.035) * (1 - np.exp(-tl / 0.001))
    y[st:st + ln] += 0.9 * tick
    y = lowpass(y, 7000)
    y = np.tanh(y * 1.08) / 1.08
    z = reverb_mono(y, 0.14, 0.16, 0.35, seed=610 + v)[:n]
    return finish_sfx(z, peak_db=-2.2, fade_in=0.0015, fade_out=0.04, trim=False)


def sfx_iceCrack(rng, v):
    dur = 0.2
    n = int(dur * SR)
    t = tt(n)
    y = 0.15 * bandpass(white(n, rng), 1800, 4600) * exp_env(n, 0.006, 0.0004)
    st = int((0.010 + 0.008 * v) * SR)
    ln = n - st
    tl = tt(ln)
    crack = bandpass(white(ln, rng), 900, 4200) * exp_env(ln, 0.011, 0.0004)
    crack += 0.5 * bandpass(white(ln, rng), 2000, 5200) * exp_env(ln, 0.005, 0.0003)
    crack += 0.35 * sine(1100 * np.exp(-tl / 0.022) + 380, ln) * exp_env(ln, 0.009, 0.0004)
    y[st:st + ln] += 0.9 * crack
    st2 = min(n - 16, st + int(0.012 * SR))
    ln2 = min(n - st2, int(0.13 * SR))
    if ln2 > 16:
        t2 = tt(ln2)
        f = freq_of(93 if v == 0 else 95) * rng.uniform(0.995, 1.005)
        y[st2:st2 + ln2] += 0.18 * (np.sin(2 * np.pi * f * t2) + 0.3 * np.sin(2 * np.pi * 2.37 * f * t2)) * \
            np.exp(-t2 / 0.028) * (1 - np.exp(-t2 / 0.001))
    y += 0.22 * sine(240 + 120 * np.exp(-t / 0.02), n) * exp_env(n, 0.03, 0.0006)
    y = lowpass(y, 6200)
    y = np.tanh(y * 1.12) / 1.12
    z = reverb_mono(y, 0.12, 0.12, 0.25, seed=620 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.0008, fade_out=0.03, trim=False)


def sfx_iceLaunch(rng, v):
    dur = 0.8
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    # low push as the stone starts moving
    y += 0.75 * sine(62 + 38 * np.exp(-t / 0.07), n) * (1 - np.exp(-t / 0.008)) * np.exp(-t / 0.11)
    y += 0.3 * sine(124 + 50 * np.exp(-t / 0.05), n) * exp_env(n, 0.075, 0.006)
    y += 0.35 * lowpass(white(n, rng), 420) * exp_env(n, 0.075, 0.01)
    # gliding hum of the stone on ice
    f0, f1 = [(108.0, 148.0), (118.0, 160.0)][v % 2]
    glide = f0 + (f1 - f0) * (1 - np.exp(-t / 0.16))
    ph = 2 * np.pi * np.cumsum(glide) / SR
    hum = np.sin(ph) + 0.35 * np.sin(2 * ph + 0.4) + 0.16 * np.sin(3 * ph + 1.1)
    onset = 1 - np.exp(-np.clip(t - 0.03, 0, None) / 0.07)
    env_hum = onset * (0.65 + 0.35 * np.exp(-t / 0.4)) * np.clip((dur - t) / 0.18, 0, 1)
    hum *= env_hum * (0.88 + 0.12 * np.sin(2 * np.pi * 7.5 * t + rng.uniform(0, 6)))
    y += 0.8 * hum
    scrape = bandpass(white(n, rng), 650, 2400) * (1 - np.exp(-t / 0.05)) * \
        np.clip((dur - t) / 0.25, 0, 1) * (0.5 + 0.5 * np.exp(-t / 0.5))
    y += 0.22 * scrape
    add_crackles(y, rng, 8 + 2 * v, 1400, 3600, dur_range=(0.002, 0.007), gain=0.08, span=(0.08, 0.8))
    y = highpass(y, 28)
    y = lowpass(y, 5200)
    y = np.tanh(y * 1.08) / 1.08
    z = reverb_mono(y, 0.16, 0.22, 0.5, seed=630 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.002, fade_out=0.06, trim=False)


def sfx_iceShatter(rng, v):
    dur = 0.7
    n = int(dur * SR)
    t = tt(n)
    y = np.zeros(n)
    f = 48 + 86 * np.exp(-t / 0.028)
    y += 0.85 * sine(f, n) * exp_env(n, 0.12, 0.0015)
    y += 0.22 * sine(f * 2, n) * exp_env(n, 0.055, 0.0015)
    for _ in range(4 + v):
        st_t = 0.008 + 0.10 * rng.random() ** 1.2
        st = int(st_t * SR)
        ln = min(n - st, int(rng.uniform(0.04, 0.09) * SR))
        if ln < 16:
            continue
        tl = tt(ln)
        fk = rng.uniform(190, 520)
        knock = (np.sin(2 * np.pi * fk * tl) + 0.4 * np.sin(2 * np.pi * fk * 1.58 * tl) +
                 0.2 * np.sin(2 * np.pi * fk * 2.4 * tl)) * np.exp(-tl / rng.uniform(0.012, 0.03)) * \
            (1 - np.exp(-tl / 0.0008))
        y[st:st + ln] += rng.uniform(0.16, 0.3) * (1.0 - st_t) * knock
    y += 0.85 * bandpass(white(n, rng), 900, 4200) * exp_env(n, 0.03, 0.0006)
    y += 0.45 * bandpass(white(n, rng), 500, 2400) * exp_env(n, 0.055, 0.0008)
    scale = [86, 88, 90, 93, 95, 98, 100, 102]
    for _ in range(16 + 4 * v):
        st_t = 0.015 + 0.35 * rng.random() ** 1.5
        st = int(st_t * SR)
        ln = min(n - st, int(rng.uniform(0.05, 0.15) * SR))
        if ln < 32:
            continue
        tl = tt(ln)
        fs = freq_of(int(rng.choice(scale))) * rng.uniform(0.985, 1.015)
        shard = (np.sin(2 * np.pi * fs * tl) + 0.28 * np.sin(2 * np.pi * fs * 2.37 * tl)) * \
            np.exp(-tl / rng.uniform(0.02, 0.055)) * (1 - np.exp(-tl / 0.0015))
        y[st:st + ln] += rng.uniform(0.08, 0.2) * (1.0 - st_t * 1.2) * shard
    y = lowpass(y, 5000)
    y = np.tanh(y * 1.15) / 1.15
    z = reverb_mono(y, 0.16, 0.22, 0.5, seed=640 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.0008, fade_out=0.05, trim=False)


def sfx_sweep(rng, v):
    dur = 0.8
    n = int(dur * SR)
    y = np.zeros(n)
    seq = [([86, 90, 93], [0.0, 0.085, 0.17]), ([86, 92, 95], [0.0, 0.085, 0.17])][v % 2]
    pitches, starts = seq
    for i, (pitch, st_t) in enumerate(zip(pitches, starts)):
        f = freq_of(pitch) * rng.uniform(0.998, 1.002)
        st = int(st_t * SR)
        ln = min(n - st, int(0.6 * SR))
        tl = tt(ln)
        b = bell_tone(f, 0.6, decay=0.24, bright=1.0, rng=rng)[:ln]
        warm = (np.sin(2 * np.pi * f * tl) + 0.25 * np.sin(4 * np.pi * f * tl)) * \
            (1 - np.exp(-tl / 0.006)) * np.exp(-tl / 0.24)
        y[st:st + ln] += [0.5, 0.38, 0.3][i] * (0.65 * b[:ln] + 0.55 * warm[:len(b)])
    # tumbling pins of ice
    for _ in range(12 + 3 * v):
        st_t = 0.20 + 0.42 * rng.random() ** 0.85
        st = int(st_t * SR)
        ln = min(n - st, int(rng.uniform(0.015, 0.045) * SR))
        if ln < 12:
            continue
        tl = tt(ln)
        fs = freq_of(int(rng.choice([90, 93, 95, 98, 100]))) * rng.uniform(0.98, 1.02)
        pin = (np.sin(2 * np.pi * fs * tl) + 0.35 * np.sin(2 * np.pi * fs * 2.37 * tl)) * \
            np.exp(-tl / rng.uniform(0.006, 0.016)) * (1 - np.exp(-tl / 0.0008))
        pin += 0.4 * bandpass(rng.standard_normal(ln), 2200, 5000) * np.exp(-tl / 0.003)
        y[st:st + ln] += rng.uniform(0.06, 0.14) * pin
    y = lowpass(y, 7500)
    y = np.tanh(y * 1.08) / 1.08
    z = reverb_mono(y, 0.2, 0.24, 0.5, seed=650 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.001, fade_out=0.06, trim=False)


def sfx_windSigh(rng, v):
    dur = 2.2
    n = int(dur * SR)
    t = tt(n)
    u = np.clip(t / dur, 0.0, 1.0)
    env = (1 - np.exp(-t / 0.28)) * np.exp(-np.clip(t - 0.35, 0, None) / 0.62) * \
        np.clip((dur - t) / 0.45, 0, 1)
    env *= 0.85 + 0.15 * np.sin(2 * np.pi * 0.6 * t + 0.5)
    base_pitch = [720.0, 660.0][v % 2]
    f1 = base_pitch * (1.0 - 0.32 * u ** 0.8)
    f2 = f1 * 2.05
    air1 = svf_bp(white(n, rng), f1, q=1.15 + 0.15 * v)
    air2 = svf_bp(white(n, rng), f2, q=1.9)
    air3 = bandpass(white(n, rng), 250, 1800)
    y = (0.8 * air1 + 0.28 * air2 + 0.16 * air3) * env
    y += 0.08 * bandpass(white(n, rng), 1800, 4200) * env
    y = highpass(y, 90)
    y = lowpass(y, 4200)
    z = reverb_mono(y, 0.2, 0.35, 0.7, seed=660 + v)[:n]
    return finish_sfx(z, peak_db=-3.0, fade_in=0.03, fade_out=0.15, trim=False)


def sfx_owlDive(rng, v):
    dur = 0.6
    n = int(dur * SR)
    y = np.zeros(n)
    wn = int(0.40 * SR)
    tw = tt(wn)
    uw = tw / 0.40
    fc = 780 - 440 * uw + 80 * np.sin(np.pi * uw)
    whoosh = svf_bp(white(wn, rng), fc, q=1.4) * (np.sin(np.pi * uw) ** 1.4) * (0.7 + 0.3 * uw)
    y[:wn] += 0.075 * whoosh
    st = int((0.38 + 0.02 * v) * SR)
    ln = n - st
    tl = tt(ln)
    thud = 0.9 * sine(52 + 38 * np.exp(-tl / 0.035), ln) * exp_env(ln, 0.12, 0.004)
    thud += 0.5 * lowpass(white(ln, rng), 320) * exp_env(ln, 0.055, 0.006)
    thud += 0.28 * bandpass(white(ln, rng), 350, 1400) * exp_env(ln, 0.028, 0.003)
    y[st:st + ln] += 0.95 * thud
    y = lowpass(y, 4200)
    y = np.tanh(y * 1.05) / 1.05
    z = reverb_mono(y, 0.14, 0.2, 0.4, seed=670 + v)[:n]
    return finish_sfx(z, peak_db=-2.5, fade_in=0.004, fade_out=0.06, trim=False)


def sfx_snowRoll(rng, v):
    dur = 0.9
    n = int(dur * SR)
    t = tt(n)
    u = t / dur
    y = np.zeros(n)
    rate = 3.0 + 0.4 * v
    roll_env = (0.35 + 0.65 * (0.5 - 0.5 * np.cos(2 * np.pi * rate * u))) * \
        (1 - np.exp(-t / 0.03)) * np.clip((dur - t) / 0.12, 0, 1)
    roll_env *= 0.6 + 0.4 * np.sin(np.pi * u) ** 0.7
    body = bandpass(white(n, rng), 110, 750)
    body += 0.5 * lowpass(white(n, rng), 220)
    crunch = bandpass(white(n, rng), 500, 3200)
    am = 0.55 + 0.45 * np.sin(2 * np.pi * (rate * 7.0) * t + rng.uniform(0, 6)) ** 2 * \
        (0.7 + 0.3 * np.sin(2 * np.pi * rate * u))
    y += 0.55 * body * roll_env + 0.32 * crunch * roll_env * am
    for _ in range(36 + 6 * v):
        st_t = rng.uniform(0.02, 0.84)
        st = int(st_t * SR)
        ln = max(16, int(rng.uniform(0.008, 0.035) * SR))
        if st + ln > n:
            continue
        g = bandpass(rng.standard_normal(ln), rng.uniform(450, 1200), rng.uniform(1800, 3600)) * \
            np.exp(-np.linspace(0, 4, ln))
        e = np.interp(st_t, u, roll_env)
        y[st:st + ln] += g * rng.uniform(0.05, 0.14) * (0.3 + 0.7 * e)
    y = highpass(y, 35)
    y = lowpass(y, 4500)
    y = np.tanh(y * 1.1) / 1.1
    z = reverb_mono(y, 0.12, 0.2, 0.4, seed=680 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.005, fade_out=0.06, trim=False)


def _leaf_grains(out, rng, count, t0, t1, gain, lo=900.0, hi=3600.0):
    n = len(out)
    for _ in range(count):
        st = int(rng.uniform(t0, t1) * SR)
        ln = max(32, int(rng.uniform(0.006, 0.022) * SR))
        if st + ln > n:
            continue
        g = bandpass(rng.standard_normal(ln), rng.uniform(lo, lo * 1.8), rng.uniform(hi * 0.7, hi))
        out[st:st + ln] += g * np.sin(np.linspace(0, np.pi, ln)) ** 2 * gain * rng.uniform(0.3, 1.0)


def sfx_shadeOpen(rng, v):
    n = int(0.5 * SR)
    t = tt(n)
    env = (1 - np.exp(-t / 0.07)) * np.exp(-np.clip(t - 0.12, 0, None) / 0.13)
    y = svf_lp(white(n, rng), 3200 * np.exp(-t / 0.22) + 420, q=1.3) * env * 0.42
    y += 0.3 * sine(150 - 50 * np.clip(t / 0.4, 0, 1) + 8 * v, n) * env
    leaves = np.zeros(n)
    _leaf_grains(leaves, rng, 26, 0.02, 0.34, 0.3)
    y = lowpass(y + leaves * np.exp(-t / 0.22), 4200)
    z = reverb_mono(y, 0.18, 0.2, 0.4, seed=710 + v)[:n]
    return finish_sfx(z, peak_db=-4.0, fade_in=0.01, fade_out=0.08, trim=False)


def sfx_hide(rng, v):
    n = int(0.35 * SR)
    t = tt(n)
    u = t / 0.35
    env = np.where(u < 0.6, (u / 0.6) ** 1.8, np.exp(-(u - 0.6) / 0.12)) * np.clip((0.35 - t) / 0.04, 0, 1)
    band = svf_bp(white(n, rng), 380 + 1500 * np.minimum(u / 0.6, 1.0) ** 1.5 + 90 * v, q=0.9)
    close = np.where(u < 0.6, 4200.0, 4200.0 * np.exp(-(u - 0.6) / 0.09) + 260)
    y = svf_lp(band + 0.3 * bandpass(white(n, rng), 250, 2400), close, q=1.4) * env
    y += 0.12 * sine(110 + 90 * u, n) * env
    return finish_sfx(y, peak_db=-4.0, fade_in=0.008, fade_out=0.03, trim=False)


def sfx_eyesOpen(rng, v):
    n = int(0.25 * SR)
    y = np.zeros(n)
    pair = [("E6", "A6"), ("D6", "G6"), ("F#6", "B6")][v % 3]
    for i, p in enumerate(pair):
        st = int(i * 0.075 * SR)
        f = freq_of(p)
        ln = n - st
        tl = tt(ln)
        tone = np.sin(2 * np.pi * f * tl) + 0.2 * np.sin(2 * np.pi * f * 2.76 * tl) * np.exp(-tl / 0.015)
        y[st:] += tone * exp_env(ln, 0.038, 0.003) * (1.0 if i == 0 else 0.8)
    return finish_sfx(y, peak_db=-7.0, fade_in=0.002, fade_out=0.03, trim=False)


def sfx_chargeUp(rng, v):
    """Air drawn in and a soft tone climbing a fifth; ends open, the ready chime answers it."""
    n = int(0.8 * SR)
    t = tt(n)
    u = np.clip(t / 0.7, 0, 1)
    env = (0.12 + 0.88 * u ** 1.6) * np.clip((0.8 - t) / 0.1, 0, 1)
    air = svf_bp(white(n, rng), 320 + 2100 * u ** 1.7, q=1.4) * 0.5
    f = 220 * 2 ** (u * 7 / 12)
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sin(ph) + 0.4 * np.sin(2 * ph) + 0.16 * np.sin(3 * ph)
    shimmer = 1 + 0.22 * np.sin(2 * np.pi * np.cumsum(7 + 13 * u) / SR)
    y = (air + 0.3 * tone * shimmer) * env
    return finish_sfx(lowpass(y, 5200), peak_db=-6.0, fade_in=0.03, fade_out=0.05, trim=False)


def sfx_chargeReady(rng, v):
    n = int(0.45 * SR)
    y = np.zeros(n)
    for i, p in enumerate([("A5", "E6"), ("A5", "F#6")][v % 2]):
        st = int(i * 0.045 * SR)
        f = freq_of(p)
        ln = n - st
        tl = tt(ln)
        tone = np.sin(2 * np.pi * f * tl) + 0.3 * np.sin(2 * np.pi * f * 2.0 * tl) * np.exp(-tl / 0.05)
        y[st:] += tone * exp_env(ln, 0.11, 0.003) * (0.7 if i == 0 else 1.0)
    z = reverb_mono(y, 0.16, 0.2, 0.4, seed=790 + v)[:n]
    return finish_sfx(z, peak_db=-5.0, fade_in=0.002, fade_out=0.06, trim=False)


def sfx_ambush(rng, v):
    n = int(0.7 * SR)
    t = tt(n)
    y = np.zeros(n)
    sn = int(0.05 * SR)
    y[:sn] += 0.8 * lowpass(highpass(white(sn, rng), 600), 3400 + 300 * v) * exp_env(sn, 0.011, 0.001)
    y += 1.0 * sine(44 + 96 * np.exp(-t / 0.045), n) * exp_env(n, 0.13, 0.003)
    y += 0.4 * lowpass(white(n, rng), 300) * exp_env(n, 0.06, 0.003)
    # wings: soft beats that slow and fade as they fly off
    at = 0.11
    for k in range(9 + v):
        ln = int(0.045 * SR)
        st = int(at * SR)
        if st + ln > n:
            break
        beat = bandpass(white(ln, rng), 260, 1700 - k * 70) * np.sin(np.linspace(0, np.pi, ln)) ** 2
        y[st:st + ln] += beat * 0.45 * math.exp(-k / 4.5)
        at += 0.047 + 0.003 * k
    y = lowpass(np.tanh(y * 1.3) / 1.3, 5200)
    z = reverb_mono(y, 0.14, 0.22, 0.4, seed=730 + v)[:n]
    return finish_sfx(z, peak_db=-1.8, fade_in=0.0015, fade_out=0.08, trim=False)


def sfx_gaze(rng, v):
    n = int(0.9 * SR)
    t = tt(n)
    u = t / 0.9
    f = freq_of(["D5", "E5"][v % 2]) * (1.0 + 0.5 * u ** 1.3)
    y = np.zeros(n)
    for ratio, amp in [(1.0, 1.0), (1.006, 0.7), (2.0, 0.22), (2.76, 0.12)]:
        y += amp * sine(f * ratio, n, phase=rng.uniform(0, 6))
    y *= 0.82 + 0.18 * np.sin(2 * np.pi * (6 * t + 5 * t * t))
    y += 0.3 * svf_bp(white(n, rng), f * 2, q=0.3) * 0.3
    # swells, then stops short
    y *= (0.08 + 0.92 * u ** 1.6) * (1 - np.exp(-t / 0.05)) * np.clip((0.86 - t) / 0.025, 0, 1)
    z = reverb_mono(lowpass(y, 4500), 0.12, 0.08, 0.2, seed=740 + v)[:n]
    return finish_sfx(z, peak_db=-5.0, fade_in=0.01, fade_out=0.02, trim=False)


def sfx_briar(rng, v):
    n = int(0.6 * SR)
    t = tt(n)
    y = np.zeros(n)
    # stick-slip creak: pulses that speed up
    at = 0.01
    gap = 0.026
    while at < 0.26:
        ln = int(0.03 * SR)
        st = int(at * SR)
        f = (330 + 40 * v) * (1 + at * 1.4) * rng.uniform(0.95, 1.05)
        tl = tt(ln)
        y[st:st + ln] += (np.sin(2 * np.pi * f * tl) + 0.6 * np.sin(2 * np.pi * f * 2.37 * tl)) * \
            np.exp(-tl / 0.006) * (0.35 + at * 2.2)
        at += gap
        gap *= 0.86
        gap = max(gap, 0.009)
    rustle = np.zeros(n)
    _leaf_grains(rustle, rng, 90, 0.2, 0.52, 0.45, 700.0, 4200.0)
    env = (1 - np.exp(-np.clip(t - 0.2, 0, None) / 0.02)) * np.exp(-np.clip(t - 0.28, 0, None) / 0.13)
    y += rustle * env + 0.35 * bandpass(white(n, rng), 500, 2600) * env
    y += 0.5 * sine(70 + 60 * np.exp(-np.clip(t - 0.22, 0, None) / 0.04), n) * env * (t > 0.22)
    z = reverb_mono(lowpass(y, 4800), 0.12, 0.2, 0.4, seed=750 + v)[:n]
    return finish_sfx(z, peak_db=-2.5, fade_in=0.002, fade_out=0.06, trim=False)


def sfx_howl(rng, v):
    n = int(1.1 * SR)
    t = tt(n)
    top = [640.0, 700.0][v % 2]
    pitch = np.interp(t, [0.0, 0.08, 0.3, 0.72, 0.9, 1.1],
                      [top * 0.62, top * 0.68, top, top * 0.97, top * 0.84, top * 0.72])
    pitch = pitch * (1 + 0.014 * np.sin(2 * np.pi * 5.5 * t) * np.clip((t - 0.35) / 0.2, 0, 1))
    src = sine(pitch, n) + 0.3 * sine(pitch * 2, n) + 0.12 * sine(pitch * 3, n) + 0.04 * sine(pitch * 4, n)
    voice = 0.75 * src + 0.5 * svf_bp(src, 820 + 180 * np.sin(np.pi * t / 1.1), q=0.5) * 0.5
    voice += 0.09 * svf_bp(white(n, rng), pitch * 2, q=0.6)
    env = (1 - np.exp(-t / 0.06)) * np.interp(t, [0, 0.3, 0.75, 1.1], [0.7, 1.0, 0.82, 0.0])
    y = lowpass(voice * env, 3000)
    z = reverb_mono(y, 0.26, 0.3, 0.7, seed=760 + v)[:n]
    return finish_sfx(z, peak_db=-4.0, fade_in=0.02, fade_out=0.14, trim=False)


def sfx_moonFall(rng, v):
    n = int(1.6 * SR)
    t = tt(n)
    f = freq_of(["D5", "C5"][v % 2]) * (0.52 + 0.48 * np.exp(-np.clip(t - 0.08, 0, None) / 0.75))
    y = np.zeros(n)
    for ratio, amp, tau in [(1.0, 1.0, 0.7), (0.5, 0.45, 0.8), (2.0, 0.3, 0.4), (2.76, 0.2, 0.26),
                            (4.07, 0.08, 0.14)]:
        y += amp * sine(f * ratio, n) * np.exp(-t / tau)
    y *= (1 - np.exp(-t / 0.004)) * (1.0 + 0.16 * np.sin(2 * np.pi * 7 * t) * np.clip(t / 0.3, 0, 1))
    y += 0.7 * sine(60 + 70 * np.exp(-t / 0.04), n) * exp_env(n, 0.1, 0.003)
    for i in range(14):
        st = int((0.25 + i * 0.075 + rng.uniform(0, 0.03)) * SR)
        ln = min(n - st, int(0.3 * SR))
        if ln <= 0:
            continue
        note = ["A6", "F6", "D6", "G6", "E6"][(i + v) % 5]
        y[st:st + ln] += bell_tone(freq_of(note), 0.3, decay=0.09, bright=0.7, rng=rng)[:ln] * \
            0.16 * (1 - i / 18)
    z = reverb_mono(lowpass(y, 5000), 0.24, 0.4, 0.8, seed=770 + v)[:n]
    return finish_sfx(z, peak_db=-2.5, fade_in=0.002, fade_out=0.25, trim=False)


def _paper(rng, dur, lo, hi):
    ln = int(dur * SR)
    return bandpass(rng.standard_normal(ln), lo, hi) * np.sin(np.linspace(0, np.pi, ln)) ** 2


def sfx_wordWrite(rng, v):
    n = int(0.35 * SR)
    t = tt(n)
    y = np.zeros(n)
    # quill: a scratch that loops upward
    ln = int(0.17 * SR)
    u = np.linspace(0, 1, ln)
    scratch = svf_bp(white(ln, rng), 1600 + 1900 * u + 500 * np.sin(2 * np.pi * 2 * u) + 250 * v, q=0.7)
    scratch *= np.sin(np.pi * u) ** 0.7 * (0.6 + 0.4 * np.sin(2 * np.pi * 34 * u * 0.17) ** 2)
    y[:ln] += scratch * 0.3
    st = int(0.11 * SR)
    f = freq_of(["D6", "F#6", "A6"][v])
    tl = tt(n - st)
    tone = np.sin(2 * np.pi * f * tl) + 0.22 * np.sin(2 * np.pi * f * 2 * tl) * np.exp(-tl / 0.03)
    y[st:] += tone * exp_env(n - st, 0.065, 0.004) * 0.55
    return finish_sfx(lowpass(y, 6000), peak_db=-6.0, fade_in=0.004, fade_out=0.04, trim=False)


def sfx_spellCast(rng, v):
    n = int(0.9 * SR)
    t = tt(n)
    y = np.zeros(n)
    cover = _paper(rng, 0.16, 250, 3200)
    y[:len(cover)] += cover * 0.35
    y += 0.5 * sine(62 + 60 * np.exp(-t / 0.04), n) * exp_env(n, 0.09, 0.004)
    env = (1 - np.exp(-np.clip(t - 0.08, 0, None) / 0.09)) * np.exp(-np.clip(t - 0.4, 0, None) / 0.2)
    notes = [["D4", "F#4", "A4", "E5"], ["D4", "A4", "C#5", "F#5"]][v % 2]
    for i, p in enumerate(notes):
        f = freq_of(p)
        for det in (0.997, 1.003):
            ph = rng.uniform(0, 6)
            y += (sine(f * det, n, phase=ph) + 0.18 * sine(f * det * 2, n, phase=ph)) * env * 0.11
        st = int((0.14 + i * 0.05) * SR)
        ln = min(n - st, int(0.5 * SR))
        y[st:st + ln] += bell_tone(f * 2, 0.5, decay=0.16, bright=0.6, rng=rng)[:ln] * 0.09
    z = reverb_mono(lowpass(y, 5200), 0.2, 0.25, 0.5, seed=810 + v)[:n]
    return finish_sfx(z, peak_db=-2.5, fade_in=0.002, fade_out=0.12, trim=False)


def sfx_wordWipe(rng, v):
    n = int(0.4 * SR)
    t = tt(n)
    u = t / 0.4
    smear = svf_lp(white(n, rng), 2600 * np.exp(-t / 0.12) + 300 + 60 * v, q=1.6)
    smear *= (1 - np.exp(-t / 0.015)) * np.exp(-t / 0.11) * (0.65 + 0.35 * np.sin(2 * np.pi * (26 - 3 * v) * t))
    y = 0.55 * smear
    f = freq_of(["E5", "D5"][v % 2]) * (1.0 - 0.2 * np.clip((u - 0.3) / 0.7, 0, 1))
    env = (1 - np.exp(-np.clip(t - 0.07, 0, None) / 0.02)) * np.exp(-np.clip(t - 0.16, 0, None) / 0.11)
    y += (sine(f, n) + 0.15 * sine(f * 2, n)) * env * 0.35
    return finish_sfx(lowpass(y, 3800), peak_db=-4.5, fade_in=0.004, fade_out=0.05, trim=False)


def sfx_strikeOut(rng, v):
    n = int(0.35 * SR)
    y = np.zeros(n)
    ln = int(0.19 * SR)
    u = np.linspace(0, 1, ln)
    stroke = svf_bp(white(ln, rng), 1300 + 2300 * u + 150 * v, q=0.8)
    y[:ln] += stroke * np.clip(u / 0.08, 0, 1) * (1 - u) ** 0.5 * 0.5
    st = int(0.23 * SR)
    tl = tt(n - st)
    tick = np.sin(2 * np.pi * (1250 + 110 * v) * tl) + 0.5 * np.sin(2 * np.pi * 520 * tl)
    y[st:] += tick * exp_env(n - st, 0.016, 0.001) * 0.8
    return finish_sfx(lowpass(y, 6000), peak_db=-4.0, fade_in=0.004, fade_out=0.03, trim=False)


def sfx_wordRead(rng, v):
    n = int(0.9 * SR)
    noise = white(n, rng)
    y = np.zeros(n)
    # five drowsy syllables: breath through two vowel formants, over a barely voiced hum
    vowels = [(520, 900), (380, 1900), (640, 1100), (440, 800), (320, 1600)]
    at = 0.02
    for k in range(5):
        dur = rng.uniform(0.14, 0.2)
        st = int(at * SR)
        ln = min(n - st, int(dur * SR))
        if ln < 64:
            break
        f1, f2 = vowels[(k * 2 + v) % 5]
        seg = noise[st:st + ln]
        voiced = bandpass(seg, f1 * 0.8, f1 * 1.2) + 0.45 * bandpass(seg, f2 * 0.85, f2 * 1.15)
        hum = sine(108 - 5 * k + 9 * v, ln) + 0.5 * sine(216 - 10 * k + 18 * v, ln)
        y[st:st + ln] += (voiced + 0.09 * hum) * np.sin(np.linspace(0, np.pi, ln)) ** 1.4 * (1 - 0.1 * k)
        at += dur * 0.85
    z = reverb_mono(lowpass(y, 2600), 0.22, 0.25, 0.5, seed=820 + v)[:n]
    return finish_sfx(z, peak_db=-6.0, fade_in=0.02, fade_out=0.12, trim=False)


def _rising_bubbles(y, rng, count, t0, t1, gain):
    n = len(y)
    for _ in range(count):
        st = int(rng.uniform(t0, t1) * SR)
        b = _bubble(rng.uniform(260, 800), rng.uniform(0.03, 0.08), rng, rise=0.5)
        ln = min(len(b), n - st)
        if ln > 0:
            y[st:st + ln] += b[:ln] * gain * rng.uniform(0.4, 1.0)


def sfx_tideBell(rng, v):
    n = int(1.6 * SR)
    t = tt(n)
    f = freq_of("E4")
    waver = 1.0 + 0.006 * np.sin(2 * np.pi * 4.2 * t)
    y = np.zeros(n)
    for ratio, amp, tau in [(1.0, 1.0, 0.7), (2.0, 0.55, 0.45), (2.4, 0.4, 0.4), (3.0, 0.25, 0.3),
                            (4.2, 0.12, 0.18), (0.5, 0.3, 0.8)]:
        y += amp * sine(f * ratio * waver, n) * np.exp(-t / tau)
    y *= (1 - np.exp(-t / 0.006)) * (0.8 + 0.2 * np.sin(2 * np.pi * 5.5 * t))
    _rising_bubbles(y, rng, 10, 0.1, 1.1, 0.16)
    z = reverb_mono(lowpass(y, 1900), 0.34, 0.45, 0.9, seed=830)[:n]
    return finish_sfx(z, peak_db=-3.0, fade_in=0.004, fade_out=0.3, trim=False)


def sfx_tideRise(rng, v):
    n = int(1.4 * SR)
    t = tt(n)
    u = t / 1.4
    env = np.interp(u, [0.0, 0.62, 0.8, 1.0], [0.0, 1.0, 0.7, 0.0]) ** 1.3
    y = svf_lp(white(n, rng), 250 + 1500 * np.clip(u / 0.7, 0, 1) ** 1.6 + 70 * v, q=0.9) * env * 0.4
    y += 0.25 * svf_bp(white(n, rng), 320 + 420 * u + 60 * np.sin(2 * np.pi * 3 * t), q=1.2) * env
    y += 0.2 * sine(52 + 30 * u, n) * env
    _rising_bubbles(y, rng, 34 + 4 * v, 0.15, 1.15, 0.2)
    z = reverb_mono(lowpass(y, 2800), 0.18, 0.22, 0.4, seed=840 + v)[:n]
    return finish_sfx(z, peak_db=-3.5, fade_in=0.03, fade_out=0.15, trim=False)


def sfx_paperFold(rng, v):
    n = int(0.4 * SR)
    y = np.zeros(n)
    for at, dur, gain, lo, hi in [(0.0, 0.11, 0.5, 700, 4200), (0.13, 0.07, 0.85, 1200, 5600),
                                  (0.25, 0.1, 0.65, 900, 4800)]:
        seg = _paper(rng, dur, lo + 90 * v, hi)
        st = int((at + rng.uniform(0, 0.012)) * SR)
        y[st:st + len(seg)] += seg * gain
        crease = int(0.012 * SR)
        cs = st + len(seg) // 2
        y[cs:cs + crease] += highpass(rng.standard_normal(crease), 1500) * exp_env(crease, 0.002, 0.0005) * gain * 0.6
    return finish_sfx(lowpass(y, 6200), peak_db=-4.0, fade_in=0.002, fade_out=0.04, trim=False)


def sfx_tabletStamp(rng, v):
    n = int(0.5 * SR)
    t = tt(n)
    y = sine(48 + 6 * v + 80 * np.exp(-t / 0.028), n) * exp_env(n, 0.1, 0.002)
    y += 1.3 * bandpass(white(n, rng), 300, 1400) * exp_env(n, 0.04, 0.001)
    cn = int(0.02 * SR)
    y[:cn] += 0.95 * bandpass(rng.standard_normal(cn), 1500, 3600 + 200 * v) * exp_env(cn, 0.004, 0.0005)
    for _ in range(18):
        st = int(rng.uniform(0.03, 0.22) * SR)
        ln = int(rng.uniform(0.004, 0.012) * SR)
        y[st:st + ln] += bandpass(rng.standard_normal(ln), 500, 2600) * \
            np.sin(np.linspace(0, np.pi, ln)) ** 2 * 0.16 * math.exp(-st / SR / 0.1)
    z = reverb_mono(lowpass(np.tanh(y * 1.2) / 1.2, 4200), 0.12, 0.16, 0.3, seed=850 + v)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.0015, fade_out=0.08, trim=False)


def sfx_guardianAnswer(rng, v):
    n = int(1.4 * SR)
    t = tt(n)
    env = (1 - np.exp(-t / 0.045)) * np.exp(-np.clip(t - 0.45, 0, None) / 0.3)
    voices = np.zeros(n)
    for p in ["D3", "A3", "D4", "F#4", "A4", "D5"]:
        f = freq_of(p)
        for det in (0.995, 1.0, 1.006):
            vib = 1.0 + 0.007 * np.sin(2 * np.pi * rng.uniform(4.6, 5.8) * t + rng.uniform(0, 6))
            ph = rng.uniform(0, 6)
            for k, amp in [(1, 1.0), (2, 0.45), (3, 0.22), (4, 0.1)]:
                voices += amp * sine(f * det * k * vib, n, phase=ph * k) * 0.06
    y = (0.45 * voices + 0.55 * (bandpass(voices, 550, 1000) + bandpass(voices, 1000, 1300))) * env
    y += 0.3 * bell_tone(freq_of("D5"), 1.4, decay=0.5, bright=0.8, rng=rng)[:n]
    y += 0.4 * sine(73.4, n) * env
    z = reverb_mono(lowpass(y, 4600), 0.26, 0.4, 0.8, seed=860)[:n]
    return finish_sfx(z, peak_db=-2.0, fade_in=0.006, fade_out=0.25, trim=False)


SFX_FUNCS = {
    "uiHover": sfx_uiHover, "uiClick": sfx_uiClick, "uiPick": sfx_uiPick,
    "swing1": lambda r, v: sfx_swing(r, v, 0),
    "swing2": lambda r, v: sfx_swing(r, v, 1),
    "swing3": lambda r, v: sfx_swing(r, v, 2),
    "hit": sfx_hit, "critHit": sfx_critHit, "hitHeavy": sfx_hitHeavy, "hurt": sfx_hurt, "dodge": sfx_dodge,
    "swap": sfx_swap, "fireCast": sfx_fireCast, "fireBurst": sfx_fireBurst,
    "waterCast": sfx_waterCast, "waterBurst": sfx_waterBurst,
    "lightCast": sfx_lightCast, "lightBurst": sfx_lightBurst,
    "windCast": sfx_windCast, "earthSlam": sfx_earthSlam,
    "steam": sfx_steam, "prism": sfx_prism, "solarFlare": sfx_solarFlare,
    "heal": sfx_heal, "warn": sfx_warn, "tameLoop": sfx_tameLoop,
    "tameSuccess": sfx_tameSuccess, "enemyFaint": sfx_enemyFaint,
    "heroFaint": sfx_heroFaint, "bridge": sfx_bridge, "barrier": sfx_barrier,
    "arenaClear": sfx_arenaClear, "bossRoar": sfx_bossRoar,
    "bossCharge": sfx_bossCharge, "bossPhase": sfx_bossPhase,
    "victory": sfx_victory, "defeat": sfx_defeat, "footstep": sfx_footstep,
    "abilityReady": sfx_abilityReady, "denied": sfx_denied, "tutorialStep": sfx_tutorialStep,
    "gale": sfx_gale, "bloom": sfx_bloom,
    "crystalChime": sfx_crystalChime, "resonance": sfx_resonance, "rockfall": sfx_rockfall,
    "lavaHarden": sfx_lavaHarden, "glassShatter": sfx_glassShatter, "lavaSurge": sfx_lavaSurge,
    "kettleWhistle": sfx_kettleWhistle,
    "freeze": sfx_freeze, "iceCrack": sfx_iceCrack, "iceLaunch": sfx_iceLaunch,
    "iceShatter": sfx_iceShatter, "sweep": sfx_sweep, "windSigh": sfx_windSigh,
    "owlDive": sfx_owlDive, "snowRoll": sfx_snowRoll,
    "shadeOpen": sfx_shadeOpen, "hide": sfx_hide, "eyesOpen": sfx_eyesOpen, "ambush": sfx_ambush,
    "gaze": sfx_gaze, "briar": sfx_briar, "howl": sfx_howl, "moonFall": sfx_moonFall,
    "wordWrite": sfx_wordWrite, "spellCast": sfx_spellCast, "wordWipe": sfx_wordWipe,
    "strikeOut": sfx_strikeOut, "wordRead": sfx_wordRead, "tideBell": sfx_tideBell,
    "tideRise": sfx_tideRise, "paperFold": sfx_paperFold, "tabletStamp": sfx_tabletStamp,
    "guardianAnswer": sfx_guardianAnswer,
    "chargeUp": sfx_chargeUp, "chargeReady": sfx_chargeReady,
    "firestorm": sfx_firestorm, "maelstrom": sfx_maelstrom, "aurora": sfx_aurora,
    "magmaBurst": sfx_magmaBurst, "crystalBloom": sfx_crystalBloom, "blightBurn": sfx_blightBurn,
    "lightsOut": sfx_lightsOut, "lavaTide": sfx_lavaTide, "whiteout": sfx_whiteout,
    "shadowHunt": sfx_shadowHunt, "redPen": sfx_redPen,
}

SFX_VARIANTS = {
    "uiHover": 2, "uiClick": 2, "uiPick": 2,
    "swing1": 2, "swing2": 2, "swing3": 2,
    "hit": 3, "critHit": 2, "hurt": 2, "dodge": 2, "swap": 2,
    "fireCast": 2, "fireBurst": 2, "waterCast": 2, "waterBurst": 2,
    "lightCast": 2, "lightBurst": 2, "windCast": 2, "earthSlam": 2,
    "steam": 2, "prism": 2, "solarFlare": 1, "heal": 2, "warn": 1,
    "tameLoop": 1, "tameSuccess": 1, "enemyFaint": 2, "heroFaint": 1,
    "bridge": 1, "barrier": 1, "arenaClear": 1, "bossRoar": 1,
    "bossCharge": 1, "bossPhase": 1, "victory": 1, "defeat": 1, "footstep": 3,
    "hitHeavy": 2, "abilityReady": 2, "denied": 2, "tutorialStep": 2,
    "gale": 2, "bloom": 2,
    "crystalChime": 2, "resonance": 1, "rockfall": 2,
    "lavaHarden": 2, "glassShatter": 2, "lavaSurge": 2, "kettleWhistle": 2,
    "freeze": 2, "iceCrack": 2, "iceLaunch": 2, "iceShatter": 2,
    "sweep": 2, "windSigh": 2, "owlDive": 2, "snowRoll": 2,
    "shadeOpen": 2, "hide": 2, "eyesOpen": 3, "ambush": 2, "gaze": 2, "briar": 2, "howl": 2,
    "moonFall": 1,
    "wordWrite": 3, "spellCast": 2, "wordWipe": 2, "strikeOut": 2, "wordRead": 2, "tideBell": 1,
    "tideRise": 2, "paperFold": 2, "tabletStamp": 2, "guardianAnswer": 1,
    "chargeUp": 1, "chargeReady": 2,
    "firestorm": 2, "maelstrom": 2, "aurora": 2, "magmaBurst": 2, "crystalBloom": 2, "blightBurn": 2,
    "lightsOut": 1, "lavaTide": 1, "whiteout": 1, "shadowHunt": 2, "redPen": 2,
}

SFX_DURATIONS = {
    "freeze": 0.4, "iceCrack": 0.2, "iceLaunch": 0.8, "iceShatter": 0.7,
    "sweep": 0.8, "windSigh": 2.2, "owlDive": 0.6, "snowRoll": 0.9,
    "shadeOpen": 0.5, "hide": 0.35, "eyesOpen": 0.25, "ambush": 0.7, "gaze": 0.9, "briar": 0.6,
    "howl": 1.1, "moonFall": 1.6,
    "wordWrite": 0.35, "spellCast": 0.9, "wordWipe": 0.4, "strikeOut": 0.35, "wordRead": 0.9,
    "tideBell": 1.6, "tideRise": 1.4, "paperFold": 0.4, "tabletStamp": 0.5, "guardianAnswer": 1.4,
    "chargeUp": 0.8, "chargeReady": 0.45,
    "firestorm": 1.75, "maelstrom": 1.86, "aurora": 2.48, "magmaBurst": 1.65, "crystalBloom": 1.93,
    "blightBurn": 1.53, "lightsOut": 1.86, "lavaTide": 2.8, "whiteout": 2.9, "shadowHunt": 1.7, "redPen": 1.2,
}


# ---------------------------------------------------------------------------
# Ambience: wind with birdsong, seamless 24 s stereo loop
# ---------------------------------------------------------------------------
def synth_ambient(dur=24.0, seed=71):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    T = dur
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        X = np.fft.rfft(x)
        return np.fft.irfft(X * fn(freqs), n)

    # slow periodic wind gusts (integer cycles per loop)
    gust = 0.5 + 0.24 * np.sin(2 * np.pi * t / T) + 0.15 * np.sin(2 * np.pi * 3 * t / T + 1.1) \
           + 0.09 * np.sin(2 * np.pi * 5 * t / T + 2.3) + 0.05 * np.sin(2 * np.pi * 8 * t / T + 0.4)
    gust = np.clip(gust, 0.12, 1.0)
    for ch in range(2):
        w = rng.standard_normal(n)
        # warm wind body, gently rolling off above 1 kHz
        body = circ_filter(w, lambda f: (f / 110.0) / np.sqrt(1 + (f / 110.0) ** 2) *
                                        1.0 / np.sqrt(1 + (f / 650.0) ** 2) ** 2)
        body /= np.std(body) + 1e-9
        # soft mid rustle
        mid = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((f - 900.0) / 600.0) ** 2))
        mid /= np.std(mid) + 1e-9
        mid_mod = 0.3 + 0.3 * np.sin(2 * np.pi * 2 * t / T + ch * 1.7) + 0.15 * np.sin(2 * np.pi * 7 * t / T + ch * 0.6)
        # whistling resonance layer
        whis = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((f - 560.0) / 130.0) ** 2))
        whis /= np.std(whis) + 1e-9
        whis_mod = 0.22 + 0.22 * np.sin(2 * np.pi * 1 * t / T + ch * 2.1)
        out[:, ch] = 0.50 * body * gust + 0.055 * mid * mid_mod + 0.08 * whis * whis_mod

    # birdsong: chirps placed circularly
    def chirp(f0, f1, dur, pan, gain):
        ln = int(dur * SR)
        tt_ = tt(ln) / dur
        f = f0 + (f1 - f0) * tt_ ** 0.8 + 70 * np.sin(2 * np.pi * 26 * tt_ * dur)
        y = np.sin(2 * np.pi * np.cumsum(f) / SR)
        env = np.sin(np.pi * tt_) ** 1.1
        y = y * env * gain
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        return y * l, y * r

    bird_times = [0.7, 2.6, 4.2, 5.9, 7.5, 9.3, 10.9, 12.6, 14.2, 15.9, 17.6, 19.3, 20.9, 22.4]
    for bi, bt in enumerate(bird_times):
        pan = rng.uniform(-0.8, 0.8)
        base = rng.choice([2300, 2550, 2800, 3050, 3300, 3600]) * rng.uniform(0.95, 1.05)
        n_notes = int(rng.choice([2, 3, 3, 4, 5]))
        t_off = 0.0
        for k in range(n_notes):
            dur_c = rng.uniform(0.06, 0.14)
            if k % 2 == 0:
                f0, f1 = base * rng.uniform(0.9, 1.0), base * rng.uniform(1.12, 1.38)
            else:
                f0, f1 = base * rng.uniform(1.15, 1.32), base * rng.uniform(0.86, 0.98)
            gl = rng.uniform(0.12, 0.22)
            yl, yr = chirp(f0, f1, dur_c, pan, gl)
            st = int((bt + t_off) * SR)
            idx = (st + np.arange(len(yl))) % n
            np.add.at(out[:, 0], idx, yl)
            np.add.at(out[:, 1], idx, yr)
            t_off += dur_c + rng.uniform(0.03, 0.08)
            if t_off > 0.95:
                break

    # circular reverb, damped
    n_ir = int(0.9 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.28)
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 3500.0) ** 2)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    for k in range(0, n_ir, n):
        seg = ir[k:k + n]
        ir_wrap[:len(seg)] += seg
    for ch in range(2):
        wet = np.fft.irfft(np.fft.rfft(out[:, ch], n) * np.fft.rfft(ir_wrap, n), n)
        out[:, ch] += 0.16 * wet
    # gentle high-pass / DC removal, normalize peak
    for ch in range(2):
        out[:, ch] -= np.mean(out[:, ch])
    peak = np.max(np.abs(out)) + 1e-9
    out *= 10 ** (-6.0 / 20.0) / peak
    return out


def synth_ambient_caves(dur=24.0, seed=83):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    T = dur
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        return np.fft.irfft(np.fft.rfft(x) * fn(freqs), n)

    def add_circ(buf, sig, start, pan):
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        idx = (start + np.arange(len(sig))) % n
        np.add.at(buf[:, 0], idx, sig * l)
        np.add.at(buf[:, 1], idx, sig * r)

    # faint hum: low periodic tones with slow breathing
    for ch in range(2):
        hum = np.zeros(n)
        for f_target, amp, ph in [(55.0, 0.55, 0.0), (82.5, 0.24, 0.9), (110.0, 0.17, 2.1), (164.75, 0.07, 2.9)]:
            f = round(f_target * T) / T
            lfo = 0.72 + 0.2 * np.sin(2 * np.pi * (round(1 * T) / T) * t + ph + ch * 0.7) \
                + 0.08 * np.sin(2 * np.pi * (round(3 * T) / T) * t + ph * 1.7)
            hum += amp * np.sin(2 * np.pi * f * t + ph + ch * 0.45) * lfo
        out[:, ch] += 0.085 * hum

    # far water: soft band-passed noise with slow swells
    for ch in range(2):
        water = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 520.0)) ** 2) / (2 * 0.85 ** 2)))
        water /= np.std(water) + 1e-9
        trickle = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 1500.0)) ** 2) / (2 * 0.5 ** 2)))
        trickle /= np.std(trickle) + 1e-9
        swell = 0.52 + 0.22 * np.sin(2 * np.pi * (round(2 * T) / T) * t + ch * 1.3) \
            + 0.14 * np.sin(2 * np.pi * (round(5 * T) / T) * t + 0.6 + ch * 0.5) \
            + 0.08 * np.sin(2 * np.pi * (round(9 * T) / T) * t + 1.9 + ch * 0.9)
        out[:, ch] += 0.21 * water * swell + 0.035 * trickle * (0.5 + 0.3 * np.sin(2 * np.pi * (round(4 * T) / T) * t + ch * 2.0))

    # slow drips with wrapped echoes
    def drip(f_hi, f_lo, dur_d, gain):
        ln = max(16, int(dur_d * SR))
        td = tt(ln)
        u = td / dur_d
        f = f_lo + (f_hi - f_lo) * np.exp(-u * 4.5)
        y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-u * 5.2) * (1 - np.exp(-u * 90))
        y += 0.32 * np.sin(2 * np.pi * np.cumsum(f * 1.48) / SR) * np.exp(-u * 7.5) * (1 - np.exp(-u * 80))
        click = highpass(rng.standard_normal(ln), 1800) * np.exp(-u * 38) * (1 - np.exp(-u * 200))
        y += 0.14 * click
        return y * gain

    drip_times = [1.15, 3.6, 5.05, 7.8, 9.9, 12.7, 14.55, 17.2, 19.85, 21.9]
    echo_delays = [(0.21, 0.42, -0.55, 1900), (0.43, 0.24, 0.55, 1300), (0.67, 0.13, -0.3, 950), (0.93, 0.07, 0.3, 750)]
    for i, dt in enumerate(drip_times):
        f_hi = rng.uniform(1050, 1750)
        f_lo = rng.uniform(520, 820)
        d_dur = rng.uniform(0.055, 0.095)
        gain = rng.uniform(0.26, 0.46)
        pan = rng.uniform(-0.75, 0.75)
        st = int(dt * SR)
        d = drip(f_hi, f_lo, d_dur, gain)
        add_circ(out, d, st, pan)
        # tiny second droplet now and then
        if i % 3 == 1:
            d2 = drip(f_hi * 1.18, f_lo * 1.12, d_dur * 0.7, gain * 0.4)
            add_circ(out, d2, st + int(0.075 * SR), -pan)
        for delay, g, epan, damp in echo_delays:
            e = lowpass(d, damp) * g
            add_circ(out, e, st + int(delay * SR), epan)

    # circular cave reverb
    n_ir = int(2.2 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.62) * (1 - np.exp(-ti / 0.008))
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 2800.0) ** 2)
    spec_ir[fr_ir < 130] *= (fr_ir[fr_ir < 130] / 130.0)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    for k in range(0, n_ir, n):
        seg = ir[k:k + n]
        ir_wrap[:len(seg)] += seg
    ir_fft = np.fft.rfft(ir_wrap, n)
    for ch in range(2):
        wet = np.fft.irfft(np.fft.rfft(out[:, ch], n) * ir_fft * (1.0 + 0.06 * (ch * 2 - 1)), n)
        out[:, ch] += 0.24 * wet
    for ch in range(2):
        out[:, ch] -= np.mean(out[:, ch])
    peak = np.max(np.abs(out)) + 1e-9
    out *= 0.5 / peak
    return out


def synth_ambient_ember(dur=24.0, seed=97):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    T = dur
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        return np.fft.irfft(np.fft.rfft(x) * fn(freqs), n)

    def add_circ(buf, sig, start, pan):
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        idx = (start + np.arange(len(sig))) % n
        np.add.at(buf[:, 0], idx, sig * l)
        np.add.at(buf[:, 1], idx, sig * r)

    # deep slow lava rumble: low band noise and breathing sub tones
    for ch in range(2):
        rum = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 42.0)) ** 2) / (2 * 0.75 ** 2)) /
                          (1.0 + (f / 95.0) ** 4))
        rum /= np.std(rum) + 1e-9
        swell = 0.58 + 0.22 * np.sin(2 * np.pi * (round(1 * T) / T) * t + ch * 0.8) \
            + 0.13 * np.sin(2 * np.pi * (round(2 * T) / T) * t + 1.7 + ch * 0.5) \
            + 0.07 * np.sin(2 * np.pi * (round(3 * T) / T) * t + 0.4 + ch * 1.2)
        out[:, ch] += 0.62 * rum * swell
        sub = np.zeros(n)
        for f_target, amp, ph in [(36.0, 0.5, 0.0), (48.0, 0.28, 1.1), (54.0, 0.14, 2.4), (72.0, 0.1, 0.6)]:
            f = round(f_target * T) / T
            breath = 0.65 + 0.23 * np.sin(2 * np.pi * (round(1 * T) / T) * t + ph + ch * 0.6) \
                + 0.1 * np.sin(2 * np.pi * (round(2 * T) / T) * t + ph * 1.3 + ch * 0.3)
            sub += amp * np.sin(2 * np.pi * f * t + ph + ch * 0.35) * breath
        out[:, ch] += 0.16 * sub

    # far wind in the crater: soft band-passed air with slow swells, no bright hiss
    for ch in range(2):
        wind = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 260.0)) ** 2) / (2 * 0.8 ** 2)))
        wind /= np.std(wind) + 1e-9
        gust = 0.45 + 0.3 * np.sin(2 * np.pi * (round(2 * T) / T) * t + ch * 1.1) \
            + 0.16 * np.sin(2 * np.pi * (round(5 * T) / T) * t + 0.7 + ch * 0.6) \
            + 0.07 * np.sin(2 * np.pi * (round(9 * T) / T) * t + 2.0 + ch * 0.4)
        out[:, ch] += 0.2 * wind * gust
        air = circ_filter(rng.standard_normal(n), lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 900.0)) ** 2) / (2 * 0.45 ** 2)))
        air /= np.std(air) + 1e-9
        out[:, ch] += 0.028 * air * (0.4 + 0.28 * np.sin(2 * np.pi * (round(3 * T) / T) * t + ch * 1.9 + 0.3))

    # sparse soft lava pops and crackles, placed circularly
    def pop(f_hi, f_lo, dur_p, gain):
        ln = max(16, int(dur_p * SR))
        u = tt(ln) / dur_p
        f = f_lo + (f_hi - f_lo) * np.exp(-u * 5.0)
        y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-u * 6.5) * (1 - np.exp(-u * 120))
        y += 0.3 * np.sin(2 * np.pi * np.cumsum(f * 1.5) / SR) * np.exp(-u * 9.0) * (1 - np.exp(-u * 90))
        return y * gain

    pop_times = [0.9, 2.2, 3.8, 5.1, 6.6, 8.4, 9.7, 11.3, 12.9, 14.1, 15.8, 17.0, 18.4, 19.9, 21.3, 22.8]
    for i, pt in enumerate(pop_times):
        f_hi = rng.uniform(180, 420)
        f_lo = rng.uniform(90, 160)
        p = pop(f_hi, f_lo, rng.uniform(0.06, 0.13), rng.uniform(0.12, 0.28))
        pan = rng.uniform(-0.7, 0.7)
        add_circ(out, p, int(pt * SR), pan)
        if i % 3 == 0:
            ln = max(16, int(0.018 * SR))
            b = bandpass(white(ln, rng), 700, 2400) * exp_env(ln, 0.005, 0.0006)
            add_circ(out, b * 0.16, int((pt + 0.04) * SR), -pan)
    for _ in range(34):
        ct = rng.uniform(0.0, T)
        ln = max(12, int(rng.uniform(0.004, 0.012) * SR))
        w = bandpass(rng.standard_normal(ln), rng.uniform(700, 1400), rng.uniform(2200, 3400)) * \
            np.exp(-np.linspace(0, 4, ln))
        add_circ(out, w * rng.uniform(0.04, 0.1), int(ct * SR), rng.uniform(-0.8, 0.8))

    # circular warm crater reverb
    n_ir = int(1.7 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.46) * (1 - np.exp(-ti / 0.008))
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 2300.0) ** 2)
    spec_ir[fr_ir < 120] *= (fr_ir[fr_ir < 120] / 120.0)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    for k in range(0, n_ir, n):
        seg = ir[k:k + n]
        ir_wrap[:len(seg)] += seg
    ir_fft = np.fft.rfft(ir_wrap, n)
    for ch in range(2):
        wet = np.fft.irfft(np.fft.rfft(out[:, ch], n) * ir_fft * (1.0 + 0.05 * (ch * 2 - 1)), n)
        out[:, ch] += 0.2 * wet
    for ch in range(2):
        out[:, ch] -= np.mean(out[:, ch])
    peak = np.max(np.abs(out)) + 1e-9
    out *= 0.5 / peak
    return out


def synth_ambient_frost(dur=24.0, seed=113):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    T = dur
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        return np.fft.irfft(np.fft.rfft(x) * fn(freqs), n)

    def add_circ(buf, sig, start, pan):
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        idx = (start + np.arange(len(sig))) % n
        np.add.at(buf[:, 0], idx, sig * l)
        np.add.at(buf[:, 1], idx, sig * r)

    def bump(center, width):
        d = ((t - center + T / 2) % T) - T / 2
        return np.exp(-(d ** 2) / (2 * width ** 2))

    # very soft high wind that comes and goes: two gated gusts per loop, no steady hiss
    gust1 = bump(4.6, 2.6)
    gust2 = bump(17.1, 2.9)
    env_base = np.clip(gust1 + 0.85 * gust2, 0.0, 1.0)
    for ch in range(2):
        env = np.clip(bump(4.6 + 0.5 * ch, 2.6) + 0.85 * bump(17.1 - 0.4 * ch, 2.9), 0.0, 1.0)
        env = env ** 1.8
        high = circ_filter(rng.standard_normal(n),
                           lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 2150.0)) ** 2) / (2 * 0.38 ** 2)))
        high /= np.std(high) + 1e-9
        peak_air = circ_filter(rng.standard_normal(n),
                               lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 3400.0)) ** 2) / (2 * 0.28 ** 2)))
        peak_air /= np.std(peak_air) + 1e-9
        mid = circ_filter(rng.standard_normal(n),
                          lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 900.0)) ** 2) / (2 * 0.55 ** 2)))
        mid /= np.std(mid) + 1e-9
        out[:, ch] += 0.50 * high * env + 0.16 * peak_air * (env ** 1.6) + 0.10 * mid * env

    # far flags: soft flapping bursts with a slow flap rate, distant and reverberant
    def flag(dur_f, rate, gain):
        ln = max(64, int(dur_f * SR))
        tf = tt(ln)
        u = tf / dur_f
        base = bandpass(rng.standard_normal(ln), 240, 1000)
        flap = 0.25 + 0.75 * np.abs(np.sin(np.pi * rate * tf + rng.uniform(0, 0.7))) ** 2.2
        env = np.sin(np.pi * u) ** 0.7 * np.exp(-u * 1.2)
        y = base * flap * env
        # a little cloth snap on each flap
        for k in range(int(rate * dur_f) + 1):
            st = int((k / max(rate, 1e-6) + 0.02) * SR)
            if st >= ln - 8:
                continue
            nl = min(ln - st, int(0.045 * SR))
            y[st:st + nl] += 0.55 * bandpass(rng.standard_normal(nl), 450, 1600) * \
                np.exp(-np.linspace(0, 5, nl))
        return y * gain

    for (ft, pan, dur_f, rate, gain) in [(2.8, -0.62, 1.35, 4.2, 0.32),
                                         (10.8, 0.58, 1.5, 4.8, 0.30),
                                         (19.3, -0.45, 1.25, 3.8, 0.26)]:
        fseg = flag(dur_f, rate, gain)
        add_circ(out, fseg, int(ft * SR), pan)
        add_circ(out, lowpass(fseg, 700) * 0.32, int((ft + 0.37) * SR), -pan)

    # rare far copper bell, two distant strikes
    def copper_bell(freq, dur_b):
        ln = int(dur_b * SR)
        tb = tt(ln)
        y = np.zeros(ln)
        for ratio, amp, dec in [(1.0, 1.0, 0.95), (2.0, 0.42, 0.7), (2.42, 0.34, 0.55),
                                (2.76, 0.28, 0.5), (4.07, 0.13, 0.32), (5.4, 0.08, 0.24)]:
            f = freq * ratio
            if f > SR * 0.42:
                continue
            y += amp * np.sin(2 * np.pi * f * tb + rng.uniform(0, 2 * np.pi)) * \
                np.exp(-tb / (dec * 1.5)) * (1 - np.exp(-tb / 0.006))
        y = lowpass(y, 2400)
        return y / (np.max(np.abs(y)) + 1e-9)

    b1 = copper_bell(freq_of("D4") * 0.997, 4.0)
    add_circ(out, b1 * 0.10, int(12.6 * SR), -0.58)
    b2 = copper_bell(freq_of("A3") * 1.004, 3.6)
    add_circ(out, b2 * 0.085, int(21.1 * SR), 0.52)

    # circular cold open-air reverb
    n_ir = int(2.2 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.56) * (1 - np.exp(-ti / 0.009))
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 3000.0) ** 2)
    spec_ir[fr_ir < 180] *= (fr_ir[fr_ir < 180] / 180.0)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    for k in range(0, n_ir, n):
        seg = ir[k:k + n]
        ir_wrap[:len(seg)] += seg
    ir_fft = np.fft.rfft(ir_wrap, n)
    for ch in range(2):
        wet = np.fft.irfft(np.fft.rfft(out[:, ch], n) * ir_fft * (1.0 + 0.05 * (ch * 2 - 1)), n)
        out[:, ch] += 0.22 * wet
    for ch in range(2):
        out[:, ch] -= np.mean(out[:, ch])
    peak = np.max(np.abs(out)) + 1e-9
    out *= 0.5 / peak
    return out


def synth_ambient_forest(dur=24.0, seed=127):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        return np.fft.irfft(np.fft.rfft(x) * fn(freqs), n)

    def add_circ(buf, sig, start, pan):
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        idx = (start + np.arange(len(sig))) % n
        np.add.at(buf[:, 0], idx, sig * l)
        np.add.at(buf[:, 1], idx, sig * r)

    def bump(center, width):
        d = ((t - center + dur / 2) % dur) - dur / 2
        return np.exp(-(d ** 2) / (2 * width ** 2))

    # soft night air: low and breathing, nothing up where hiss lives
    for ch in range(2):
        air = circ_filter(rng.standard_normal(n),
                          lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 260.0)) ** 2) / (2 * 0.8 ** 2))
                          / (1.0 + (f / 900.0) ** 4))
        air /= np.std(air) + 1e-9
        out[:, ch] += 0.045 * air * (0.55 + 0.45 * np.sin(2 * np.pi * (2 * t / dur) + 0.9 * ch))

    # leaves stirring in three short breaths
    for center, width, pan in [(3.4, 0.8, -0.4), (11.6, 1.1, 0.35), (19.8, 0.7, -0.1)]:
        swell = circ_filter(rng.standard_normal(n),
                            lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 1900.0)) ** 2) / (2 * 0.6 ** 2)))
        swell /= np.std(swell) + 1e-9
        g = swell * bump(center, width) ** 1.6 * 0.022
        out[:, 0] += g * math.sqrt((1 - pan) / 2)
        out[:, 1] += g * math.sqrt((1 + pan) / 2)
        for _ in range(int(110 * width)):
            ln = max(32, int(rng.uniform(0.008, 0.03) * SR))
            grain = bandpass(rng.standard_normal(ln), rng.uniform(900, 2200), rng.uniform(2800, 5200))
            grain *= np.sin(np.linspace(0, np.pi, ln)) ** 2 * rng.uniform(0.008, 0.035)
            add_circ(out, grain, int((center + rng.normal(0, width * 0.6)) * SR),
                     float(np.clip(pan + rng.uniform(-0.35, 0.35), -1, 1)))

    def hoot(length, f0, gain):
        ln = int(length * SR)
        tl = tt(ln)
        f = f0 * (1.0 + 0.04 * np.sin(np.pi * tl / length) - 0.05 * (tl / length) ** 3)
        y = sine(f, ln) + 0.16 * sine(f * 2, ln) + 0.04 * sine(f * 3, ln)
        y += 0.05 * bandpass(rng.standard_normal(ln), f0 * 0.8, f0 * 1.4)
        return y * np.sin(np.pi * tl / length) ** 0.8 * gain

    # a far owl: "hoo ... hu-hoooo"
    for at, length, f0, gain in [(7.2, 0.34, 392.0, 0.075), (7.95, 0.14, 370.0, 0.05),
                                 (8.17, 0.62, 392.0, 0.08)]:
        h = lowpass(hoot(length, f0, gain), 1400)
        add_circ(out, h, int(at * SR), -0.5)
        add_circ(out, h * 0.25, int((at + 0.43) * SR), 0.55)

    # crickets now and then
    def chirp(f0, pulses, gain):
        ln = int(pulses * 0.033 * SR)
        tl = tt(ln)
        gate = np.clip(np.sin(2 * np.pi * tl / 0.033), 0, 1) ** 1.5
        return np.sin(2 * np.pi * f0 * tl) * gate * np.sin(np.pi * np.linspace(0, 1, ln)) ** 0.3 * gain

    for start, count, f0, pan, gain in [(1.2, 4, 4350.0, 0.62, 0.012), (13.9, 6, 4350.0, 0.62, 0.010),
                                        (15.1, 3, 3900.0, -0.66, 0.008), (22.2, 3, 4350.0, 0.62, 0.009)]:
        for k in range(count):
            add_circ(out, chirp(f0 * rng.uniform(0.995, 1.005), 3, gain), int((start + k * 0.21) * SR), pan)

    # one distant wooden creak
    ln = int(1.1 * SR)
    creak = np.zeros(ln)
    at = 0.02
    gap = 0.075
    while at < 0.95:
        st = int(at * SR)
        gl = min(ln - st, int(0.09 * SR))
        tl = tt(gl)
        f = 390 + 110 * at
        creak[st:st + gl] += (np.sin(2 * np.pi * f * tl) + 0.5 * np.sin(2 * np.pi * f * 2.7 * tl)) * \
            np.exp(-tl / 0.022) * math.sin(math.pi * min(at / 0.95, 1.0)) * rng.uniform(0.6, 1.0)
        at += gap * rng.uniform(0.85, 1.15)
        gap = max(0.024, gap * (0.9 if at < 0.55 else 1.14))
    add_circ(out, lowpass(creak, 2400) * 0.14, int(17.0 * SR), 0.4)

    # circular woodland reverb
    n_ir = int(1.8 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.4) * (1 - np.exp(-ti / 0.009))
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 2600.0) ** 2)
    spec_ir[fr_ir < 180] *= (fr_ir[fr_ir < 180] / 180.0)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    ir_wrap[:n_ir] = ir
    ir_fft = np.fft.rfft(ir_wrap)
    for ch in range(2):
        out[:, ch] += 0.2 * np.fft.irfft(np.fft.rfft(out[:, ch]) * ir_fft, n)
        out[:, ch] -= np.mean(out[:, ch])
    out *= 0.5 / (np.max(np.abs(out)) + 1e-9)
    return out


def synth_ambient_archive(dur=24.0, seed=149):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = tt(n)
    out = np.zeros((n, 2))
    freqs = np.fft.rfftfreq(n, 1.0 / SR)

    def circ_filter(x, fn):
        return np.fft.irfft(np.fft.rfft(x) * fn(freqs), n)

    def add_circ(buf, sig, start, pan):
        l = math.sqrt((1 - pan) / 2)
        r = math.sqrt((1 + pan) / 2)
        idx = (start + np.arange(len(sig))) % n
        np.add.at(buf[:, 0], idx, sig * l)
        np.add.at(buf[:, 1], idx, sig * r)

    # the water pressing on the glass: low only, slowly swelling
    for ch in range(2):
        water = circ_filter(rng.standard_normal(n),
                            lambda f: np.exp(-((np.log2(np.maximum(f, 1.0) / 170.0)) ** 2) / (2 * 0.75 ** 2))
                            / (1.0 + (f / 500.0) ** 4))
        water /= np.std(water) + 1e-9
        out[:, ch] += 0.055 * water * (0.65 + 0.35 * np.sin(2 * np.pi * (3 * t / dur) + 1.7 * ch))

    # slow bubbles in little strings
    for start, count, pan, gain in [(1.8, 5, -0.55, 0.05), (8.9, 3, 0.6, 0.038), (15.4, 6, 0.15, 0.045),
                                    (21.7, 2, -0.3, 0.032)]:
        at = start
        for _ in range(count):
            b = lowpass(_bubble(rng.uniform(280, 620), rng.uniform(0.05, 0.1), rng, rise=0.45), 2000)
            add_circ(out, b * gain, int(at * SR), float(np.clip(pan + rng.uniform(-0.15, 0.15), -1, 1)))
            at += rng.uniform(0.22, 0.55)

    # a page turned now and then, inside the hall
    for at, pan, gain in [(5.6, 0.45, 0.07), (13.1, -0.4, 0.055), (19.4, 0.2, 0.048)]:
        swish = _paper(rng, 0.42, 900, 4200)
        swish *= np.linspace(0.35, 1.0, len(swish))
        add_circ(out, lowpass(swish, 3200) * gain * 0.7, int(at * SR), pan)
        flap = _paper(rng, 0.09, 500, 2600)
        add_circ(out, lowpass(flap, 2200) * gain, int((at + 0.45) * SR), pan)

    # one far whale-like call
    ln = int(4.2 * SR)
    tl = tt(ln)
    pitch = np.interp(tl, [0.0, 0.9, 2.0, 3.0, 4.2], [150.0, 214.0, 196.0, 232.0, 164.0])
    pitch = pitch * (1 + 0.012 * np.sin(2 * np.pi * 3.6 * tl) * np.clip((tl - 1.2) / 0.8, 0, 1))
    call = sine(pitch, ln) + 0.28 * sine(pitch * 2, ln) + 0.08 * sine(pitch * 3, ln)
    call = lowpass(call * np.sin(np.pi * tl / 4.2) ** 1.6, 900)
    add_circ(out, call * 0.05, int(9.8 * SR), -0.35)
    add_circ(out, call * 0.02, int(10.9 * SR), 0.6)

    n_ir = int(2.2 * SR)
    ti = tt(n_ir)
    ir = rng.standard_normal(n_ir) * np.exp(-ti / 0.55) * (1 - np.exp(-ti / 0.012))
    spec_ir = np.fft.rfft(ir)
    fr_ir = np.fft.rfftfreq(n_ir, 1.0 / SR)
    spec_ir *= 1.0 / np.sqrt(1.0 + (fr_ir / 1800.0) ** 2)
    spec_ir[fr_ir < 160] *= (fr_ir[fr_ir < 160] / 160.0)
    ir = np.fft.irfft(spec_ir, n_ir)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    ir_wrap = np.zeros(n)
    ir_wrap[:n_ir] = ir
    ir_fft = np.fft.rfft(ir_wrap)
    for ch in range(2):
        out[:, ch] += 0.3 * np.fft.irfft(np.fft.rfft(out[:, ch]) * ir_fft, n)
        out[:, ch] -= np.mean(out[:, ch])
    out *= 0.5 / (np.max(np.abs(out)) + 1e-9)
    return out


# ---------------------------------------------------------------------------
# Verification helpers
# ---------------------------------------------------------------------------
def db(x):
    return 20.0 * math.log10(max(float(x), 1e-12))


def verify_audio_file(path, loop=False, expected_dur=None, target_lufs=-16.0, is_stem_pair=False):
    x, sr = decode_audio(path)
    peak = float(np.max(np.abs(x)))
    rms = float(np.sqrt(np.mean(x ** 2)))
    dc = float(np.max(np.abs(np.mean(x, axis=0))))
    dur = len(x) / sr
    res = {
        "file": str(Path(path).relative_to(OUT)),
        "sr": sr, "channels": x.shape[1], "duration": round(dur, 4),
        "peak_dbfs": round(db(peak), 2), "rms_dbfs": round(db(rms), 2),
        "dc_offset": round(dc, 6), "size_kb": round(os.path.getsize(path) / 1024.0, 1),
    }
    if expected_dur is not None:
        res["dur_ok"] = abs(dur - expected_dur) <= 0.06
    if loop:
        diffs = np.abs(np.diff(x, axis=0))
        p999 = float(np.percentile(diffs, 99.9))
        seam = float(np.max(np.abs(x[0] - x[-1])))
        k = int(0.05 * sr)
        rms_head = float(np.sqrt(np.mean(x[:k] ** 2)))
        rms_tail = float(np.sqrt(np.mean(x[-k:] ** 2)))
        res["seam_jump"] = round(seam, 5)
        res["seam_vs_p999"] = round(seam / (p999 + 1e-9), 3)
        res["head_rms_dbfs"] = round(db(rms_head), 2)
        res["tail_rms_dbfs"] = round(db(rms_tail), 2)
        res["loop_ok"] = bool(seam <= max(p999 * 2.5, 0.02))
    # loudness via ffmpeg
    try:
        m = measure_loudnorm(path)
        res["lufs"] = round(float(m["input_i"]), 2)
        res["true_peak_db"] = round(float(m["input_tp"]), 2)
    except Exception as e:
        res["lufs"] = None
        res["lufs_error"] = str(e)[:120]
    res["clipping_ok"] = bool(peak <= 0.98 and (res.get("true_peak_db") is None or res["true_peak_db"] <= -0.1))
    res["dc_ok"] = bool(dc < 0.002)
    return res


def melody_events_from_theme(theme, bar_offset, beats_per_bar, bpm, tempo_us=None):
    sec_per_beat = (tempo_us / 1e6) if tempo_us is not None else 60.0 / bpm
    ev = []
    for bi, bar in enumerate(theme):
        for (b, d, p) in bar:
            ev.append((((bar_offset + bi) * beats_per_bar + b) * sec_per_beat,
                       d * sec_per_beat, m(p)))
    return ev


def verify_melody_presence(path, events, min_ratio=1.12):
    x, sr = decode_audio(path)
    mono = x.mean(axis=1)
    passed = 0
    total = 0
    fails = []
    nfft = 1 << 16
    freqs = np.fft.rfftfreq(nfft, 1.0 / sr)
    for (t0, dur, pitch) in events:
        f0 = 440.0 * 2 ** ((pitch - 69) / 12.0)
        ws = t0 + dur * 0.5
        wl = min(0.25, max(0.05, dur * 0.5))
        ws -= wl * 0.5
        i0 = int(ws * sr)
        i1 = min(len(mono), i0 + int(wl * sr))
        if i1 - i0 < 1024:
            continue
        seg = mono[i0:i1] * np.hanning(i1 - i0)
        spec = np.abs(np.fft.rfft(seg, n=nfft))

        def band_max(f, semis=0.32):
            lo = f * 2 ** (-semis / 12.0)
            hi = f * 2 ** (semis / 12.0)
            mask = (freqs >= lo) & (freqs <= hi)
            return float(np.max(spec[mask])) if np.any(mask) else 0.0

        e0 = band_max(f0)
        e_lo = band_max(f0 * 2 ** (-1 / 12.0))
        e_hi = band_max(f0 * 2 ** (1 / 12.0))
        ratio = e0 / (max(e_lo, e_hi) + 1e-9)
        reg = (freqs >= 150) & (freqs <= 1500)
        rel = e0 / (float(np.max(spec[reg])) + 1e-9)
        lo_i = int(f0 * 0.94 / sr * nfft)
        hi_i = int(f0 * 1.06 / sr * nfft)
        local_peak = float(freqs[lo_i + int(np.argmax(spec[lo_i:hi_i]))])
        cents = 1200 * math.log2(local_peak / f0)
        total += 1
        # present as a clean local peak, or clearly dominant over its semitone neighbours
        ok = (ratio >= 0.3 and rel >= 0.15) or ratio >= 2.0
        if ok:
            passed += 1
        else:
            fails.append({"t": round(t0, 2), "pitch": pitch, "ratio": round(ratio, 2),
                          "rel": round(rel, 3), "cents": round(cents, 1)})
    return {"passed": passed, "total": total, "fails": fails}


def render_spectrogram(path, out_png):
    out_png.parent.mkdir(parents=True, exist_ok=True)
    run([FFMPEG, "-y", "-v", "error", "-i", str(path), "-lavfi",
         "showspectrumpic=s=1200x420:legend=1:scale=log:color=intensity", str(out_png)])
    return out_png


# ---------------------------------------------------------------------------
# Main bake
# ---------------------------------------------------------------------------
MUSIC_EQ = {
    "title": "highpass=f=28,equalizer=f=140:t=q:w=0.8:g=1.2,equalizer=f=350:t=q:w=1.0:g=-1.2,treble=g=0.8:f=7000",
    "explore": "highpass=f=28,equalizer=f=180:t=q:w=0.8:g=0.8,equalizer=f=320:t=q:w=1.0:g=-0.8,equalizer=f=3200:t=q:w=0.8:g=1.0,treble=g=1.2:f=7500",
    "battle": "highpass=f=30,equalizer=f=90:t=q:w=0.8:g=2.0,equalizer=f=300:t=q:w=1.0:g=-1.5,equalizer=f=2500:t=q:w=0.8:g=1.5,treble=g=0.8:f=7000",
    "boss": "highpass=f=28,equalizer=f=80:t=q:w=0.8:g=1.8,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2800:t=q:w=0.8:g=1.2,treble=g=1.0:f=7500",
    "victory": "highpass=f=28,equalizer=f=150:t=q:w=0.8:g=1.0,equalizer=f=3200:t=q:w=0.8:g=1.0,treble=g=1.0:f=7500",
    "defeat": "highpass=f=30,equalizer=f=250:t=q:w=0.9:g=-1.0,treble=g=0.5:f=6500",
}
MUSIC_WET = {"title": 0.30, "explore": 0.24, "battle": 0.20, "boss": 0.24,
             "victory": 0.26, "defeat": 0.24}
CAVES_EQ = {
    "explore": "highpass=f=28,equalizer=f=160:t=q:w=0.8:g=0.9,equalizer=f=340:t=q:w=1.0:g=-1.4,equalizer=f=3200:t=q:w=0.8:g=0.7,treble=g=0.7:f=7500",
    "battle": "highpass=f=30,equalizer=f=90:t=q:w=0.8:g=2.0,equalizer=f=300:t=q:w=1.0:g=-1.5,equalizer=f=2500:t=q:w=0.8:g=0.9,treble=g=0.5:f=7000",
    "boss": "highpass=f=28,equalizer=f=80:t=q:w=0.8:g=2.2,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2600:t=q:w=0.8:g=0.9,treble=g=0.5:f=7000",
}
CAVES_WET = {"explore": 0.50, "battle": 0.34, "boss": 0.36}


def bake_caves_music(ir_path, manifest, verify):
    def prep_loop(song):
        return render_loop_wrapped(song, song.name)

    cave_set = manifest.setdefault("sets", {}).setdefault("caves", {})
    print("Rendering caves music...")

    song = build_caves_explore()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "caves_explore.ogg"
    info = loudnorm_limited_loop_to_ogg(wav, dst, ir_path, CAVES_EQ["explore"], CAVES_WET["explore"],
                                       loop_len=loop_len)
    cave_set["explore"] = {
        "files": ["music/caves_explore.ogg"], "bpm": 60, "beatsPerBar": 3, "bars": 20,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  caves_explore", info)
    verify["music"]["caves_explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["caves_explore"] = verify_melody_presence(
        dst,
        melody_events_from_theme(THEME_BM, 2, 3, 60, song.tempo_us)
        + melody_events_from_theme(THEME_BM, 12, 3, 60, song.tempo_us))

    s_base = _build_caves_battle_base()
    s_int = _build_caves_battle_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "caves_battle_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("caves battle stems have different loop lengths")
    dst_b = OUT / "music" / "caves_battle_base.ogg"
    dst_i = OUT / "music" / "caves_battle_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, CAVES_EQ["battle"],
                                CAVES_WET["battle"], loop_len)
    cave_set["battle"] = {
        "files": ["music/caves_battle_base.ogg", "music/caves_battle_intensity.ogg"],
        "bpm": 126, "beatsPerBar": 4, "bars": 32, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  caves_battle", info)
    verify["music"]["caves_battle_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["caves_battle_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "caves_battle_mix.wav")
    encode_ogg(CACHE / "caves_battle_mix.wav", CACHE / "caves_battle_mix.ogg")
    m = measure_loudnorm(CACHE / "caves_battle_mix.ogg")
    verify["stem_pairs"]["caves_battle"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                            "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(transpose_notes(FAST_BM, -12), 0, 4, 126, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(BATTLE_B_MELODY, -12), 8, 4, 126, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(FAST_BM, -12), 24, 4, 126, s_base.tempo_us))
    verify["melody"]["caves_battle"] = verify_melody_presence(dst_i, events)

    s_base = _build_caves_boss_base()
    s_int = _build_caves_boss_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "caves_boss_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("caves boss stems have different loop lengths")
    dst_b = OUT / "music" / "caves_boss_base.ogg"
    dst_i = OUT / "music" / "caves_boss_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, CAVES_EQ["boss"],
                                CAVES_WET["boss"], loop_len)
    cave_set["boss"] = {
        "files": ["music/caves_boss_base.ogg", "music/caves_boss_intensity.ogg"],
        "bpm": 132, "beatsPerBar": 4, "bars": 40, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  caves_boss", info)
    verify["music"]["caves_boss_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["caves_boss_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "caves_boss_mix.wav")
    encode_ogg(CACHE / "caves_boss_mix.wav", CACHE / "caves_boss_mix.ogg")
    m = measure_loudnorm(CACHE / "caves_boss_mix.ogg")
    verify["stem_pairs"]["caves_boss"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                          "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(transpose_notes(FAST_BM, -12), 0, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(FAST_BM, -12), 8, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(BATTLE_B_MELODY, -12), 16, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(FAST_BM, -12), 32, 4, 132, s_base.tempo_us))
    verify["melody"]["caves_boss"] = verify_melody_presence(dst_i, events)


def bake_caves_ambient(manifest, verify):
    print("  synthesising caves ambience...")
    y = synth_ambient_caves(24.0)
    wav_path = CACHE / "ambient_caves.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "caves.ogg"
    info = loudnorm_linear_to_ogg(wav_path, ogg_path, None, "anull", 0.0,
                                  target_lufs=-21.0, tp=-1.0, max_samples=len(y))
    cave_set = manifest.setdefault("sets", {}).setdefault("caves", {})
    cave_set["ambient"] = {
        "files": ["ambient/caves.ogg"], "loop": True, "duration": 24.0,
    }
    verify["ambient"]["caves"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    print("  caves ambient", info)


EMBER_EQ = {
    "explore": "highpass=f=28,equalizer=f=150:t=q:w=0.8:g=1.2,equalizer=f=340:t=q:w=1.0:g=-1.0,equalizer=f=2600:t=q:w=0.8:g=0.8,treble=g=-10.5:f=4200,lowpass=f=13000",
    "battle": "highpass=f=30,equalizer=f=100:t=q:w=0.8:g=2.0,equalizer=f=300:t=q:w=1.0:g=-1.4,equalizer=f=2200:t=q:w=0.8:g=0.8,treble=g=-4.5:f=5000,lowpass=f=14000",
    "boss": "highpass=f=28,equalizer=f=90:t=q:w=0.8:g=2.2,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2400:t=q:w=0.8:g=0.8,treble=g=-4.5:f=5000,lowpass=f=14000",
}
EMBER_WET = {"explore": 0.34, "battle": 0.24, "boss": 0.26}


def bake_ember_music(ir_path, manifest, verify):
    def prep_loop(song):
        return render_loop_wrapped(song, song.name)

    ember_set = manifest.setdefault("sets", {}).setdefault("ember", {})
    print("Rendering ember music...")

    song = build_ember_explore()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "ember_explore.ogg"
    info = loudnorm_limited_loop_to_ogg(wav, dst, ir_path, EMBER_EQ["explore"], EMBER_WET["explore"],
                                        loop_len=loop_len)
    ember_set["explore"] = {
        "files": ["music/ember_explore.ogg"], "bpm": 60, "beatsPerBar": 3, "bars": 20,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  ember_explore", info)
    verify["music"]["ember_explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["ember_explore"] = verify_melody_presence(
        dst,
        melody_events_from_theme(EMBER_THEME, 2, 3, 60, song.tempo_us)
        + melody_events_from_theme(EMBER_THEME, 12, 3, 60, song.tempo_us))

    s_base = _build_ember_battle_base()
    s_int = _build_ember_battle_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "ember_battle_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("ember battle stems have different loop lengths")
    dst_b = OUT / "music" / "ember_battle_base.ogg"
    dst_i = OUT / "music" / "ember_battle_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, EMBER_EQ["battle"],
                                EMBER_WET["battle"], loop_len)
    ember_set["battle"] = {
        "files": ["music/ember_battle_base.ogg", "music/ember_battle_intensity.ogg"],
        "bpm": 128, "beatsPerBar": 4, "bars": 32, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  ember_battle", info)
    verify["music"]["ember_battle_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["ember_battle_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "ember_battle_mix.wav")
    encode_ogg(CACHE / "ember_battle_mix.wav", CACHE / "ember_battle_mix.ogg")
    m = measure_loudnorm(CACHE / "ember_battle_mix.ogg")
    verify["stem_pairs"]["ember_battle"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                            "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(transpose_notes(EMBER_FAST, -12), 0, 4, 128, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(EMBER_B_MELODY, -12), 8, 4, 128, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(EMBER_FAST, -12), 24, 4, 128, s_base.tempo_us))
    verify["melody"]["ember_battle"] = verify_melody_presence(dst_i, events)

    s_base = _build_ember_boss_base()
    s_int = _build_ember_boss_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "ember_boss_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("ember boss stems have different loop lengths")
    dst_b = OUT / "music" / "ember_boss_base.ogg"
    dst_i = OUT / "music" / "ember_boss_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, EMBER_EQ["boss"],
                                EMBER_WET["boss"], loop_len)
    ember_set["boss"] = {
        "files": ["music/ember_boss_base.ogg", "music/ember_boss_intensity.ogg"],
        "bpm": 132, "beatsPerBar": 4, "bars": 40, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  ember_boss", info)
    verify["music"]["ember_boss_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["ember_boss_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "ember_boss_mix.wav")
    encode_ogg(CACHE / "ember_boss_mix.wav", CACHE / "ember_boss_mix.ogg")
    m = measure_loudnorm(CACHE / "ember_boss_mix.ogg")
    verify["stem_pairs"]["ember_boss"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                          "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(transpose_notes(EMBER_FAST, -12), 0, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(EMBER_FAST, -12), 8, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(EMBER_B_MELODY, -12), 16, 4, 132, s_base.tempo_us)
              + melody_events_from_theme(transpose_notes(EMBER_FAST, -12), 32, 4, 132, s_base.tempo_us))
    verify["melody"]["ember_boss"] = verify_melody_presence(dst_i, events)


def bake_ember_ambient(manifest, verify):
    print("  synthesising ember ambience...")
    y = synth_ambient_ember(24.0)
    wav_path = CACHE / "ambient_ember.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "ember.ogg"
    info = loudnorm_linear_to_ogg(wav_path, ogg_path, None, "anull", 0.0,
                                  target_lufs=-21.0, tp=-1.0, max_samples=len(y))
    ember_set = manifest.setdefault("sets", {}).setdefault("ember", {})
    ember_set["ambient"] = {"files": ["ambient/ember.ogg"], "loop": True, "duration": 24.0}
    verify["ambient"]["ember"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    print("  ember ambient", info)


FROST_EQ = {
    "explore": "highpass=f=28,equalizer=f=160:t=q:w=0.8:g=0.4,equalizer=f=360:t=q:w=1.0:g=-1.2,equalizer=f=3000:t=q:w=0.8:g=0.8,treble=g=0.8:f=7800,lowpass=f=15500",
    "battle": "highpass=f=30,equalizer=f=95:t=q:w=0.8:g=1.6,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2600:t=q:w=0.8:g=0.7,treble=g=0.4:f=7500,lowpass=f=15500",
    "boss": "highpass=f=28,equalizer=f=85:t=q:w=0.8:g=1.8,equalizer=f=300:t=q:w=1.0:g=-1.1,equalizer=f=2500:t=q:w=0.8:g=0.7,treble=g=0.4:f=7500,lowpass=f=15500",
}
FROST_WET = {"explore": 0.42, "battle": 0.28, "boss": 0.34}


def scale_loop_wav(path, gain_db):
    x, _ = read_wav_float(path)
    write_float_wav(x * (10 ** (gain_db / 20.0)), path)
    return path


def bake_frost_music(ir_path, manifest, verify):
    def prep_loop(song):
        return render_loop_wrapped(song, song.name)

    frost_set = manifest.setdefault("sets", {}).setdefault("frost", {})
    print("Rendering frost music...")

    song = build_frost_explore()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "frost_explore.ogg"
    info = loudnorm_limited_loop_to_ogg(wav, dst, ir_path, FROST_EQ["explore"], FROST_WET["explore"],
                                        loop_len=loop_len)
    frost_set["explore"] = {
        "files": ["music/frost_explore.ogg"], "bpm": 60, "beatsPerBar": 3, "bars": 20,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  frost_explore", info)
    verify["music"]["frost_explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["frost_explore"] = verify_melody_presence(
        dst,
        melody_events_from_theme(FROST_THEME, 2, 3, 60, song.tempo_us)
        + melody_events_from_theme(FROST_THEME, 12, 3, 60, song.tempo_us))

    s_base = _build_frost_battle_base()
    s_int = _build_frost_battle_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "frost_battle_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("frost battle stems have different loop lengths")
    scale_loop_wav(wav_b, 3.1)
    dst_b = OUT / "music" / "frost_battle_base.ogg"
    dst_i = OUT / "music" / "frost_battle_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, FROST_EQ["battle"],
                                FROST_WET["battle"], loop_len)
    frost_set["battle"] = {
        "files": ["music/frost_battle_base.ogg", "music/frost_battle_intensity.ogg"],
        "bpm": 128, "beatsPerBar": 4, "bars": 32, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  frost_battle", info)
    verify["music"]["frost_battle_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["frost_battle_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "frost_battle_mix.wav")
    encode_ogg(CACHE / "frost_battle_mix.wav", CACHE / "frost_battle_mix.ogg")
    m = measure_loudnorm(CACHE / "frost_battle_mix.ogg")
    verify["stem_pairs"]["frost_battle"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                            "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(FROST_FAST, 0, 4, 128, s_base.tempo_us)
              + melody_events_from_theme(FROST_B_MELODY, 8, 4, 128, s_base.tempo_us)
              + melody_events_from_theme(FROST_FAST, 24, 4, 128, s_base.tempo_us))
    verify["melody"]["frost_battle"] = verify_melody_presence(dst_i, events)

    s_base = _build_frost_boss_base()
    s_int = _build_frost_boss_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, loop_sec_i = render_loop_wrapped(s_int, "frost_boss_intensity")
    if loop_len_i != loop_len:
        raise RuntimeError("frost boss stems have different loop lengths")
    scale_loop_wav(wav_b, 4.7)
    dst_b = OUT / "music" / "frost_boss_base.ogg"
    dst_i = OUT / "music" / "frost_boss_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, FROST_EQ["boss"],
                                FROST_WET["boss"], loop_len)
    frost_set["boss"] = {
        "files": ["music/frost_boss_base.ogg", "music/frost_boss_intensity.ogg"],
        "bpm": 120, "beatsPerBar": 3, "bars": 48, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  frost_boss", info)
    verify["music"]["frost_boss_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["frost_boss_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "frost_boss_mix.wav")
    encode_ogg(CACHE / "frost_boss_mix.wav", CACHE / "frost_boss_mix.ogg")
    m = measure_loudnorm(CACHE / "frost_boss_mix.ogg")
    verify["stem_pairs"]["frost_boss"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                          "sum_tp": round(float(m["input_tp"]), 2)}
    events = (melody_events_from_theme(FROST_THEME, 0, 3, 120, s_base.tempo_us)
              + melody_events_from_theme(FROST_THEME, 8, 3, 120, s_base.tempo_us)
              + melody_events_from_theme(FROST_BOSS_B_MELODY, 16, 3, 120, s_base.tempo_us)
              + melody_events_from_theme(FROST_BOSS_B_MELODY, 24, 3, 120, s_base.tempo_us)
              + melody_events_from_theme(FROST_THEME, 32, 3, 120, s_base.tempo_us)
              + melody_events_from_theme(FROST_BOSS_CLIMAX, 40, 3, 120, s_base.tempo_us))
    verify["melody"]["frost_boss"] = verify_melody_presence(dst_i, events)


def bake_frost_ambient(manifest, verify):
    print("  synthesising frost ambience...")
    y = synth_ambient_frost(24.0)
    wav_path = CACHE / "ambient_frost.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "frost.ogg"
    info = loudnorm_linear_to_ogg(wav_path, ogg_path, None, "anull", 0.0,
                                  target_lufs=-21.0, tp=-1.0, max_samples=len(y))
    frost_set = manifest.setdefault("sets", {}).setdefault("frost", {})
    frost_set["ambient"] = {"files": ["ambient/frost.ogg"], "loop": True, "duration": 24.0}
    verify["ambient"]["frost"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    print("  frost ambient", info)


FOREST_EQ = {
    "explore": "highpass=f=30,equalizer=f=180:t=q:w=0.8:g=0.6,equalizer=f=380:t=q:w=1.0:g=-1.0,equalizer=f=2800:t=q:w=0.8:g=0.5,lowpass=f=13000",
    "battle": "highpass=f=32,equalizer=f=95:t=q:w=0.8:g=1.2,equalizer=f=320:t=q:w=1.0:g=-1.2,equalizer=f=2400:t=q:w=0.8:g=0.8,lowpass=f=14000",
    "boss": "highpass=f=30,equalizer=f=80:t=q:w=0.8:g=1.4,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2400:t=q:w=0.8:g=0.6,lowpass=f=13000",
}
FOREST_WET = {"explore": 0.34, "battle": 0.22, "boss": 0.34}
FOREST_SFX = ["shadeOpen", "hide", "eyesOpen", "ambush", "gaze", "briar", "howl", "moonFall"]


def _bake_forest_pair(cue, s_base, s_int, ir_path, frost_balance, manifest_entry, verify,
                      prefix="forest", eq=None, wet=None):
    """Master one stem pair; the base/intensity balance is trimmed to match the previous set's pair."""
    eq = eq or FOREST_EQ
    wet = wet or FOREST_WET
    wav_b, loop_len, loop_sec = render_loop_wrapped(s_base, s_base.name)
    wav_i, loop_len_i, _ = render_loop_wrapped(s_int, s_int.name)
    if loop_len_i != loop_len:
        raise RuntimeError(f"{prefix} {cue} stems have different loop lengths")
    lufs_b = float(measure_loudnorm(wav_b)["input_i"])
    lufs_i = float(measure_loudnorm(wav_i)["input_i"])
    trim = frost_balance - (lufs_b - lufs_i)
    scale_loop_wav(wav_b, trim)
    name = f"{prefix}_{cue}"
    dst_b = OUT / "music" / f"{name}_base.ogg"
    dst_i = OUT / "music" / f"{name}_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, eq[cue], wet[cue], loop_len)
    print(f"  {name}", info, f"base trim {trim:+.2f} dB")
    manifest_entry.update({
        "files": [f"music/{name}_base.ogg", f"music/{name}_intensity.ogg"],
        "bpm": s_base.bpm, "beatsPerBar": s_base.beats_per_bar, "bars": s_base.bars,
        "loop": True, "stems": True, "duration": round(loop_sec, 4),
    })
    verify["music"][f"{name}_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"][f"{name}_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    write_mix_wav(xb[:n] + xi[:n], CACHE / f"{name}_mix.wav")
    encode_ogg(CACHE / f"{name}_mix.wav", CACHE / f"{name}_mix.ogg")
    mm = measure_loudnorm(CACHE / f"{name}_mix.ogg")
    verify["stem_pairs"][name] = {"sum_lufs": round(float(mm["input_i"]), 2),
                                  "sum_tp": round(float(mm["input_tp"]), 2)}
    return dst_i


def bake_forest_music(ir_path, manifest, verify):
    forest_set = manifest.setdefault("sets", {}).setdefault("forest", {})
    print("Rendering forest music...")

    song = build_forest_explore()
    wav, loop_len, loop_sec = render_loop_wrapped(song, song.name)
    dst = OUT / "music" / "forest_explore.ogg"
    info = loudnorm_limited_loop_to_ogg(wav, dst, ir_path, FOREST_EQ["explore"], FOREST_WET["explore"],
                                        loop_len=loop_len)
    forest_set["explore"] = {
        "files": ["music/forest_explore.ogg"], "bpm": 72, "beatsPerBar": 3, "bars": 24,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  forest_explore", info)
    verify["music"]["forest_explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    low = transpose_notes(FOREST_THEME, -12)
    verify["melody"]["forest_explore"] = verify_melody_presence(
        dst, melody_events_from_theme(low, 2, 3, 72, song.tempo_us)
        + melody_events_from_theme(low, 14, 3, 72, song.tempo_us))

    s_base, s_int = _build_forest_battle_base(), _build_forest_battle_intensity()
    dst_i = _bake_forest_pair("battle", s_base, s_int, ir_path, 1.51,
                              forest_set.setdefault("battle", {}), verify)
    verify["melody"]["forest_battle"] = verify_melody_presence(
        dst_i, melody_events_from_theme(FOREST_FAST, 0, 4, 132, s_int.tempo_us)
        + melody_events_from_theme(FOREST_RUN, 8, 4, 132, s_int.tempo_us)
        + melody_events_from_theme(FOREST_FAST, 24, 4, 132, s_int.tempo_us))

    s_base, s_int = _build_forest_boss_base(), _build_forest_boss_intensity()
    dst_i = _bake_forest_pair("boss", s_base, s_int, ir_path, -0.84,
                              forest_set.setdefault("boss", {}), verify)
    events = []
    for bar in (4, 12, 20):
        events += melody_events_from_theme(FOREST_LULLABY, bar, 4, 80, s_int.tempo_us)
    verify["melody"]["forest_boss"] = verify_melody_presence(dst_i, events)


def bake_forest_ambient(manifest, verify):
    print("  synthesising forest ambience...")
    y = synth_ambient_forest(24.0)
    wav_path = CACHE / "ambient_forest.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "forest.ogg"
    info = loudnorm_linear_to_ogg(wav_path, ogg_path, None, "anull", 0.0,
                                  target_lufs=-21.0, tp=-1.0, max_samples=len(y))
    forest_set = manifest.setdefault("sets", {}).setdefault("forest", {})
    forest_set["ambient"] = {"files": ["ambient/forest.ogg"], "loop": True, "duration": 24.0}
    verify["ambient"]["forest"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    print("  forest ambient", info)


ARCHIVE_EQ = {
    "explore": "highpass=f=32,equalizer=f=320:t=q:w=1.0:g=-1.0,equalizer=f=3200:t=q:w=0.8:g=0.8,lowpass=f=14500",
    "battle": "highpass=f=34,equalizer=f=95:t=q:w=0.8:g=1.0,equalizer=f=320:t=q:w=1.0:g=-1.2,equalizer=f=2800:t=q:w=0.8:g=0.8,lowpass=f=15000",
    "boss": "highpass=f=30,equalizer=f=85:t=q:w=0.8:g=1.0,equalizer=f=300:t=q:w=1.0:g=-1.2,equalizer=f=2600:t=q:w=0.8:g=0.8,lowpass=f=14500",
    "ending": "highpass=f=32,equalizer=f=320:t=q:w=1.0:g=-1.0,equalizer=f=2800:t=q:w=0.8:g=0.6,lowpass=f=14000",
}
ARCHIVE_WET = {"explore": 0.36, "battle": 0.22, "boss": 0.32, "ending": 0.36}
ARCHIVE_SFX = ["wordWrite", "spellCast", "wordWipe", "strikeOut", "wordRead", "tideBell", "tideRise",
               "paperFold", "tabletStamp", "guardianAnswer"]
ENDING_SECONDS = 76.0


def bake_archive_music(ir_path, manifest, verify):
    archive_set = manifest.setdefault("sets", {}).setdefault("archive", {})
    print("Rendering archive music...")

    song = build_archive_explore()
    wav, loop_len, loop_sec = render_loop_wrapped(song, song.name)
    dst = OUT / "music" / "archive_explore.ogg"
    info = loudnorm_limited_loop_to_ogg(wav, dst, ir_path, ARCHIVE_EQ["explore"], ARCHIVE_WET["explore"],
                                        loop_len)
    archive_set["explore"] = {
        "files": ["music/archive_explore.ogg"], "bpm": 72, "beatsPerBar": 3, "bars": 24,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  archive_explore", info)
    verify["music"]["archive_explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["archive_explore"] = verify_melody_presence(
        dst, melody_events_from_theme(THEME_D, 2, 3, 72, song.tempo_us))

    s_base, s_int = _build_archive_battle_base(), _build_archive_battle_intensity()
    dst_i = _bake_forest_pair("battle", s_base, s_int, ir_path, 1.62,
                              archive_set.setdefault("battle", {}), verify,
                              prefix="archive", eq=ARCHIVE_EQ, wet=ARCHIVE_WET)
    verify["melody"]["archive_battle"] = verify_melody_presence(
        dst_i, melody_events_from_theme(FAST_D, 0, 4, 128, s_int.tempo_us)
        + melody_events_from_theme(ARCHIVE_B_MELODY, 8, 4, 128, s_int.tempo_us)
        + melody_events_from_theme(FAST_D, 24, 4, 128, s_int.tempo_us))

    s_base, s_int = _build_archive_boss_base(), _build_archive_boss_intensity()
    dst_i = _bake_forest_pair("boss", s_base, s_int, ir_path, -0.34,
                              archive_set.setdefault("boss", {}), verify,
                              prefix="archive", eq=ARCHIVE_EQ, wet=ARCHIVE_WET)
    events = []
    for bar in (0, 4, 12, 20):
        events += melody_events_from_theme(FOREST_LULLABY, bar, 4, 80, s_int.tempo_us)
    verify["melody"]["archive_boss"] = verify_melody_presence(dst_i, events)

    song = build_ending()
    midi = CACHE / "ending.mid"
    raw = CACHE / "ending_raw.wav"
    render_fluidsynth(song, midi, raw, passes=1, tail_beats=8)
    dst = OUT / "music" / "ending.ogg"
    info = loudnorm_linear_to_ogg(raw, dst, ir_path, ARCHIVE_EQ["ending"], ARCHIVE_WET["ending"],
                                  target_lufs=-18.0, max_samples=int(ENDING_SECONDS * SR),
                                  fade_out_sec=2.5)
    print("  ending", info)
    manifest["music"]["ending"] = {
        "files": ["music/ending.ogg"], "bpm": 72, "beatsPerBar": 4, "bars": 22,
        "loop": False, "duration": ENDING_SECONDS,
    }
    verify["music"]["ending"] = verify_audio_file(dst, expected_dur=ENDING_SECONDS, target_lufs=-18.0)
    verify["melody"]["ending"] = verify_melody_presence(
        dst, melody_events_from_theme(LULLABY_MAJOR, 2, 4, 72, song.tempo_us)
        + melody_events_from_theme(LULLABY_LAST_LINE, 12, 4, 72, song.tempo_us))


def bake_archive_ambient(manifest, verify):
    print("  synthesising archive ambience...")
    y = synth_ambient_archive(24.0)
    wav_path = CACHE / "ambient_archive.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "archive.ogg"
    info = loudnorm_linear_to_ogg(wav_path, ogg_path, None, "anull", 0.0, target_lufs=-21.0)
    archive_set = manifest.setdefault("sets", {}).setdefault("archive", {})
    archive_set["ambient"] = {"files": ["ambient/archive.ogg"], "loop": True, "duration": 24.0}
    verify["ambient"]["archive"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    print("  archive ambient", info)


def bake_music(ir_path, manifest, verify):
    def prep_loop(song):
        loop_wav, L, loop_sec = render_loop_wrapped(song, song.name)
        return loop_wav, L, loop_sec

    # title
    song = build_title()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "title.ogg"
    info = loudnorm_linear_to_ogg(wav, dst, ir_path, MUSIC_EQ["title"], MUSIC_WET["title"],
                                  loop_len=loop_len)
    manifest["music"]["title"] = {
        "files": ["music/title.ogg"], "bpm": 72, "beatsPerBar": 3, "bars": 16,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  title", info)
    verify["music"]["title"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["title"] = verify_melody_presence(
        dst, melody_events_from_theme(THEME_D, 0, 3, 72, song.tempo_us))

    # explore
    song = build_explore()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "explore.ogg"
    info = loudnorm_linear_to_ogg(wav, dst, ir_path, MUSIC_EQ["explore"], MUSIC_WET["explore"],
                                  loop_len=loop_len)
    manifest["music"]["explore"] = {
        "files": ["music/explore.ogg"], "bpm": 96, "beatsPerBar": 3, "bars": 32,
        "loop": True, "duration": round(loop_sec, 4),
    }
    print("  explore", info)
    verify["music"]["explore"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["explore"] = verify_melody_presence(
        dst, melody_events_from_theme(THEME_D, 0, 3, 96, song.tempo_us))

    # battle stems
    s_base = _build_battle_base()
    s_int = _build_battle_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, _ = render_loop_wrapped(s_int, "battle_intensity")
    dst_b = OUT / "music" / "battle_base.ogg"
    dst_i = OUT / "music" / "battle_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, MUSIC_EQ["battle"],
                                MUSIC_WET["battle"], loop_len)
    manifest["music"]["battle"] = {
        "files": ["music/battle_base.ogg", "music/battle_intensity.ogg"],
        "bpm": 138, "beatsPerBar": 4, "bars": 32, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  battle", info)
    verify["music"]["battle_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["battle_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    mix_path = CACHE / "battle_mix.ogg"
    write_mix_wav(mix, CACHE / "battle_mix.wav")
    encode_ogg(CACHE / "battle_mix.wav", mix_path)
    m = measure_loudnorm(mix_path)
    verify["stem_pairs"]["battle"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                      "sum_tp": round(float(m["input_tp"]), 2)}
    verify["melody"]["battle"] = verify_melody_presence(
        dst_i, melody_events_from_theme(FAST_BM, 0, 4, 138, s_base.tempo_us))

    # boss stems
    s_base = _build_boss_base()
    s_int = _build_boss_intensity()
    wav_b, loop_len, loop_sec = prep_loop(s_base)
    wav_i, loop_len_i, _ = render_loop_wrapped(s_int, "boss_intensity")
    dst_b = OUT / "music" / "boss_base.ogg"
    dst_i = OUT / "music" / "boss_intensity.ogg"
    info = loudnorm_pair_to_ogg(wav_b, wav_i, dst_b, dst_i, ir_path, MUSIC_EQ["boss"],
                                MUSIC_WET["boss"], loop_len)
    manifest["music"]["boss"] = {
        "files": ["music/boss_base.ogg", "music/boss_intensity.ogg"],
        "bpm": 150, "beatsPerBar": 4, "bars": 48, "loop": True, "stems": True,
        "duration": round(loop_sec, 4),
    }
    print("  boss", info)
    verify["music"]["boss_base"] = verify_audio_file(dst_b, loop=True, expected_dur=loop_sec)
    verify["music"]["boss_intensity"] = verify_audio_file(dst_i, loop=True, expected_dur=loop_sec)
    xb, _ = decode_audio(dst_b)
    xi, _ = decode_audio(dst_i)
    n = min(len(xb), len(xi))
    mix = xb[:n] + xi[:n]
    write_mix_wav(mix, CACHE / "boss_mix.wav")
    encode_ogg(CACHE / "boss_mix.wav", CACHE / "boss_mix.ogg")
    m = measure_loudnorm(CACHE / "boss_mix.ogg")
    verify["stem_pairs"]["boss"] = {"sum_lufs": round(float(m["input_i"]), 2),
                                    "sum_tp": round(float(m["input_tp"]), 2)}
    verify["melody"]["boss_minor"] = verify_melody_presence(
        dst_i, melody_events_from_theme(FAST_BM, 0, 4, 150, s_base.tempo_us))
    verify["melody"]["boss_major"] = verify_melody_presence(
        dst_i, melody_events_from_theme(FAST_D, 32, 4, 150, s_base.tempo_us))

    # victory fanfare (8s) + calm loop
    song = build_victory_fanfare()
    midi = CACHE / "victory_fanfare.mid"
    wav = CACHE / "victory_fanfare.wav"
    render_fluidsynth(song, midi, wav, passes=1, tail_beats=4, gain=0.5)
    wav_trim = CACHE / "victory_fanfare_trim.wav"
    trim_tail_wav(wav, wav_trim, 8.0)
    dst = OUT / "music" / "victory_fanfare.ogg"
    info = loudnorm_linear_to_ogg(wav_trim, dst, ir_path, MUSIC_EQ["victory"], MUSIC_WET["victory"],
                                  max_samples=int(8.0 * SR), fade_out_sec=0.25)
    manifest["music"]["victory"] = {
        "fanfare": "music/victory_fanfare.ogg",
        "files": ["music/victory_loop.ogg"],
        "bpm": 72, "beatsPerBar": 3, "bars": 8, "loop": True,
        "fanfareDuration": 8.0, "duration": 20.0,
    }
    print("  victory fanfare", info)
    verify["music"]["victory_fanfare"] = verify_audio_file(dst, loop=False, expected_dur=8.0)

    song = build_victory_loop()
    wav, loop_len, loop_sec = prep_loop(song)
    dst = OUT / "music" / "victory_loop.ogg"
    info = loudnorm_linear_to_ogg(wav, dst, ir_path, MUSIC_EQ["victory"], MUSIC_WET["victory"],
                                  loop_len=loop_len)
    print("  victory loop", info)
    verify["music"]["victory_loop"] = verify_audio_file(dst, loop=True, expected_dur=loop_sec)
    verify["melody"]["victory_loop"] = verify_melody_presence(
        dst, melody_events_from_theme(THEME_D, 0, 3, 72, song.tempo_us))

    # defeat
    song = build_defeat()
    midi = CACHE / "defeat.mid"
    wav = CACHE / "defeat.wav"
    render_fluidsynth(song, midi, wav, passes=1, tail_beats=4, gain=0.5)
    wav_trim = CACHE / "defeat_trim.wav"
    trim_tail_wav(wav, wav_trim, 6.0)
    dst = OUT / "music" / "defeat.ogg"
    info = loudnorm_linear_to_ogg(wav_trim, dst, ir_path, MUSIC_EQ["defeat"], MUSIC_WET["defeat"],
                                  max_samples=int(6.0 * SR), fade_out_sec=0.35)
    manifest["music"]["defeat"] = {
        "files": ["music/defeat.ogg"], "bpm": 60, "beatsPerBar": 3, "bars": 2,
        "loop": False, "duration": 6.0,
    }
    print("  defeat", info)
    verify["music"]["defeat"] = verify_audio_file(dst, loop=False, expected_dur=6.0)


def write_mix_wav(x, path):
    pcm = np.clip(x, -0.999, 0.999)
    raw = pcm.astype("<f4").tobytes()
    r = subprocess.run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", str(x.shape[1]),
                        "-i", "-", "-c:a", "pcm_f32le", str(path)], input=raw, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode()[-400:])
    return path


def bake_sfx(manifest, verify, only_names=None):
    print("  synthesising SFX...")
    if only_names is not None:
        unknown = [n for n in only_names if n not in SFX_FUNCS]
        if unknown:
            raise ValueError(f"unknown SFX names: {unknown}")
    for name, func in SFX_FUNCS.items():
        if only_names is not None and name not in only_names:
            continue
        nvar = SFX_VARIANTS[name]
        files = []
        for v in range(nvar):
            seed_val = sum((i + 1) * ord(ch) for i, ch in enumerate(name)) * 131 + v * 977 + 17
            rng = np.random.default_rng(seed_val)
            y = func(rng, v)
            wav_path = CACHE / f"sfx_{name}_{v}.wav"
            if name == "tameLoop":
                write_wav(wav_path, y, SR)
            else:
                write_wav(wav_path, y, SR)
            ogg_path = OUT / "sfx" / f"{name}_{v + 1}.ogg"
            run([FFMPEG, "-y", "-v", "error", "-i", str(wav_path), "-ac", "1",
                 "-c:a", "libvorbis", "-q:a", "5", "-ar", str(SR), str(ogg_path)])
            files.append(f"sfx/{name}_{v + 1}.ogg")
            if v == 0:
                verify["sfx"][name] = verify_audio_file(
                    ogg_path, loop=(name == "tameLoop"), expected_dur=SFX_DURATIONS.get(name))
        manifest["sfx"][name] = {"files": files, "loop": name == "tameLoop"}
        print(f"    {name}: {len(files)} variant(s)")


def bake_ambient(manifest, verify):
    print("  synthesising ambience...")
    y = synth_ambient(24.0)
    wav_path = CACHE / "ambient_meadow.wav"
    write_wav(wav_path, y, SR)
    ogg_path = OUT / "ambient" / "meadow.ogg"
    run([FFMPEG, "-y", "-v", "error", "-i", str(wav_path), "-c:a", "libvorbis", "-q:a", "5",
         "-ar", str(SR), str(ogg_path)])
    manifest["ambient"]["meadow"] = {"files": ["ambient/meadow.ogg"], "loop": True, "duration": 24.0}
    verify["ambient"]["meadow"] = verify_audio_file(ogg_path, loop=True, expected_dur=24.0)
    verify["ambient"]["meadow"]["lufs"] = verify["ambient"]["meadow"].get("lufs")


def make_spectrograms():
    spec_dir = CACHE / "spectrograms"
    spec_dir.mkdir(parents=True, exist_ok=True)
    targets = list((OUT / "music").glob("*.ogg")) + list((OUT / "ambient").glob("*.ogg"))
    targets += [OUT / "sfx" / f"{n}_1.ogg" for n in
                ("hit", "critHit", "hitHeavy", "abilityReady", "denied", "tutorialStep",
                 "gale", "bloom", "fireBurst", "waterBurst", "lightBurst", "bossRoar", "tameLoop", "solarFlare", "victory",
                 "crystalChime", "resonance", "rockfall",
                 "lavaHarden", "glassShatter", "lavaSurge", "kettleWhistle",
                 "freeze", "iceCrack", "iceLaunch", "iceShatter",
                 "sweep", "windSigh", "owlDive", "snowRoll",
                 *FOREST_SFX, *ARCHIVE_SFX)]
    for p in targets:
        if p.exists():
            render_spectrogram(p, spec_dir / (p.stem + ".png"))


def main():
    only_args = []
    only_sfx = None
    args = sys.argv[1:]
    partial = False
    if "--only" in args:
        partial = True
        raw = args[args.index("--only") + 1].strip()
        only_args = [raw] if raw.startswith("sfx:") else [a.strip() for a in raw.split(",") if a.strip()]
    groups = set()
    for raw_only in only_args:
        if raw_only.startswith("sfx:"):
            groups.add("sfx")
            only_sfx = [n.strip() for n in raw_only[4:].split(",") if n.strip()]
        elif raw_only == "sfx":
            groups.add("sfx")
        elif raw_only in ("music", "music:caves"):
            groups.add("music" if raw_only == "music" else "caves_music")
        elif raw_only in ("ambient", "ambient:caves"):
            groups.add("ambient" if raw_only == "ambient" else "caves_ambient")
        elif raw_only in ("caves", "caves:music", "caves:ambient", "caves:sfx"):
            if raw_only == "caves":
                groups.update(("caves_music", "caves_ambient", "sfx"))
                only_sfx = ["crystalChime", "resonance", "rockfall"]
            elif raw_only == "caves:music":
                groups.add("caves_music")
            elif raw_only == "caves:ambient":
                groups.add("caves_ambient")
            else:
                groups.add("sfx")
                only_sfx = ["crystalChime", "resonance", "rockfall"]
        elif raw_only in ("ember", "ember:music", "ember:ambient", "ember:sfx"):
            if raw_only == "ember":
                groups.update(("ember_music", "ember_ambient", "sfx"))
                only_sfx = ["lavaHarden", "glassShatter", "lavaSurge", "kettleWhistle"]
            elif raw_only == "ember:music":
                groups.add("ember_music")
            elif raw_only == "ember:ambient":
                groups.add("ember_ambient")
            else:
                groups.add("sfx")
                only_sfx = ["lavaHarden", "glassShatter", "lavaSurge", "kettleWhistle"]
        elif raw_only in ("frost", "frost:music", "frost:ambient", "frost:sfx"):
            frost_sfx = ["freeze", "iceCrack", "iceLaunch", "iceShatter",
                         "sweep", "windSigh", "owlDive", "snowRoll"]
            if raw_only == "frost":
                groups.update(("frost_music", "frost_ambient", "sfx"))
                only_sfx = frost_sfx
            elif raw_only == "frost:music":
                groups.add("frost_music")
            elif raw_only == "frost:ambient":
                groups.add("frost_ambient")
            else:
                groups.add("sfx")
                only_sfx = frost_sfx
        elif raw_only in ("forest", "forest:music", "forest:ambient", "forest:sfx"):
            part = raw_only.partition(":")[2]
            if part in ("", "music"):
                groups.add("forest_music")
            if part in ("", "ambient"):
                groups.add("forest_ambient")
            if part in ("", "sfx"):
                groups.add("sfx")
                only_sfx = FOREST_SFX
        elif raw_only in ("archive", "archive:music", "archive:ambient", "archive:sfx"):
            part = raw_only.partition(":")[2]
            if part in ("", "music"):
                groups.add("archive_music")
            if part in ("", "ambient"):
                groups.add("archive_ambient")
            if part in ("", "sfx"):
                groups.add("sfx")
                only_sfx = ARCHIVE_SFX
        else:
            raise SystemExit(f"unknown --only value: {raw_only}")
    if not partial:
        groups = {"music", "caves_music", "ember_music", "frost_music", "sfx",
                  "ambient", "caves_ambient", "ember_ambient", "frost_ambient",
                  "forest_music", "forest_ambient",
                  "archive_music", "archive_ambient"}
    CACHE.mkdir(parents=True, exist_ok=True)
    (OUT / "music").mkdir(parents=True, exist_ok=True)
    (OUT / "sfx").mkdir(parents=True, exist_ok=True)
    (OUT / "ambient").mkdir(parents=True, exist_ok=True)
    manifest = {"music": {}, "sfx": {}, "ambient": {}, "version": 1}
    verify = {"music": {}, "sfx": {}, "ambient": {}, "melody": {}, "stem_pairs": {}}

    ir_path = CACHE / "reverb_ir.wav"
    if "music" in groups or not ir_path.exists():
        make_reverb_ir(ir_path)
    cave_ir_path = CACHE / "cave_reverb_ir.wav"
    if "caves_music" in groups:
        make_reverb_ir(cave_ir_path, length=2.8, decay=0.72, predelay=0.028, seed=97)
    frost_ir_path = CACHE / "frost_reverb_ir.wav"
    if "frost_music" in groups or not frost_ir_path.exists():
        make_reverb_ir(frost_ir_path, length=2.2, decay=0.58, predelay=0.026, seed=113)

    forest_ir_path = CACHE / "forest_reverb_ir.wav"
    if "forest_music" in groups:
        make_reverb_ir(forest_ir_path, length=1.8, decay=0.46, predelay=0.022, seed=131)

    archive_ir_path = CACHE / "archive_reverb_ir.wav"
    if "archive_music" in groups:
        make_reverb_ir(archive_ir_path, length=2.0, decay=0.52, predelay=0.024, seed=151)

    if "music" in groups:
        print("Rendering music...")
        bake_music(ir_path, manifest, verify)
    if "caves_music" in groups:
        bake_caves_music(cave_ir_path, manifest, verify)
    if "ember_music" in groups:
        bake_ember_music(ir_path, manifest, verify)
    if "frost_music" in groups:
        bake_frost_music(frost_ir_path, manifest, verify)
    if "forest_music" in groups:
        bake_forest_music(forest_ir_path, manifest, verify)
    if "archive_music" in groups:
        bake_archive_music(archive_ir_path, manifest, verify)
    if "sfx" in groups:
        bake_sfx(manifest, verify, only_sfx)
    if "ambient" in groups:
        bake_ambient(manifest, verify)
    if "caves_ambient" in groups:
        bake_caves_ambient(manifest, verify)
    if "ember_ambient" in groups:
        bake_ember_ambient(manifest, verify)
    if "frost_ambient" in groups:
        bake_frost_ambient(manifest, verify)

    if "forest_ambient" in groups:
        bake_forest_ambient(manifest, verify)

    if "archive_ambient" in groups:
        bake_archive_ambient(manifest, verify)

    # merge manifest pieces if partial run
    manifest_path = OUT / "manifest.json"
    if partial and manifest_path.exists():
        old = json.loads(manifest_path.read_text())
        for k in ("music", "sfx", "ambient"):
            old.setdefault(k, {}).update(manifest.get(k, {}))
        if manifest.get("sets"):
            old_sets = old.setdefault("sets", {})
            for sname, sentries in manifest["sets"].items():
                old_sets.setdefault(sname, {}).update(sentries)
        ordered = {}
        for k in ("music", "sfx", "ambient", "sets", "version"):
            if k in old:
                ordered[k] = old[k]
        for k, v in old.items():
            if k not in ordered:
                ordered[k] = v
        manifest = ordered
    manifest_path.write_text(json.dumps(manifest, indent=2))

    verify_path = CACHE / "verify.json"
    if partial and verify_path.exists():
        oldv = json.loads(verify_path.read_text())
        for k in ("music", "sfx", "ambient", "melody", "stem_pairs"):
            oldv.setdefault(k, {}).update(verify.get(k, {}))
        verify = oldv
    verify_path.write_text(json.dumps(verify, indent=2))

    if not partial:
        make_spectrograms()

    # summary
    total_bytes = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"Total public/audio size: {total_bytes / 1e6:.2f} MB (manifest + audio)")
    problems = []
    for cat in ("music", "sfx", "ambient"):
        for k, r in verify[cat].items():
            if not r.get("clipping_ok", True):
                problems.append(f"{cat}/{k}: clipping peak={r['peak_dbfs']} tp={r.get('true_peak_db')}")
            if not r.get("dc_ok", True):
                problems.append(f"{cat}/{k}: DC offset {r['dc_offset']}")
            if r.get("dur_ok") is False:
                problems.append(f"{cat}/{k}: duration {r['duration']} expected")
            if r.get("loop_ok") is False:
                problems.append(f"{cat}/{k}: loop seam ratio {r.get('seam_vs_p999')}")
    for k, r in verify["melody"].items():
        if r["passed"] < r["total"] * 0.8:
            problems.append(f"melody/{k}: only {r['passed']}/{r['total']} notes verified")
    for k, r in verify["music"].items():
        if r.get("lufs") is not None and not r["file"].endswith(("_base.ogg", "_intensity.ogg", "ending.ogg")):
            if abs(r["lufs"] - (-16.0)) > 1.0:
                problems.append(f"music/{k}: LUFS {r['lufs']} (target -16)")
    for k, r in verify["stem_pairs"].items():
        if abs(r["sum_lufs"] - (-16.0)) > 1.0:
            problems.append(f"stem pair {k}: sum LUFS {r['sum_lufs']}")
    for new_k, old_k in (("caves_battle", "battle"), ("caves_boss", "boss"),
                         ("ember_battle", "caves_battle"), ("ember_boss", "caves_boss"),
                         ("frost_battle", "ember_battle"), ("frost_boss", "ember_boss")):
        if new_k in verify["stem_pairs"] and old_k in verify["stem_pairs"]:
            diff = verify["stem_pairs"][new_k]["sum_lufs"] - verify["stem_pairs"][old_k]["sum_lufs"]
            if abs(diff) > 1.0:
                problems.append(f"stem pair {new_k}: {diff:+.2f} LU vs {old_k}")
    for new_k, old_k in (("ember_explore", "caves_explore"),
                         ("ember_battle_base", "caves_battle_base"),
                         ("ember_battle_intensity", "caves_battle_intensity"),
                         ("ember_boss_base", "caves_boss_base"),
                         ("ember_boss_intensity", "caves_boss_intensity")):
        if new_k in verify["music"] and old_k in verify["music"]:
            a = verify["music"][new_k].get("lufs")
            b = verify["music"][old_k].get("lufs")
            if a is not None and b is not None and abs(a - b) > 1.0:
                problems.append(f"ember track {new_k}: {a - b:+.2f} LU vs {old_k}")
    for new_k, old_k in (("frost_explore", "ember_explore"),
                         ("frost_battle_base", "ember_battle_base"),
                         ("frost_battle_intensity", "ember_battle_intensity"),
                         ("frost_boss_base", "ember_boss_base"),
                         ("frost_boss_intensity", "ember_boss_intensity")):
        if new_k in verify["music"] and old_k in verify["music"]:
            a = verify["music"][new_k].get("lufs")
            b = verify["music"][old_k].get("lufs")
            if a is not None and b is not None and abs(a - b) > 1.0:
                problems.append(f"frost track {new_k}: {a - b:+.2f} LU vs {old_k}")
    for new_k, old_k in (("forest_explore", "frost_explore"),
                         ("forest_battle_base", "frost_battle_base"),
                         ("forest_battle_intensity", "frost_battle_intensity"),
                         ("forest_boss_base", "frost_boss_base"),
                         ("forest_boss_intensity", "frost_boss_intensity")):
        if new_k in verify["music"] and old_k in verify["music"]:
            a = verify["music"][new_k].get("lufs")
            b = verify["music"][old_k].get("lufs")
            if a is not None and b is not None and abs(a - b) > 1.0:
                problems.append(f"forest track {new_k}: {a - b:+.2f} LU vs {old_k}")
    for new_k, old_k in (("forest_battle", "frost_battle"), ("forest_boss", "frost_boss")):
        if new_k in verify["stem_pairs"] and old_k in verify["stem_pairs"]:
            diff = verify["stem_pairs"][new_k]["sum_lufs"] - verify["stem_pairs"][old_k]["sum_lufs"]
            if abs(diff) > 1.0:
                problems.append(f"stem pair {new_k}: {diff:+.2f} LU vs {old_k}")
    for cue in ("explore", "battle_base", "battle_intensity", "boss_base", "boss_intensity"):
        a = verify["music"].get(f"archive_{cue}", {}).get("lufs")
        b = verify["music"].get(f"forest_{cue}", {}).get("lufs")
        if a is not None and b is not None and abs(a - b) > 1.0:
            problems.append(f"archive track {cue}: {a - b:+.2f} LU vs forest")
    for cue in ("battle", "boss"):
        a = verify["stem_pairs"].get(f"archive_{cue}")
        b = verify["stem_pairs"].get(f"forest_{cue}")
        if a and b and abs(a["sum_lufs"] - b["sum_lufs"]) > 1.0:
            problems.append(f"stem pair archive_{cue}: {a['sum_lufs'] - b['sum_lufs']:+.2f} LU vs forest")
    end = verify["music"].get("ending", {}).get("lufs")
    if end is not None and abs(end - (-18.0)) > 1.0:
        problems.append(f"music/ending: LUFS {end} (target -18)")
    a = verify["ambient"].get("archive", {}).get("lufs")
    b = verify["ambient"].get("forest", {}).get("lufs")
    if a is not None and b is not None and abs(a - b) > 1.0:
        problems.append(f"ambient/archive: {a - b:+.2f} LU vs forest")
    amb = verify["ambient"]
    if "forest" in amb and "frost" in amb:
        diff = amb["forest"]["lufs"] - amb["frost"]["lufs"]
        if abs(diff) > 1.0:
            problems.append(f"ambient/forest: {diff:+.2f} LU vs frost")
    if "frost" in amb and amb["frost"].get("lufs") is not None:
        if abs(amb["frost"]["lufs"] - (-21.0)) > 1.0:
            problems.append(f"ambient/frost: LUFS {amb['frost']['lufs']} (target -21)")
        for old_k in ("meadow", "caves", "ember"):
            if old_k in amb and amb[old_k].get("lufs") is not None:
                diff = amb["frost"]["lufs"] - amb[old_k]["lufs"]
                if abs(diff) > 1.0:
                    problems.append(f"ambient/frost: {diff:+.2f} LU vs {old_k}")
    if "ember" in amb and amb["ember"].get("lufs") is not None:
        if abs(amb["ember"]["lufs"] - (-21.0)) > 1.0:
            problems.append(f"ambient/ember: LUFS {amb['ember']['lufs']} (target -21)")
        for old_k in ("meadow", "caves"):
            if old_k in amb and amb[old_k].get("lufs") is not None:
                diff = amb["ember"]["lufs"] - amb[old_k]["lufs"]
                if abs(diff) > 1.0:
                    problems.append(f"ambient/ember: {diff:+.2f} LU vs {old_k}")
    if "caves" in amb and amb["caves"].get("lufs") is not None:
        if abs(amb["caves"]["lufs"] - (-21.0)) > 1.0:
            problems.append(f"ambient/caves: LUFS {amb['caves']['lufs']} (target -21)")
        if "meadow" in amb and amb["meadow"].get("lufs") is not None:
            diff = amb["caves"]["lufs"] - amb["meadow"]["lufs"]
            if abs(diff) > 1.0:
                problems.append(f"ambient/caves: {diff:+.2f} LU vs meadow")
    if problems:
        print("VERIFY PROBLEMS:")
        for p in problems:
            print("  -", p)
    else:
        print("Verification: all checks passed.")


if __name__ == "__main__":
    main()
