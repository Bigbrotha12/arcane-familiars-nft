#!/usr/bin/env python3
"""
Assemble a horizontal spritesheet from animation frames.

Usage:
    assemble-spritesheet.py --input INPUT_DIR --output OUTPUT.png [--frame-size 64]
                            [--frames 10] [--loop] [--src-fps 24] [--fps 12]
                            [--anchor bottom] [--subject-height 54]
                            [--colors 24] [--palette-from REF.png]
                            [--pin-colors ff3b1f,ffd23f] [--outline 1a1030]
                            [--alpha-threshold 128] [--despeckle 4]
                            [--key-color 00ff00 --key-mode dominance
                             --key-tolerance 40 --key-softness 30]
                            [--layout-with DIR ...] [--flop-cells 1,4]
                            [--left] [--meta]

    Grid sheet input (one sheet image, e.g. from an image model):
    assemble-spritesheet.py --input SHEET.png --grid 3x2 --output OUTPUT.png
                            [--grid-assign lines|centroid] [--grid-inset 4]
                            [--cell-align global|per-cell] [--edge-clean 0.25]
                            [--frames 6] [--colors 24] [--despeckle 4]
                            [--flop-cells 2,5]

Pipeline (all frames of one animation are treated as ONE unit):
1. Grid slice (optional): --input SHEET.png --grid COLSxROWS cuts COLS*ROWS
   equal cells in row-major order, each trimmed by --grid-inset px per edge to
   drop grid lines and bleed from neighbouring cells. Image models draw frames
   across cell edges, so --grid-assign centroid instead keys the whole sheet
   once, labels components (alpha > --bbox-threshold, 8-connected), gives each
   cell the components whose centroid lies in it, and crops each frame from the
   full sheet around only its own components: a jaw or tail over a grid line
   stays whole and the crop may overhang its nominal cell. Components under
   max(64 px, 0.1% of a cell) are noise and dropped; a cell left with nothing is
   an error, and a component wider or taller than 1.6 cells warns that two
   frames may be fused. --grid-inset and --edge-clean do not apply.
2. Optional chroma key (frames rendered on a flat background, no alpha).
   --key-mode dominance suits pure primary/secondary keys (00ff00, ff00ff,
   00ffff); distance suits any key colour.
3. Optional grid edge clean (--edge-clean, default 0.25 with --grid). Image
   models do not respect cell boundaries, so a neighbour's tail or body can
   bleed into a cell's edges. At full source resolution, before any crop or
   downscale, opaque components (alpha > --bbox-threshold, 8-connected) that
   touch a cell edge and are smaller than RATIO * the cell's largest component
   are cleared. Components that do not touch an edge (e.g. a detached hit-spark
   VFX) are always kept. --edge-clean 0 disables it; --grid-assign centroid
   ignores it, because frames are built from components rather than cell edges.
4. Optional even temporal resample to N frames. With --loop the last source
   frame is assumed to equal the first, so it is excluded (no seam stutter).
   With --frames 0 and --fps below --src-fps, N follows the source duration so
   a 2 s loop stays 2 s at the lower rate. --grid input has no known source
   rate, so duration logic is skipped there.
   Then --flop-cells mirrors chosen frames horizontally (1-based indices into
   the post-resample list, so they match the final sheet width), for image
   models that draw one cell facing the wrong way.
5. ONE crop box, ONE scale and ONE offset for every frame, so a sprite keeps a
   stable size and ground line across the sheet. --cell-align per-cell instead
   gives every cell its own crop box while still sharing the scale (taken from
   the largest cell) and the bottom-centre placement, because image models do
   not put the subject in the same spot in every cell. --subject-height pins the
   reference height (union box, or largest cell box) to H px so one creature
   keeps the same on-screen size across animations. --layout-with DIR (union
   layout only, repeatable) adds frames that contribute to the union box
   without being written, so two animations of one creature rendered from the
   same pinned reference share one scale and one placement. The box and scale
   used are always printed ("Layout box: (x0, y0, x1, y1) scale S ...").
6. Area (box) downscale -> optional binary alpha -> optional despeckle ->
   optional shared palette (one palette for the whole sheet, so colours don't
   flicker between frames), optionally seeded from a reference image and pinned
   colours -> optional 1 px outer outline.
7. Optional `--left` writes `<output-stem>_left.png`: every assembled frame is
   mirrored horizontally in place, so frame order and playback stay identical.
"""

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

try:
    from scipy import ndimage as _ndimage
except ImportError:
    _ndimage = None


def load_frames(input_dir: str) -> list[Image.Image]:
    files = sorted(Path(input_dir).glob("*.png"))
    if not files:
        sys.exit(f"Error: No PNG files found in {input_dir}")
    return [Image.open(f).convert("RGBA") for f in files]


def parse_grid(spec: str) -> tuple[int, int]:
    try:
        cols, rows = (int(v) for v in spec.lower().split("x"))
    except ValueError:
        sys.exit(f"Error: --grid must be COLSxROWS (e.g. 3x2), got {spec!r}")
    if cols < 1 or rows < 1:
        sys.exit(f"Error: --grid needs positive COLS and ROWS, got {spec!r}")
    return cols, rows


