# GLITCH RUN

Reality is breaking. Can you survive?

A minimalist, zero-dependency 2D arcade survival game built with HTML5 Canvas, CSS3, Vanilla ES Modules, Web Audio API, Gamepad API, and LocalStorage. Plays exclusively in landscape orientation.

## Controls

**Desktop**
- `SPACE` / `UP ARROW` / `W` — Jump (hold slightly longer for higher arc)
- `SHIFT` / `E` / `X` — Toggle Glitch Mode (requires ≥35% energy)
- `ESC` / `P` — Pause / Resume
- `R` — Instant Restart

**Mobile / Touch (Landscape)**
- Bottom-left `JUMP` button (or tap canvas) — Jump
- Bottom-right `GLITCH` button — Toggle Glitch Mode
- Top-right `PAUSE` button — Pause / Resume

**Console / Gamepad (Xbox, PlayStation, Switch Pro, USB/Bluetooth)**
- `A` / `Cross` / `D-Pad Up` / `Left Stick Up` — Jump
- `X` / `Square` / `L1` / `R1` / `L2` / `R2` — Toggle Glitch Mode
- `START` / `Options` — Pause / Resume
- `Y` / `Triangle` / `Select` — Instant Restart

## Run Locally

```bash
cd glitch-run
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your desktop or mobile browser.
