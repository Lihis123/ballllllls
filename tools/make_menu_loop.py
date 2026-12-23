"""Convert assets/menu-loop.mp4 into a smooth, forward-only seamless loop.

Workflow:
1. Backs up the original clip once to assets/generated/menu-loop-raw.mp4
   (gitignored and excluded from www/ builds) so re-runs are idempotent.
2. Trims frame 0 (Wan 2.2 1-frame artifact pop) and slows the clip to ~0.556x
   at 30 fps using ffmpeg optical-flow interpolation (scd=none).
3. Builds a cyclic linear-light cosine-eased crossfade (tail into head) and
   circularly shifts the loop so the MP4 wrap boundary falls on consecutive
   un-blended forward frames.
4. Encodes a gapless H.264 MP4 (-bf 0, -an, +faststart) to assets/menu-loop.mp4.

Usage:
    python tools/make_menu_loop.py [--mode mci|blend] [--crf 19] [--overlap 30]
"""
import argparse
import math
import shutil
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "menu-loop.mp4"
RAW = ROOT / "assets" / "generated" / "menu-loop-raw.mp4"
WIDTH = 832
HEIGHT = 480
FPS = 30
FRAME_BYTES = WIDTH * HEIGHT * 3


def decode_interpolated(ffmpeg: str, src: Path, mode: str, speed_stretch: float) -> np.ndarray:
    if mode == "mci":
        vf = (
            f"trim=start_frame=1,setpts={speed_stretch}*(PTS-STARTPTS),"
            f"minterpolate=fps={FPS}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none"
        )
    else:
        vf = (
            f"trim=start_frame=1,setpts={speed_stretch}*(PTS-STARTPTS),"
            f"minterpolate=fps={FPS}:mi_mode=blend:scd=none"
        )
    cmd = [
        ffmpeg,
        "-hide_banner",
        "-loglevel", "error",
        "-i", str(src),
        "-vf", vf,
        "-f", "rawvideo",
        "-pix_fmt", "rgb24",
        "pipe:1",
    ]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0:
        sys.stderr.write(res.stderr.decode("utf-8", errors="replace"))
        raise SystemExit(res.returncode)
    raw = np.frombuffer(res.stdout, dtype=np.uint8)
    n_frames = raw.size // FRAME_BYTES
    if n_frames == 0 or raw.size % FRAME_BYTES != 0:
        raise RuntimeError(f"Unexpected raw byte count: {raw.size} (not a multiple of {FRAME_BYTES})")
    return raw.reshape((n_frames, HEIGHT, WIDTH, 3))


def build_cyclic_loop(frames: np.ndarray, overlap: int) -> tuple[np.ndarray, int, int]:
    total = frames.shape[0]
    if overlap <= 0 or overlap * 2 >= total:
        raise ValueError(f"overlap={overlap} invalid for {total} frames")
    loop_len = total - overlap
    lin = (frames.astype(np.float32) / 255.0) ** 2.2

    out_lin = np.empty((loop_len, HEIGHT, WIDTH, 3), dtype=np.float32)
    for i in range(overlap):
        alpha = 0.5 * (1.0 - math.cos(math.pi * (i + 1) / (overlap + 1)))
        out_lin[i] = (1.0 - alpha) * lin[loop_len + i] + alpha * lin[i]
    out_lin[overlap:] = lin[overlap:loop_len]

    # Shift so the MP4 wrap boundary (L-1 -> 0) sits on pure consecutive forward frames.
    shift = overlap + (loop_len - overlap) // 2
    shifted = np.roll(out_lin, -shift, axis=0)
    out_srgb = np.rint(np.clip(shifted, 0.0, 1.0) ** (1.0 / 2.2) * 255.0).astype(np.uint8)
    # Crossfade zone in shifted coordinates: starts at (loop_len - shift) % loop_len
    xfade_start = (loop_len - shift) % loop_len
    return out_srgb, shift, xfade_start


def encode_mp4(ffmpeg: str, frames: np.ndarray, dst: Path, crf: int) -> None:
    cmd = [
        ffmpeg,
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-f", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{WIDTH}x{HEIGHT}",
        "-r", str(FPS),
        "-i", "pipe:0",
        "-c:v", "libx264",
        "-profile:v", "high",
        "-level", "4.0",
        "-pix_fmt", "yuv420p",
        "-bf", "0",
        "-g", str(FPS),
        "-crf", str(crf),
        "-preset", "slow",
        "-colorspace", "bt709",
        "-color_primaries", "bt709",
        "-color_trc", "bt709",
        "-movflags", "+faststart",
        "-an",
        str(dst),
    ]
    res = subprocess.run(cmd, input=frames.tobytes(), capture_output=True)
    if res.returncode != 0:
        sys.stderr.write(res.stderr.decode("utf-8", errors="replace"))
        raise SystemExit(res.returncode)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["mci", "blend"], default="mci")
    parser.add_argument("--crf", type=int, default=19)
    parser.add_argument("--overlap", type=int, default=30)
    parser.add_argument("--stretch", type=float, default=1.8)
    args = parser.parse_args()

    if not RAW.exists():
        RAW.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(OUT, RAW)
        print(f"Backed up original video to {RAW}")

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    print(f"Decoding & interpolating ({args.mode}, stretch={args.stretch}, {FPS} fps)...")
    interp = decode_interpolated(ffmpeg, RAW, args.mode, args.stretch)
    print(f"Interpolated frames: {interp.shape[0]} ({interp.shape[0] / FPS:.2f}s)")

    loop_frames, shift, xfade_start = build_cyclic_loop(interp, args.overlap)
    print(
        f"Loop frames: {loop_frames.shape[0]} ({loop_frames.shape[0] / FPS:.2f}s), "
        f"overlap={args.overlap}, shift={shift}, xfade_start={xfade_start}"
    )

    crf = args.crf
    encode_mp4(ffmpeg, loop_frames, OUT, crf)
    size_bytes = OUT.stat().st_size
    if size_bytes > 2_000_000 and crf < 21:
        crf = 21
        print(f"Output {size_bytes} bytes > 2.0 MB; re-encoding with CRF {crf}...")
        encode_mp4(ffmpeg, loop_frames, OUT, crf)
        size_bytes = OUT.stat().st_size

    print(f"Wrote {OUT} ({size_bytes / 1024:.1f} KB, crf={crf})")


if __name__ == "__main__":
    main()