def slice_grid(path: str, cols: int, rows: int, inset: int) -> list[Image.Image]:
    """Cut a sheet image into cols*rows equal cells, row-major, trimmed by inset."""
    sheet = Image.open(path).convert("RGBA")
    cw, ch = sheet.width // cols, sheet.height // rows
    if sheet.width % cols or sheet.height % rows:
        print(f"Warning: sheet {sheet.width}x{sheet.height} is not divisible by {cols}x{rows}; "
              f"trailing pixels are ignored", file=sys.stderr)
    if cw - 2 * inset < 1 or ch - 2 * inset < 1:
        sys.exit(f"Error: --grid-inset {inset} leaves no pixels in {cw}x{ch} cells")
    return [sheet.crop((c * cw + inset, r * ch + inset, (c + 1) * cw - inset, (r + 1) * ch - inset))
            for r in range(rows) for c in range(cols)]


def parse_hex(spec: str) -> tuple[int, int, int]:
    s = spec.strip().lstrip("#")
    if len(s) != 6:
        sys.exit(f"Error: colour must be 6 hex digits (e.g. 00ff00), got {spec!r}")
    try:
        return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        sys.exit(f"Error: colour must be 6 hex digits (e.g. 00ff00), got {spec!r}")


def parse_hex_list(spec: str | None) -> list[tuple[int, int, int]]:
    if not spec:
        return []
    return [parse_hex(item) for item in spec.split(",") if item.strip()]


def chroma_key(img: Image.Image, key: tuple[int, int, int], tol: float, soft: float,
               mode: str = "distance") -> Image.Image:
    """Make pixels near `key` transparent and remove key-colour spill on edges."""
    arr = np.asarray(img).astype(np.float32)
    rgb = arr[..., :3]
    if mode == "dominance":
        # Pure keys only: the key's 0/255 channel roles pick the per-pixel score.
        high = [i for i, c in enumerate(key) if c == 255]
        low = [i for i, c in enumerate(key) if c == 0]
        score = rgb[..., high].min(axis=-1) - rgb[..., low].max(axis=-1)
        alpha = np.clip((tol - score) / max(soft, 1e-6), 0.0, 1.0)
    else:
        dist = np.linalg.norm(rgb - np.array(key, np.float32), axis=-1)
        alpha = np.clip((dist - tol) / max(soft, 1e-6), 0.0, 1.0)
    edge = alpha < 1.0
    if mode == "dominance":
        cap = rgb[..., low].max(axis=-1)
        for c in high:
            rgb[..., c] = np.where(edge, np.minimum(rgb[..., c], cap), rgb[..., c])
    else:
        # Despill: limit the key's dominant channel to the max of the other two.
        k = int(np.argmax(key))
        others = [c for c in range(3) if c != k]
        cap = np.maximum(rgb[..., others[0]], rgb[..., others[1]])
        rgb[..., k] = np.where(edge, np.minimum(rgb[..., k], cap), rgb[..., k])
    arr[..., :3] = rgb
    arr[..., 3] = np.minimum(arr[..., 3], alpha * 255.0)
    return Image.fromarray(arr.clip(0, 255).astype(np.uint8), "RGBA")


def resample(frames: list, n: int, loop: bool) -> list:
    if n <= 0 or n >= len(frames):
        return frames
    total = len(frames) - 1 if loop else len(frames)  # loop: last ~= first
    if loop:
        idx = np.floor(np.arange(n) * total / n).astype(int)
    else:
        idx = np.round(np.linspace(0, total - 1, n)).astype(int)
    return [frames[i] for i in idx]


def parse_cell_indices(spec: str) -> list[int]:
    """Parse 1-based frame indices ("1,4") into a sorted, de-duplicated list."""
    out = []
    for item in spec.split(","):
        item = item.strip()
        if not item:
            continue
        try:
            i = int(item)
        except ValueError:
            sys.exit(f"Error: --flop-cells takes comma-separated 1-based frame indices "
                     f"(e.g. 1,4), got {item!r}")
        if i < 1:
            sys.exit(f"Error: --flop-cells indices are 1-based and must be >= 1, got {i}")
        out.append(i)
    if not out:
        sys.exit(f"Error: --flop-cells needs at least one frame index, got {spec!r}")
    return sorted(set(out))


def flop_cells(frames: list[Image.Image], indices: list[int]) -> list[Image.Image]:
    """Mirror the given 1-based frames horizontally; returns a new list."""
    n = len(frames)
    bad = [i for i in indices if i > n]
    if bad:
        sys.exit(f"Error: --flop-cells index {', '.join(map(str, bad))} out of range: "
                 f"the sheet has {n} frame(s) after resampling")
    out = list(frames)
    for i in indices:
        out[i - 1] = out[i - 1].transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return out


def flop_each_frame(frames: list[Image.Image]) -> list[Image.Image]:
    """Mirror every frame horizontally in place, preserving frame order."""
    return [f.transpose(Image.Transpose.FLIP_LEFT_RIGHT) for f in frames]


