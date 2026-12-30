# StudyOS Focus Blocker — Chrome & Edge Extension (Manifest V3)

Automatically blocks distracting websites on your PC/laptop whenever your StudyOS Focus Timer is running.

## Install in 3 Steps
1. Open `chrome://extensions` (or `edge://extensions`) in your browser.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `browser-extension/` folder.

## How It Works
- Keep StudyOS open at `https://studyos-1-t3e9.onrender.com`.
- Configure your blocked domains in **Settings → Focus Blocker**.
- When you start a Focus Timer, StudyOS sends a `STUDYOS_BLOCKER_SYNC` message to the extension, activating dynamic `declarativeNetRequest` redirects immediately and unlocking automatically when your timer ends.
