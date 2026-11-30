#!/usr/bin/env python3
"""
Clean outer-white flood-fill cutout + isolated speckle/motion-line removal
+ explicit-box mouth erasure & 3-state mouth synthesis (closed, half, open) for Afeng poses.
"""
import json
import sys
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw


def remove_outer_white_and_speckles(
    img: Image.Image,
    white_thresh: int = 238,
    min_component_pixels: int = 1200,
    hole_seeds=None,
) -> Image.Image:
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape
    rgb = arr[:, :, :3].astype(np.int16)

    max_c = rgb.max(axis=2)
    min_c = rgb.min(axis=2)
    is_bg_candidate = (min_c >= white_thresh) & ((max_c - min_c) <= 22)

    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_candidate[0, x]:
            bg[0, x] = True
            q.append((0, x))
        if is_bg_candidate[h - 1, x] and not bg[h - 1, x]:
            bg[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not bg[y, 0]:
            bg[y, 0] = True
            q.append((y, 0))
        if is_bg_candidate[y, w - 1] and not bg[y, w - 1]:
            bg[y, w - 1] = True
            q.append((y, w - 1))
    for sx, sy in (hole_seeds or []):
        if 0 <= sy < h and 0 <= sx < w and not bg[sy, sx]:
            if not is_bg_candidate[sy, sx]:
                raise ValueError(f"holeSeed ({sx}, {sy}) is not background white: rgb={rgb[sy, sx].tolist()}")
            bg[sy, sx] = True
            q.append((sy, sx))

    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and is_bg_candidate[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(bg, 0, 255).astype(np.uint8)

    bg_dilated = np.zeros_like(bg)
    bg_dilated[1:, :] |= bg[:-1, :]
    bg_dilated[:-1, :] |= bg[1:, :]
    bg_dilated[:, 1:] |= bg[:, :-1]
    bg_dilated[:, :-1] |= bg[:, 1:]
    fringe = bg_dilated & (~bg)
    brightness = rgb.mean(axis=2)
    soft_fringe = fringe & (brightness >= 210)
    alpha[soft_fringe] = np.clip(255 - (brightness[soft_fringe] - 210) * 5, 40, 220).astype(np.uint8)

    fg = alpha > 20
    visited = np.zeros((h, w), dtype=bool)
    components = []
    for y in range(h):
        for x in range(w):
            if fg[y, x] and not visited[y, x]:
                comp = []
                cq = deque([(y, x)])
                visited[y, x] = True
                while cq:
                    py, px = cq.popleft()
                    comp.append((py, px))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            if dy == 0 and dx == 0:
                                continue
                            ny, nx = py + dy, px + dx
                            if 0 <= ny < h and 0 <= nx < w and fg[ny, nx] and not visited[ny, nx]:
                                visited[ny, nx] = True
                                cq.append((ny, nx))
                components.append(comp)

    if components:
        components.sort(key=len, reverse=True)
        main_size = len(components[0])
        for comp in components[1:]:
            if len(comp) < min_component_pixels or len(comp) < main_size * 0.015:
                for py, px in comp:
                    alpha[py, px] = 0

    arr[:, :, 3] = alpha
    return Image.fromarray(arr, mode="RGBA")


def resolve_mouth_geometry(arr: np.ndarray, mouth_cfg: dict, pose_id: str = ""):
    """Require explicit calibrated mouth geometry/erase_box; reject silent guessing."""
    if "erase_box" in mouth_cfg:
        x0, y0, x1, y1 = [int(v) for v in mouth_cfg["erase_box"]]
        cx = int(mouth_cfg.get("cx", (x0 + x1) // 2))
        cy = int(mouth_cfg.get("cy", (y0 + y1) // 2))
        mw = int(mouth_cfg.get("mw", max(32, x1 - x0)))
        mh = int(mouth_cfg.get("mh", max(24, y1 - y0)))
        return cx, cy, mw, mh, (x0, y0, x1, y1)

    if "cx" in mouth_cfg and "cy" in mouth_cfg and "mw" in mouth_cfg and "mh" in mouth_cfg:
        cx = int(mouth_cfg["cx"])
        cy = int(mouth_cfg["cy"])
        mw = int(mouth_cfg["mw"])
        mh = int(mouth_cfg["mh"])
        rx = int(mw * mouth_cfg.get("erase_rx", 0.65))
        ry = int(mh * mouth_cfg.get("erase_ry", 0.65))
        return cx, cy, mw, mh, (cx - rx, cy - ry, cx + rx, cy + ry)

    # Optional explicit search_box only succeeds if pink tongue/cavity is actually found cleanly
    box = mouth_cfg.get("search_box")
    if box:
        x0, y0, x1, y1 = [int(v) for v in box]
        sub = arr[y0:y1, x0:x1]
        r = sub[:, :, 0].astype(np.int16)
        g = sub[:, :, 1].astype(np.int16)
        b = sub[:, :, 2].astype(np.int16)
        a = sub[:, :, 3]
        pink = (a > 128) & (r - g > 25) & (r - b > 20) & (r > 135)
        ys, xs = np.where(pink)
        if len(xs) >= 15:
            cx = int(x0 + xs.mean())
            cy = int(y0 + ys.mean())
            mw = max(28, int(xs.max() - xs.min()) + 20)
            mh = max(22, int(ys.max() - ys.min()) + 20)
            return cx, cy, mw, mh, (cx - mw // 2 - 6, cy - mh // 2 - 8, cx + mw // 2 + 6, cy + mh // 2 + 8)

    raise ValueError(f"Pose '{pose_id}' missing calibrated mouth.erase_box or explicit cx/cy/mw/mh (silent fallback disabled).")


def sample_cheek_skin_color(arr: np.ndarray, ex0: int, ey0: int, ex1: int, ey1: int):
    """Sample flat cheek/chin skin just outside the mouth erase_box, avoiding outlines."""
    h, w, _ = arr.shape
    cx = (ex0 + ex1) // 2
    pts = []
    sample_coords = [
        (ex0 - 16, (ey0 + ey1) // 2),
        (ex0 - 10, ey0 - 6),
        (ex1 + 10, (ey0 + ey1) // 2),
        (ex1 + 14, ey0 - 6),
        (cx - 18, ey0 - 12),
        (cx + 18, ey0 - 12),
        (cx, ey1 + 8),
    ]
    for sx, sy in sample_coords:
        for dy in (-2, 0, 2):
            for dx in (-2, 0, 2):
                xx = min(w - 1, max(0, sx + dx))
                yy = min(h - 1, max(0, sy + dy))
                px = arr[yy, xx]
                if px[3] > 200 and px[0] > 220 and px[1] > 210 and px[2] > 205 and (int(px[0]) - int(px[2]) < 35):
                    pts.append(px[:3])
    if pts:
        med = np.median(np.array(pts), axis=0).astype(int)
        return (int(med[0]), int(med[1]), int(med[2]), 255)
    return (245, 237, 235, 255)


def make_mouth_variants(cutout: Image.Image, out_prefix: Path, mouth_cfg: dict, pose_id: str = ""):
    arr = np.array(cutout, dtype=np.uint8)
    cx, cy, mw, mh, (ex0, ey0, ex1, ey1) = resolve_mouth_geometry(arr, mouth_cfg, pose_id)

    skin = np.array(sample_cheek_skin_color(arr, ex0, ey0, ex1, ey1), dtype=np.float32)

    b_arr = arr.astype(np.float32)
    h, w, _ = b_arr.shape
    yy, xx = np.ogrid[:h, :w]
    ecx = (ex0 + ex1) * 0.5
    ecy = (ey0 + ey1) * 0.5
    erx = max(16.0, (ex1 - ex0) * 0.5)
    ery = max(12.0, (ey1 - ey0) * 0.5)

    # Smooth elliptical feather mask (1.0 inside core <= 0.85, feather to 0 at 1.05)
    dist = np.sqrt(((xx - ecx) / erx) ** 2 + ((yy - ecy) / ery) ** 2)
    blend = np.clip((1.05 - dist) / 0.20, 0.0, 1.0)
    # Apply only on non-transparent face area
    blend = blend * (arr[:, :, 3] > 180).astype(np.float32)

    for c in range(3):
        b_arr[:, :, c] = b_arr[:, :, c] * (1.0 - blend) + skin[c] * blend
    b_arr[:, :, 3] = arr[:, :, 3]
    base_clean = Image.fromarray(np.clip(b_arr, 0, 255).astype(np.uint8), mode="RGBA")

    line_col = (74, 68, 68, 255)
    tongue_col = (224, 152, 148, 255)
    cavity_col = (176, 98, 96, 255)

    # 1. closed: subtle horizontal/curved line matching expression
    closed_img = base_clean.copy()
    dc = ImageDraw.Draw(closed_img)
    tilt = mouth_cfg.get("closed_tilt", 0)
    w_half = max(14, int(mw * 0.28))
    dc.line([(cx - w_half, cy + tilt), (cx, cy + 1), (cx + w_half, cy - tilt)], fill=line_col, width=4)
    closed_img.save(f"{out_prefix}_closed.png")

    # 2. half: small parted oval
    half_img = base_clean.copy()
    dh = ImageDraw.Draw(half_img)
    hw = max(11, int(mw * 0.22))
    hh = max(7, int(mh * 0.18))
    dh.ellipse([cx - hw, cy - hh, cx + hw, cy + hh], fill=tongue_col, outline=line_col, width=3)
    half_img.save(f"{out_prefix}_half.png")

    # 3. open: expressive open mouth matching reference cel style
    open_img = base_clean.copy()
    do = ImageDraw.Draw(open_img)
    ow = max(15, int(mw * 0.30))
    oh = max(12, int(mh * 0.32))
    do.ellipse([cx - ow, cy - oh, cx + ow, cy + oh], fill=cavity_col, outline=line_col, width=4)
    do.pieslice([cx - ow + 3, cy - int(oh * 0.2), cx + ow - 3, cy + oh - 2], start=0, end=180, fill=tongue_col)
    do.ellipse([cx - ow, cy - oh, cx + ow, cy + oh], outline=line_col, width=4)
    open_img.save(f"{out_prefix}_open.png")

    return {"cx": cx, "cy": cy, "mw": mw, "mh": mh, "erase_box": [ex0, ey0, ex1, ey1], "skin": [int(x) for x in skin[:3]]}


if __name__ == "__main__":
    cfg_path = Path(sys.argv[1])
    cfg = json.loads(cfg_path.read_text(encoding="utf-8-sig"))
    out_dir = Path(cfg["outDir"])
    out_dir.mkdir(parents=True, exist_ok=True)
    report = {}
    for item in cfg["poses"]:
        src = Path(item["src"])
        img = Image.open(src).resize((1024, 1024), Image.Resampling.LANCZOS)
        cutout = remove_outer_white_and_speckles(
            img,
            white_thresh=item.get("whiteThresh", 238),
            min_component_pixels=item.get("minComp", 1200),
            hole_seeds=item.get("holeSeeds"),
        )
        prefix = out_dir / item["id"]
        info = make_mouth_variants(cutout, prefix, item.get("mouth", {}), item["id"])
        report[item["id"]] = info
    print(json.dumps(report, ensure_ascii=False, indent=2))