def left_sheet_path(path: str) -> Path:
    out = Path(path)
    return out.with_name(f"{out.stem}_left{out.suffix}")


def source_duration(n_src: int, src_fps: float, loop: bool) -> float:
    return (n_src - 1 if loop else n_src) / src_fps


def duration_frames(n_src: int, fps: float, src_fps: float, loop: bool) -> int:
    """Frame count that keeps the source duration at `fps` (at least 2)."""
    return max(2, round(source_duration(n_src, src_fps, loop) * fps))


def key_frames(frames: list[Image.Image], args, key: tuple[int, int, int] | None) -> list[Image.Image]:
    """Chroma key every frame (no-op without --key-color)."""
    if key is None:
        return frames
    return [chroma_key(f, key, args.key_tolerance, args.key_softness, args.key_mode) for f in frames]


def resample_frames(frames: list[Image.Image], args, duration: float | None,
                    label: str = "") -> list[Image.Image]:
    """Even temporal resample to --frames, or to the source duration when --fps is lower than --src-fps."""
    if duration is not None and args.frames == 0 and args.fps < args.src_fps:
        return resample(frames, duration_frames(len(frames), args.fps, args.src_fps, args.loop), args.loop)
    out = resample(frames, args.frames, args.loop)
    if duration is not None and args.frames > 0:
        out_dur = len(out) / args.fps
        if abs(out_dur - duration) > 0.1 * duration:
            print(f"Warning: {len(out)} frames at {args.fps} fps play for {out_dur:.3f} s, "
                  f"but the source is {duration:.3f} s; {len(out) / duration:.2f} fps would "
                  f"preserve the source duration{label}", file=sys.stderr)
    return out


def frame_bbox(frame: Image.Image, thresh: int) -> tuple[int, int, int, int] | None:
    a = np.asarray(frame)[..., 3] > thresh
    rows, cols = np.any(a, axis=1), np.any(a, axis=0)
    if not rows.any():
        return None
    r0, r1 = np.where(rows)[0][[0, -1]]
    c0, c1 = np.where(cols)[0][[0, -1]]
    return (c0, r0, c1 + 1, r1 + 1)


def union_bbox(frames: list[Image.Image], thresh: int) -> tuple[int, int, int, int] | None:
    box = None
    for f in frames:
        b = frame_bbox(f, thresh)
        if b is None:
            continue
        box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
    return box


def fit_scale(w: int, h: int, fs: int, padding: int, subject_height: int) -> float:
    inner = fs - 2 * padding
    if subject_height > 0:
        if subject_height > inner:
            print(f"Warning: --subject-height {subject_height} exceeds the {inner} px inner frame height; "
                  f"the subject will be clipped", file=sys.stderr)
        scale = subject_height / h
        if w * scale > inner + 1e-6:
            print(f"Warning: --subject-height {subject_height} needs {w * scale:.1f} px width, "
                  f"over the {inner} px inner frame; scale clamped to fit", file=sys.stderr)
            scale = inner / w
        return scale
    return min(inner / w, inner / h)


def paste_scaled(frame: Image.Image, box, scale: float, fs: int, padding: int, anchor: str) -> Image.Image:
    """Crop `box`, scale by the shared `scale`, place centred on the ground line."""
    w, h = box[2] - box[0], box[3] - box[1]
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    ox = (fs - nw) // 2
    oy = fs - padding - nh if anchor == "bottom" else (fs - nh) // 2
    # Pillow premultiplies RGBA for non-NEAREST resizes -> no dark halos.
    r = frame.crop(box).resize((nw, nh), Image.Resampling.BOX)
    c = Image.new("RGBA", (fs, fs), (0, 0, 0, 0))
    c.paste(r, (ox, oy))
    return c


def layout_union(frames: list[Image.Image], fs: int, padding: int, anchor: str, thresh: int,
                 subject_height: int = 0,
                 layout_with: list[list[Image.Image]] | None = None) -> list[Image.Image]:
    # --layout-with frames only widen the box: they are never written to the sheet.
    shared = [f for group in (layout_with or []) for f in group]
    box = union_bbox(frames + shared, thresh)
    if box is None:
        sys.exit("Error: all frames are empty")
    scale = fit_scale(box[2] - box[0], box[3] - box[1], fs, padding, subject_height)
    n = len(layout_with or [])
    note = f"(shared with {n} extra dir{'s' if n != 1 else ''})" if n else "(own frames)"
    print(f"Layout box: ({box[0]}, {box[1]}, {box[2]}, {box[3]}) scale {scale:.4f} {note}")
    return [paste_scaled(f, box, scale, fs, padding, anchor) for f in frames]


def layout_per_cell(frames: list[Image.Image], fs: int, padding: int, anchor: str, thresh: int,
                    subject_height: int = 0) -> list[Image.Image]:
    boxes = [frame_bbox(f, thresh) for f in frames]
    filled = [b for b in boxes if b is not None]
    if not filled:
        sys.exit("Error: all cells are empty")
    # One scale for every cell, sized to the largest cell box, so no cell is
    # shrunk relative to its neighbours.
    scale = fit_scale(max(b[2] - b[0] for b in filled), max(b[3] - b[1] for b in filled),
                      fs, padding, subject_height)
    return [paste_scaled(f, b, scale, fs, padding, anchor) if b is not None
            else Image.new("RGBA", (fs, fs), (0, 0, 0, 0))
            for f, b in zip(frames, boxes)]


