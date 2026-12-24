# Robot Arm — control a 3D robotic arm with your hand

A 6-axis industrial robot arm simulated in the browser. You move it with your hand in front of the laptop camera, with your voice, or with the mouse. No hardware, no account, no API key, and no `pip install`.

![Robot Arm interface](docs/preview.png)

Built for a classroom demo: open one file, wave your hand, and the arm follows in real time.

---

## What it does

- **Hand control** — your webcam sees your hand; the arm mirrors it. Move left/right to rotate the base, up/down to raise the arm, closer/farther to extend the reach, open/close your hand to open and close the robotic hand.
- **Voice control** — speak Egyptian Arabic commands ("فوق", "التقط", "افتح") and the arm obeys. Runs alongside any other mode at any time.
- **Mouse control** — drag to orbit, wheel to zoom, click to open or close the hand.
- **Auto mode** — the arm performs on its own, so a demo never dies if the camera misbehaves.
- **Real robotic hand** — a five-fingered end effector: flat palm, four fingers with three phalanges each, an opposed thumb, and a grip that closes around the balls on the table.
- **Live command log** — every recognised command, what the arm did with it, and anything it did not understand.
- **Clean background** — the camera panel can cut you out of the room and drop you on a studio backdrop, so the demo shows you and the arm and nothing else. Runs locally, no internet.
- **Invert X / Invert Y / Closer = extend** — if the control feels backwards for you, flip an axis with one click.
- **Screenshot button** — saves a PNG of the 3D scene during the demo.

The UI is English. The voice recognition understands Arabic and Egyptian dialect, and shows the recognised words next to the action it triggered.

## Quick start

Requirements: Python 3 (any recent version), and a browser with a camera. Nothing else.

```bash
cd robot-arm
python3 app.py
```

> **Use `python3`, not `python`.** On macOS `python` is usually the old Python 2.7, which cannot run this. Started with `python`, the program stops immediately with a one-line message telling you to use `python3`.

The browser opens on `http://localhost:8000`. If that port is busy the app picks the next free one and prints it.

Stop it with `Ctrl + C`.

The first time, the browser asks for camera permission. If you refuse it by accident, re-allow camera access for your browser in the system settings and press **Hand** again.

### Android (Termux)

```bash
pkg install -y python unzip termux-tools
termux-setup-storage
cd ~/storage/downloads && unzip robot-arm.zip && cd robot-arm
python app.py
```

Then open `http://localhost:8000` in Chrome. Run `termux-wake-lock` before a demo so Android does not pause the server when you switch apps. `localhost` counts as a secure origin, so the camera and microphone work without HTTPS.

## Controls

| Mode | How |
| --- | --- |
| **Hand** (default) | Move your hand in front of the camera. Left/right rotates the base, up/down raises the arm, closer/farther extends the reach, open/close drives the robotic hand. |
| **Mouse** | Drag the scene to move the arm, wheel to zoom, click to open or close the hand. |
| **Auto** | The arm moves on its own. Use it if the camera struggles mid-demo. |
| **Voice** | Works *with* any mode above, at any time. Voice commands take priority for about three seconds. |

Keyboard shortcuts: `Space` open/close the hand · `F` presentation mode · `1` `2` `3` switch layouts · `H` hand mode · `A` auto mode.

The Control card also has three switches that change how the hand maps to the arm: **Invert X**, **Invert Y**, and **Closer = extend** (by default bringing your hand closer to the camera retracts the arm; this flips it). **Background** in the camera card turns on person segmentation with a clean studio backdrop.

The arm picks up the coloured balls: bring the hand close to one, close your hand, and it sticks. Open your hand to drop it.

## Voice commands

Press **Start mic** in the Voice control card, then speak normally:

