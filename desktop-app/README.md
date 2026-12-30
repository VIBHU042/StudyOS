# StudyOS Desktop Blocker Agent (Future Windows `.exe`)

This folder documents the shared sync contract for a future lightweight Windows `.exe` companion app (Tauri or Node system-tray agent). It is cleanly isolated and adds zero overhead to Render or Android APK builds.

## Shared Contract
See [`blocker-contract.json`](./blocker-contract.json).

1. **Authenticate** using the user's StudyOS session token / cookie.
2. **Subscribe / Poll**:
   - Initial sync: `GET https://studyos-1-t3e9.onrender.com/api/focus/blocker`
   - Real-time updates: Socket.IO event `blocker:updated` on the authenticated user channel (`user:<id>`)
3. **Enforce on Windows** when `blocker.enabled === true` and `new Date(blocker.activeFocusUntil) > Date.now()`:
   - **Desktop Apps (`blockedDesktopApps`):** Monitor running processes (e.g., `Discord.exe`, `VALORANT.exe`) and minimize/terminate distracted apps with a StudyOS Focus Shield toast.
   - **System-Wide Websites (`blockedWebsites`):** Write a clearly marked `# STUDYOS-BEGIN` ... `# STUDYOS-END` block into `C:\Windows\System32\drivers\etc\hosts`, flushing DNS on toggle and always restoring on session end or app exit.