def layout_per_frame(frames: list[Image.Image], fs: int, thresh: int, subject_height: int = 0) -> list[Image.Image]:
    cells = []
    for f in frames:
        b = frame_bbox(f, thresh)
        if b is None:
            cells.append(Image.new("RGBA", (fs, fs), (0, 0, 0, 0)))
            continue
        cr = f.crop(b)
        if subject_height > 0:
            if subject_height > fs:
                print(f"Warning: --subject-height {subject_height} exceeds the {fs} px frame height; "
                      f"the subject will be clipped", file=sys.stderr)
            s = subject_height / cr.height
            if cr.width * s > fs + 1e-6:
                print(f"Warning: --subject-height {subject_height} needs {cr.width * s:.1f} px width, "
                      f"over the {fs} px frame; scale clamped to fit", file=sys.stderr)
                s = fs / cr.width
        else:
            s = min(fs / cr.width, fs / cr.height)
        r = cr.resize((max(1, int(cr.width * s)), max(1, int(cr.height * s))), Image.Resampling.LANCZOS)
        c = Image.new("RGBA", (fs, fs), (0, 0, 0, 0))
        c.paste(r, ((fs - r.width) // 2, (fs - r.height) // 2), r)
        cells.append(c)
    return cells


def label_components(mask: np.ndarray) -> tuple[np.ndarray, int]:
    """8-connected component labelling of a boolean mask -> (labels, count)."""
    if _ndimage is not None:
        return _ndimage.label(mask, structure=np.ones((3, 3), dtype=bool))
    h, w = mask.shape
    labels = np.zeros((h, w), np.int32)
    count = 0
    for r0, c0 in zip(*np.nonzero(mask)):
        if labels[r0, c0]:
            continue
        count += 1
        labels[r0, c0] = count
        stack = [(int(r0), int(c0))]
        while stack:
            r, c = stack.pop()
            for rr in (r - 1, r, r + 1):
                if rr < 0 or rr >= h:
                    continue
                for cc in (c - 1, c, c + 1):
                    if 0 <= cc < w and mask[rr, cc] and not labels[rr, cc]:
                        labels[rr, cc] = count
                        stack.append((rr, cc))
    return labels, count


Component = tuple[int, tuple[int, int, int, int], tuple[float, float]]  # size, bbox, centroid


def component_stats(labels: np.ndarray, count: int) -> list[Component]:
    """(size, bbox, centroid) for each label 1..count, from one sorted pass over the pixels."""
    ys, xs = np.nonzero(labels)
    lab = labels[ys, xs]
    order = np.argsort(lab, kind="stable")
    lab, ys, xs = lab[order], ys[order], xs[order]
    starts = np.searchsorted(lab, np.arange(1, count + 2))[:-1]
    sizes = np.add.reduceat(np.ones(lab.size, np.int64), starts)
    x0, y0 = np.minimum.reduceat(xs, starts), np.minimum.reduceat(ys, starts)
    x1, y1 = np.maximum.reduceat(xs, starts) + 1, np.maximum.reduceat(ys, starts) + 1
    cx = np.add.reduceat(xs, starts) / sizes
    cy = np.add.reduceat(ys, starts) / sizes
    return [(int(sizes[i]), (int(x0[i]), int(y0[i]), int(x1[i]), int(y1[i])), (float(cx[i]), float(cy[i])))
            for i in range(count)]


def split_sheet_centroid(sheet: Image.Image, cols: int, rows: int, thresh: int) -> list[Image.Image]:
    """Cut one cell per grid cell, giving each cell the whole-sheet components centred in it.

    Image models draw frames across cell edges, so slicing on the grid lines cuts
    parts of a frame off (an open jaw, a tail tip) and leaves the fragments in the
    neighbouring cell. Here the whole sheet is labelled once and every component
    goes to the cell containing its centroid; each frame is then cropped from the
    full sheet around only its own components, so it may overhang its nominal cell.
    """
    cw, ch = sheet.width // cols, sheet.height // rows
    if sheet.width % cols or sheet.height % rows:
        print(f"Warning: sheet {sheet.width}x{sheet.height} is not divisible by {cols}x{rows}; "
              f"trailing pixels are ignored", file=sys.stderr)
    mask = np.asarray(sheet.getchannel("A")) > thresh
    labels, count = label_components(mask)
    if count == 0:
        sys.exit(f"Error: sheet has no opaque pixels above --bbox-threshold {thresh}")
    stats = component_stats(labels, count)

    noise = max(64, round(0.001 * cw * ch))
    owners: dict[int, list[int]] = {}
    dropped = 0
    for label, (size, box, (cx, cy)) in enumerate(stats, start=1):
        if size < noise:
            dropped += 1
            continue
        cell = min(int(cy // ch), rows - 1) * cols + min(int(cx // cw), cols - 1) + 1
        owners.setdefault(cell, []).append(label)
        x0, y0, x1, y1 = box
        if x1 - x0 > 1.6 * cw or y1 - y0 > 1.6 * ch:
            covered = [r * cols + c + 1
                       for r in range(y0 // ch, min((y1 - 1) // ch, rows - 1) + 1)
                       for c in range(x0 // cw, min((x1 - 1) // cw, cols - 1) + 1)]
            print(f"WARNING: component of {size} px spans {x1 - x0}x{y1 - y0} px, more than 1.6 cells "
                  f"wide or tall: covers cells {', '.join(map(str, covered))}; "
                  f"two frames may be fused, check the sheet", file=sys.stderr)

    empty = [f"{i} (row {(i - 1) // cols + 1}, col {(i - 1) % cols + 1})"
             for i in range(1, cols * rows + 1) if i not in owners]
    if empty:
        sys.exit(f"Error: grid cell(s) {', '.join(empty)} received no opaque component of at least "
                 f"{noise} px; the sheet is broken - every cell must contain one frame")

    arr = np.asarray(sheet)
    frames = []
    for cell in range(1, cols * rows + 1):
        own_labels = owners[cell]
        boxes = [stats[label - 1][1] for label in own_labels]
        box = (min(b[0] for b in boxes), min(b[1] for b in boxes),
               max(b[2] for b in boxes), max(b[3] for b in boxes))
        take = np.zeros(count + 1, dtype=bool)
        take[own_labels] = True
        own = take[labels][box[1]:box[3], box[0]:box[2]]
        crop = arr[box[1]:box[3], box[0]:box[2]]
        frames.append(Image.fromarray(np.where(own[..., None], crop, 0).astype(np.uint8), "RGBA"))
    print(f"Grid assign centroid: {count} component(s) on {sheet.width}x{sheet.height}, "
          f"{dropped} dropped below {noise} px, {len(frames)} frame(s)")
    return frames


def clean_cell_edges(cell: Image.Image, thresh: int, ratio: float) -> tuple[Image.Image, int]:
    """Clear edge-touching components smaller than `ratio` * the cell's largest.

    Bleed from a neighbouring grid cell arrives attached to a cell edge as a
    fragment that is small next to the real subject. Detached components that
    never reach an edge (e.g. a hit-spark VFX) are left alone.
    Returns the cell and the number of components removed.
    """
    mask = np.asarray(cell.getchannel("A")) > thresh
    if not mask.any():
        return cell, 0
    labels, count = label_components(mask)
    if count == 0:
        return cell, 0
    sizes = np.bincount(labels.ravel(), minlength=count + 1)
    sizes[0] = 0
    edge = np.unique(np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]]))
    edge = edge[edge > 0]
    limit = ratio * sizes.max()
    drop = edge[sizes[edge] < limit]
    if not drop.size:
        return cell, 0
    keep = np.ones(count + 1, dtype=bool)
    keep[drop] = False
    arr = np.array(cell)
    arr[..., 3] = np.where(keep[labels], arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA"), int(drop.size)


def despeckle(cell: Image.Image, min_pixels: int) -> Image.Image:
    """Clear opaque blobs smaller than `min_pixels` (expects binarised alpha)."""
    mask = np.asarray(cell.getchannel("A")) > 0
    if not mask.any():
        return cell
    labels, count = label_components(mask)
    if count == 0:
        return cell
    sizes = np.bincount(labels.ravel(), minlength=count + 1)
    sizes[0] = 0
    keep = sizes >= min_pixels
    if keep.all():
        return cell
    arr = np.asarray(cell).copy()
    arr[..., 3] = np.where(keep[labels], arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA")


def visible_pixels(cells: list[Image.Image]) -> np.ndarray:
    return np.concatenate([np.asarray(c)[..., :3][np.asarray(c)[..., 3] > 0] for c in cells])


def reference_pixels(path: str, key: tuple[int, int, int] | None, tol: float, soft: float,
                     mode: str) -> np.ndarray:
    """Visible pixels of a reference image, chroma-keyed first when it has no alpha."""
    im = Image.open(path)
    has_alpha = im.mode in ("RGBA", "LA") or "transparency" in im.info
    im = im.convert("RGBA")
    if key is not None and not has_alpha:
        im = chroma_key(im, key, tol, soft, mode)
    arr = np.asarray(im)
    return arr[..., :3][arr[..., 3] > 0]


def build_palette(px: np.ndarray, colors: int,
                  pins: list[tuple[int, int, int]] | None = None) -> Image.Image | None:
    """One palette for the whole sheet, built only from visible pixels."""
    if len(px) == 0:
        return None
    strip = Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), "RGB")
    pal = strip.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    if not pins:
        return pal
    data = pal.getpalette()
    entries = [tuple(data[3 * i:3 * i + 3]) for i in range(len(data) // 3)]
    counts = np.bincount(np.asarray(pal).ravel(), minlength=len(entries))
    for pin in pins:
        if pin in entries:
            continue
        if len(entries) < colors:
            entries.append(pin)
            counts = np.append(counts, 0)
            continue
        i = int(np.argmin(counts))
        entries[i] = pin
        counts[i] = counts.max() + 1
    out = Image.new("P", (1, 1))
    out.putpalette([c for e in entries for c in e])
    return out


def apply_palette(cell: Image.Image, pal: Image.Image) -> Image.Image:
    alpha = cell.getchannel("A")
    rgb = cell.convert("RGB").quantize(palette=pal, dither=Image.Dither.NONE).convert("RGB")
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


def add_outline(cell: Image.Image, rgb: tuple[int, int, int]) -> Image.Image:
    """Paint transparent pixels 4-adjacent to an opaque pixel (1 px outer outline)."""
    opaque = np.asarray(cell.getchannel("A")) > 0
    near = np.zeros_like(opaque)
    near[1:, :] |= opaque[:-1, :]
    near[:-1, :] |= opaque[1:, :]
    near[:, 1:] |= opaque[:, :-1]
    near[:, :-1] |= opaque[:, 1:]
    ring = near & ~opaque
    if not ring.any():
        return cell
    arr = np.array(cell)
    arr[ring] = (*rgb, 255)
    return Image.fromarray(arr, "RGBA")


def assemble(args) -> None:
    key = parse_hex(args.key_color) if args.key_color else None
    pins = args.pin_colors or []

    if args.grid:
        if args.grid_assign == "centroid":
            sheet = Image.open(args.input).convert("RGBA")
            if key is not None:
                sheet = chroma_key(sheet, key, args.key_tolerance, args.key_softness, args.key_mode)
            frames = split_sheet_centroid(sheet, args.grid[0], args.grid[1], args.bbox_threshold)
            pre_keyed = True
        else:
            frames = slice_grid(args.input, args.grid[0], args.grid[1], args.grid_inset)
            pre_keyed = False
    else:
        frames = load_frames(args.input)
        pre_keyed = False
    src_count = len(frames)
    # Grid sheets carry no real source frame rate, so duration logic is skipped.
    duration = None if args.grid else source_duration(src_count, args.src_fps, args.loop)

    if not pre_keyed:
        frames = key_frames(frames, args, key)

    if args.edge_clean > 0:
        cleaned = [clean_cell_edges(f, args.bbox_threshold, args.edge_clean) for f in frames]
        frames = [c for c, _ in cleaned]
        removed = [n for _, n in cleaned]
        print(f"Edge clean (ratio {args.edge_clean:g}): removed {sum(removed)} component(s) from "
              f"{sum(1 for n in removed if n)}/{len(removed)} cells "
              f"(per cell: {','.join(map(str, removed))})")

    frames = resample_frames(frames, args, duration)
    if args.flop_cells:
        frames = flop_cells(frames, args.flop_cells)

    layout_with = []
    for extra_dir in args.layout_with or []:
        extra = key_frames(load_frames(extra_dir), args, key)
        layout_with.append(resample_frames(extra, args,
                                           source_duration(len(extra), args.src_fps, args.loop),
                                           label=f" in {extra_dir}"))
    if layout_with:
        sizes = {f.size for f in frames} | {f.size for g in layout_with for f in g}
        if len(sizes) > 1:
            sys.exit("Error: --layout-with frames must be the same pixel size as the main input, found "
                     + ", ".join(f"{w}x{h}" for w, h in sorted(sizes)))
    fs = args.frame_size

    if args.grid and args.cell_align == "per-cell":
        cells = layout_per_cell(frames, fs, args.padding, args.anchor, args.bbox_threshold,
                                args.subject_height)
    elif args.fit == "global":
        cells = layout_union(frames, fs, args.padding, args.anchor, args.bbox_threshold,
                             args.subject_height, layout_with)
    else:
        cells = layout_per_frame(frames, fs, args.bbox_threshold, args.subject_height)

    if args.alpha_threshold > 0:
        for i, c in enumerate(cells):
            a = np.asarray(c.getchannel("A"))
            c.putalpha(Image.fromarray(np.where(a >= args.alpha_threshold, 255, 0).astype(np.uint8)))
            cells[i] = c
        if args.despeckle > 0:
            cells = [despeckle(c, args.despeckle) for c in cells]
    elif args.despeckle > 0:
        print("Warning: --despeckle runs on binarised alpha; ignored with --alpha-threshold 0", file=sys.stderr)

    if args.colors > 0:
        if args.palette_from:
            px = reference_pixels(args.palette_from, key, args.key_tolerance, args.key_softness,
                                  args.key_mode)
        else:
            px = visible_pixels(cells)
        pal = build_palette(px, args.colors, pins)
        if pal is not None:
            cells = [apply_palette(c, pal) for c in cells]
        elif args.palette_from:
            print(f"Warning: no visible pixels in --palette-from {args.palette_from}; palette skipped",
                  file=sys.stderr)

    if args.alpha_threshold > 0:
        # Fully transparent pixels: zero RGB so engines' bilinear filtering can't bleed colour.
        for i, c in enumerate(cells):
            a = np.asarray(c).copy()
            a[a[..., 3] == 0] = 0
            cells[i] = Image.fromarray(a, "RGBA")

    if args.outline is not None:
        cells = [add_outline(c, args.outline) for c in cells]

    sheet = Image.new("RGBA", (fs * len(cells), fs), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.paste(c, (i * fs, 0))
    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    sheet.save(args.output, optimize=True)

    if args.left:
        left = Image.new("RGBA", (fs * len(cells), fs), (0, 0, 0, 0))
        for i, c in enumerate(flop_each_frame(cells)):
            left.paste(c, (i * fs, 0))
        left_path = left_sheet_path(args.output)
        left.save(left_path, optimize=True)
        print(f"Left sheet (each frame mirrored, order unchanged): -> {left_path}")

    duration_sec = round(len(cells) / args.fps, 4)
    meta = {"frameWidth": fs, "frameHeight": fs, "frames": len(cells), "frameRate": args.fps,
            "durationSec": duration_sec, "sourceFrames": src_count, "loop": args.loop}
    if args.meta:
        Path(args.output).with_suffix(".json").write_text(json.dumps(meta, indent=2) + "\n")
    print(f"Spritesheet saved: {sheet.width}x{fs} ({len(cells)} frames from {src_count}) -> {args.output}")
    print(f"Phaser registry: frameWidth {fs}, frameHeight {fs}, frameRate {args.fps}")
    print(f"Playback: {len(cells)} frames @ {args.fps} fps = {duration_sec:g} s"
          + (" (loop)" if args.loop else ""))


def main():
    p = argparse.ArgumentParser(description="Assemble a spritesheet from animation frames")
    p.add_argument("--input", required=True, help="Directory of frame PNGs, or one sheet image with --grid")
    p.add_argument("--output", required=True, help="Output spritesheet path")
    p.add_argument("--frame-size", type=int, default=64)
    p.add_argument("--frames", type=int, default=0, help="Resample evenly to N frames (0 = keep all)")
    p.add_argument("--loop", action="store_true", help="Source is a loop (last frame ~= first): drop the duplicate endpoint")
    p.add_argument("--fps", type=int, default=12, help="Playback rate to report/record in metadata")
    p.add_argument("--src-fps", type=float, default=24.0, metavar="FPS",
                   help="Frame rate the input was rendered at (duration source for resampling; default 24)")
    p.add_argument("--fit", choices=["global", "per-frame"], default="global", help="Directory input only")
    p.add_argument("--anchor", choices=["bottom", "center"], default="bottom", help="bottom = feet on a fixed ground line")
    p.add_argument("--padding", type=int, default=2)
    p.add_argument("--subject-height", type=int, default=0, metavar="H",
                   help="Scale so the subject is H px tall (union box, or largest cell box) instead of "
                        "fitting the frame; keeps one creature the same size across animations")
    p.add_argument("--bbox-threshold", type=int, default=32, help="Alpha above this counts as subject for the crop box")
    p.add_argument("--alpha-threshold", type=int, default=128, help="Binarise alpha at this level (0 = keep soft alpha)")
    p.add_argument("--despeckle", type=int, default=0, metavar="N",
                   help="Drop opaque blobs under N pixels after alpha binarisation (0 = off)")
    p.add_argument("--colors", type=int, default=0,
                   help="Shared palette size (0 = off; 16-32 typical; 24 when --palette-from is set)")
    p.add_argument("--palette-from", metavar="IMAGE",
                   help="Build the shared palette from this image's visible pixels instead of the frames")
    p.add_argument("--pin-colors", metavar="HEX,HEX,...",
                   help="Colours always kept in the shared palette, replacing the least-used entries")
    p.add_argument("--outline", metavar="HEX",
                   help="Paint a 1 px outline (this colour, never quantised) outside the opaque silhouette; "
                        "requires --alpha-threshold > 0")
    p.add_argument("--key-color", help="Chroma key hex (e.g. 00ff00) for frames without alpha")
    p.add_argument("--key-mode", choices=["distance", "dominance"], default="distance",
                   help="distance = RGB distance to the key; dominance = pure primary/secondary key "
                        "(00ff00, ff00ff, 00ffff)")
    p.add_argument("--key-tolerance", type=float, default=90.0,
                   help="Key match tolerance (dominance: 40 typical; distance: 90 typical)")
    p.add_argument("--key-softness", type=float, default=40.0,
                   help="Alpha ramp width past the tolerance (dominance: 30 typical; distance: 40 typical)")
    p.add_argument("--grid", help="COLSxROWS (e.g. 3x2): slice one sheet image, row-major")
    p.add_argument("--grid-assign", choices=["lines", "centroid"], default="lines",
                   help="--grid only: lines = cut on the grid lines (default); centroid = label the "
                        "whole keyed sheet and give each cell the components whose centroid falls in "
                        "it, so frames an image model drew across a cell edge stay whole")
    p.add_argument("--grid-inset", type=int, default=None, metavar="N",
                   help="Trim N px from every grid cell edge (default 4; requires --grid)")
    p.add_argument("--cell-align", choices=["global", "per-cell"], default="global",
                   help="--grid only: per-cell crops each cell separately on a shared scale")
    p.add_argument("--edge-clean", type=float, default=None, metavar="RATIO",
                   help="--grid only: at full source resolution, clear opaque components that touch a "
                        "cell edge and are smaller than RATIO x the cell's largest component, dropping "
                        "bleed from neighbouring cells; detached components are kept "
                        "(default 0.25 with --grid; 0 = off)")
    p.add_argument("--flop-cells", metavar="I,I,...",
                   help="Mirror these frames horizontally (1-based indices into the post-resample "
                        "frames, e.g. 1,4) for image models that draw a cell facing the wrong way")
    p.add_argument("--layout-with", metavar="DIR", action="append",
                   help="Extra frame directory that shares the union layout box (scale and placement) "
                        "with --input; its frames are keyed and resampled like the input but never "
                        "written. Repeatable; requires the union layout (directory input, --fit global)")
    p.add_argument("--left", action="store_true",
                   help="Also write <output-stem>_left.png with EVERY frame mirrored horizontally in "
                        "place (frame order unchanged). Do not use -flop on a whole strip: that "
                        "reverses the frame order and plays the animation backwards")
    p.add_argument("--meta", action="store_true", help="Write <output>.json with frame metadata")
    args = p.parse_args()

    if args.src_fps <= 0:
        sys.exit("Error: --src-fps must be > 0")
    if args.fps <= 0:
        sys.exit("Error: --fps must be > 0")
    if args.colors > 256:
        sys.exit("Error: --colors must be <= 256")
    if args.outline:
        if args.alpha_threshold <= 0:
            sys.exit("Error: --outline requires --alpha-threshold > 0 (it runs on binarised alpha)")
        args.outline = parse_hex(args.outline)
    if args.palette_from:
        if not os.path.isfile(args.palette_from):
            sys.exit(f"Error: --palette-from image not found: {args.palette_from}")
        if args.colors == 0:
            args.colors = 24
    if args.pin_colors:
        if args.colors == 0:
            sys.exit("Error: --pin-colors requires a shared palette (--colors or --palette-from)")
        args.pin_colors = parse_hex_list(args.pin_colors)
    if args.flop_cells:
        args.flop_cells = parse_cell_indices(args.flop_cells)
    if args.key_mode == "dominance":
        if not args.key_color:
            sys.exit("Error: --key-mode dominance requires --key-color")
        key = parse_hex(args.key_color)
        if (not all(c in (0, 255) for c in key)
                or not any(c == 255 for c in key) or not any(c == 0 for c in key)):
            sys.exit("Error: --key-mode dominance needs a pure primary/secondary key colour "
                     "(channels 0 or 255, e.g. 00ff00, ff00ff, 00ffff)")
    if args.subject_height < 0:
        sys.exit("Error: --subject-height must be >= 0")

    if args.grid:
        args.grid = parse_grid(args.grid)
        inset_given = args.grid_inset is not None
        if args.grid_inset is None:
            args.grid_inset = 4
        if args.grid_inset < 0:
            sys.exit("Error: --grid-inset must be >= 0")
        if args.edge_clean is None:
            args.edge_clean = 0.25
        if args.edge_clean < 0:
            sys.exit("Error: --edge-clean must be >= 0")
        if args.grid_assign == "centroid":
            # Frames are not clipped to their cells: there is no cell edge to trim.
            if inset_given and args.grid_inset > 0:
                print(f"Warning: --grid-inset {args.grid_inset} is ignored with --grid-assign centroid",
                      file=sys.stderr)
            args.edge_clean = 0
        if args.fit != "global":
            sys.exit("Error: --fit applies to directory input; use --cell-align with --grid")
        if os.path.isdir(args.input):
            sys.exit(f"Error: --grid expects --input to be one sheet image file, not a directory: {args.input}")
        if not os.path.isfile(args.input):
            sys.exit(f"Error: Sheet image not found: {args.input}")
    else:
        if args.grid_assign != "lines":
            sys.exit("Error: --grid-assign requires --grid")
        if args.grid_inset is not None:
            sys.exit("Error: --grid-inset requires --grid")
        if args.cell_align != "global":
            sys.exit("Error: --cell-align requires --grid")
        if args.edge_clean is not None and args.edge_clean > 0:
            print("Warning: --edge-clean applies to --grid sheets; ignored", file=sys.stderr)
        args.edge_clean = 0
        if os.path.isfile(args.input):
            sys.exit(f"Error: --input is a file but no --grid was given; "
                     f"pass a directory of frame PNGs or add --grid COLSxROWS: {args.input}")
        if not os.path.isdir(args.input):
            sys.exit(f"Error: Input directory not found: {args.input}")

    if args.layout_with:
        if args.grid or args.fit != "global":
            sys.exit("Error: --layout-with requires the union layout (directory input with --fit global); "
                     "it does not apply to --grid or --fit per-frame")
        for extra_dir in args.layout_with:
            if not os.path.isdir(extra_dir):
                sys.exit(f"Error: --layout-with directory not found: {extra_dir}")
    assemble(args)


if __name__ == "__main__":
    main()