| You say | Action |
| --- | --- |
| يمين / شمال | Rotate the base right or left |
| فوق / تحت | Raise or lower the arm |
| قدّم / رجّع | Extend or retract the reach |
| افتح / اقفل | Open or close the hand |
| التقط | Close the hand and pick up a ball |
| توقّف | Freeze the arm |
| الوضع التلقائي | Back to auto mode |

- The recognised words and the resulting action appear in the command log with a timestamp.
- Anything unclear moves nothing. The log shows `not understood · no movement`.
- Speech recognition needs an internet connection (the browser sends audio to the speech service). Hand, mouse and auto mode work fully offline.
- Voice recognition runs in Chrome and Edge. Safari and Firefox do not support it; the card shows the reason and the rest of the app keeps working.
- If the microphone is denied or offline, the card shows a clear message and the other controls keep working. Nothing crashes.

## Requirements and compatibility

- Any laptop with a camera and a recent Chrome, Edge or Firefox. No GPU required.
- Python 3.7+ is used only as a local static file server, using the standard library. There is nothing to install.
- `three.js` is bundled locally in `vendor/`, so the 3D scene loads with no network access.
- Hand tracking is plain JavaScript pixel analysis on a 160×120 copy of the frame. It needs no model download and no CDN.
- Background removal uses MediaPipe Selfie Segmentation, bundled in `vendor/selfie/` (about 12 MB), so it also runs offline. If the model cannot start, the panel falls back to the normal camera picture and everything else keeps working.

## How it works

1. **Camera** — the browser reads the video stream and, about 30 times a second, draws it into a canvas.
2. **Skin segmentation** — every pixel is converted to YCbCr and tested against a skin-tone range, producing a mask.
3. **Largest connected component** — a flood fill picks the biggest blob, then computes its centre, its size, and how densely it fills its bounding box. That gives the hand's position and whether it is open or closed.
4. **Smoothing** — an exponential moving average removes jitter from the position and the openness value.
5. **Inverse kinematics** — the target height and reach become shoulder and elbow angles through the law of cosines; the base rotation, the wrist and the hand follow.
6. **Rendering** — three.js draws the arm with metallic materials, a key light, rim light and shadows.

No frame ever leaves the machine. Nothing is uploaded.

## Project structure

```
robot-arm/
├─ app.py                  Local static server (standard library only)
├─ index.html              Interface markup
├─ css/style.css           Three layouts (1 / 2 / 3) and the presentation mode
├─ js/arm.js               three.js scene, robotic hand, inverse kinematics
├─ js/handtrack.js         Camera capture, hand tracking, background compositing
├─ js/bg.js                Person segmentation (MediaPipe) for the clean background
├─ js/voice.js             Arabic speech recognition and command parsing
├─ js/app.js               Wiring: modes, command log, control loop
├─ vendor/three.min.js     three.js r150 (bundled, offline)
├─ vendor/selfie/          MediaPipe Selfie Segmentation (bundled, offline)
├─ docs/                   Screenshots used by this README
├─ PRESENTATION-PLAN.ar.md Presentation script and expected questions (Arabic)
└─ README.ar.md            Arabic version of this README
```

## Troubleshooting

**The camera does not start.** Press **Hand** again to restart it. Close any other app that is using the camera (Zoom, Teams, Photo Booth). Check that the browser has camera permission.

**The hand is not detected.** Put the light in front of you, not behind. Keep the background away from your skin tone (a plain wall works best). Watch the tracking confidence meter under the camera preview; above 40% is reliable.

**The arm moves but the hand does not close.** Open your hand fully in front of the camera, then close it. The threshold is deliberately wide so partial gestures do not trigger a grab.

**Voice does nothing.** Check for internet, use Chrome, and press **Start mic** again. The card shows `LISTENING` when the microphone is live.

**Everything is slow.** Close other browser tabs and make the window smaller. The renderer lowers its quality automatically on weaker machines.

## Credits

- [three.js](https://threejs.org/) r150, MIT licensed, bundled in `vendor/`.
- Web Speech API for Arabic speech recognition, provided by the browser.
