# WAYFARER — Firebase Relay Prototype v0.2

A browser-based, two-player cooperative first-person prototype. One player can be assigned limited vision while the other guides them through **The Long Road**. The frontend is static and can be hosted on GitHub Pages.

## Architecture

- **GitHub Pages:** static frontend hosting.
- **Three.js:** low-poly first-person forest environment.
- **Firebase Anonymous Authentication:** assigns each browser a Firebase UID.
- **Firebase Realtime Database:** room creation/joining, presence, lobby, public directory, text chat, guest input relay and host state snapshots.
- **Host-authoritative simulation:** the host browser validates/simulates both players; guest sends compact input messages.
- **LocalStorage:** settings and level progression.
- **WebRTC/TURN:** not required for room connection, text chat or gameplay. Voice chat is intentionally disabled in this build because Firebase Realtime Database is not a TURN/media relay.

This architecture avoids direct peer-to-peer connectivity for the core game. Two devices on different networks connect independently to Firebase over HTTPS/WebSocket; Firebase relays their game messages. This should avoid the SDP/ICE failure from v0.1, subject to Firebase setup, internet access, security rules and quotas. It is not a guarantee of zero latency or uninterrupted service.

## Included gameplay and features

- Main menu: create room, join room by six-character code, public rooms and settings.
- Two-player room cap, anonymous identity, ready/unready, host-only level/blind selection, lobby state and room code.
- Firebase text chat.
- Firebase-relayed gameplay: guest input is written to RTDB; host simulates both players and publishes snapshots at approximately 10 Hz.
- Level 1: The Long Road, low-poly forest, first-person camera, WASD, mouse look, sprint, jump, collision and cooperative finish.
- Blind player has a narrow field of view and misted vignette.
- Levels 2–10 remain locked placeholders.
- Voice chat is visibly marked unavailable rather than presenting a non-working microphone button.

## Important limitations

1. **Firebase is not a dedicated real-time game server.** RTDB is used as a small-prototype message relay. Around 10 snapshots/second is a starting point, not a service guarantee. Latency and bandwidth depend on network conditions and Firebase quotas.
2. **Spark is not unlimited.** Realtime Database Spark limits currently include 1 GB stored data and 10 GB/month downloaded data, with a simultaneous-connection cap. Check the current Firebase pricing/limits page before broader testing. Keep rooms short, messages small and snapshot rate modest.
3. **No TURN service is included or needed for core gameplay.** Voice chat is disabled because Firebase does not relay WebRTC microphone media. Enabling voice later requires a separate TURN/media path or a different voice provider.
4. **Host-authoritative is not cheat-proof.** The host browser runs the simulation; a determined user can modify client code.
5. **Presence cleanup:** Firebase `onDisconnect` removes presence and frees the guest slot when a guest disconnects; host disconnect marks the room closed. Public room records use `onDisconnect` cleanup and a two-minute display expiry. A stale private room record may remain in the database after unusual disconnects; its random code is not listed publicly.
6. **Reconnect:** this prototype handles live disconnect state but does not implement robust session restoration after a full page reload. Rejoin with a newly created room if a room gets stuck.
7. **Progression is local.** Each device saves its own unlocked level state.

## Firebase setup (your existing project)

The supplied web configuration is already placed in `firebase-config.js`. These web config values are public client identifiers, not Admin credentials. Never add a Firebase service-account JSON, Admin SDK key, database admin token or private key to this project or GitHub.

1. Open [Firebase Console](https://console.firebase.google.com/) and select your existing project `tryingnewgame-57ac1`.
2. In **Build → Authentication → Get started → Sign-in method**, enable **Anonymous** and save.
3. In **Build → Realtime Database**, create the database if it does not exist. The configured database URL uses the `asia-southeast1` region.
4. Open Realtime Database → **Rules**. Replace the rules with the complete contents of `database.rules.json` and click **Publish**.
5. In **Authentication → Settings → Authorized domains**, add your GitHub Pages hostname (for the current repo, `kadduuu-67.github.io`) if it is not already present. `localhost` is normally present for local testing.
6. No Analytics SDK is initialized; the measurement ID is retained in the config but Analytics is not needed for the game.
7. Do not use Test mode or public read/write rules. The supplied rules require authenticated users, limit room slots to host/guest, restrict gameplay input writes to the guest and game-state writes to the host, and keep private room codes out of the public directory.

### Security model notes

- All clients must sign in anonymously before database access.
- Room codes are six characters and private rooms are not written to `publicRooms`.
- RTDB room reads require authentication; room membership and write paths are constrained by rules. A room code is an invitation, not a cryptographic secret; do not put sensitive personal information in chat.
- Public directory records contain only public room metadata (code, host display name, count, status and owner UID).
- Firebase web config is not a secret. Security Rules are the access-control boundary.

## Local testing

Do not open `index.html` with `file://`.

### Python

```bash
cd wayfarer
python -m http.server 8080
```

Open `http://localhost:8080` in two browsers/devices on the same LAN. For a phone to access your laptop's local server, both must be on the same Wi-Fi and you must use the laptop's LAN IP and allow the local firewall port; alternatively test after GitHub Pages deployment.

### Automated checks

```bash
npm test
```

Node.js 18+ is recommended. There is no build step. Three.js and Firebase SDK modules load from public CDNs, so an internet connection is required.

## GitHub Pages deployment

1. Extract the ZIP.
2. Upload the **contents** of the `wayfarer` folder to the repository root, so `index.html` is at the root.
3. Commit to `main`.
4. Open repository **Settings → Pages**.
5. Select **Deploy from a branch**, branch `main`, folder `/ (root)`, then Save.
6. Wait for the deployment and open `https://kadduuu-67.github.io/test/` (if using the existing `kadduuu-67/test` repository).
7. Confirm `kadduuu-67.github.io` is in Firebase Authentication authorized domains.

## Two-device test procedure

1. Open the deployed URL on the host device and choose **Create Room**. Private is fine; public is only needed to test the directory.
2. Copy the six-character room code.
3. Open the same URL on a second device, preferably using a different network (laptop Wi-Fi and phone mobile data), and choose **Join Room**.
4. Both players should appear in the lobby. Each presses Ready.
5. Host selects Level 1, chooses who is blind, then starts.
6. Move on both devices. Guest movement should be simulated by the host and reflected in the host's and guest's view.
7. Try text chat.

Unlike v0.1, the room and gameplay paths do not require WebRTC peer discovery, SDP negotiation, ICE candidates or TURN. If the guest cannot join, inspect Firebase Console → Realtime Database → Usage and browser DevTools Console/Network for `PERMISSION_DENIED`, `auth/operation-not-allowed`, blocked Firebase SDK requests, or incorrect database URL.

## Controls

- **W / A / S / D** — move
- **Mouse** — look (click the game view to capture pointer)
- **Shift** — sprint
- **Space** — jump
- **Escape** — release pointer

## What has and has not been tested

Automated local checks can verify JavaScript syntax, import paths, rules JSON parsing, ZIP integrity and pure movement logic. This environment cannot authenticate against your private Firebase project, run two real browser devices or inspect your Firebase console. Therefore Firebase permissions, cross-network room joining, real-time state relay, GitHub Pages hosting and game completion still require your test. The project does not claim those end-to-end checks have already passed.

## Troubleshooting

### `auth/operation-not-allowed`
Enable Anonymous sign-in in Firebase Authentication.

### `PERMISSION_DENIED`
Publish `database.rules.json` exactly as supplied. Check that both devices use the same project/database URL and are signed in anonymously.

### `Room not found`
Check the six-character code, confirm the host successfully created the room, and make sure both devices are on the current deployment.

### `This room already has two players`
A guest slot may still be occupied. Have the current guest use Leave room, or create a fresh room code. A hard browser crash should trigger Firebase `onDisconnect`, but transient connectivity can delay cleanup.

### Guest joins but doesn't move in host view
Check DevTools for permission errors under `rooms/{code}/input` and `rooms/{code}/gameState`. The guest may write only their own input; only the host can write game snapshots.

### Voice chat
Voice is intentionally disabled. It is not required for gameplay or text chat. Do not expect a microphone connection in this version.

### High latency or quota use
This is a prototype relay. Avoid multiple rooms and long sessions while testing. The game sends compact movement inputs and snapshots at roughly 10 Hz; Firebase download usage increases with every connected listener.

## Project structure

```text
wayfarer/
├── index.html
├── style.css
├── firebase-config.js
├── database.rules.json
├── README.md
├── package.json
├── tests/
│   └── smoke.test.js
└── src/
    ├── main.js
    ├── app.js
    ├── config.js
    ├── network/
    │   ├── firebase.js
    │   ├── signaling.js
    │   ├── room.js
    │   ├── directory.js
    │   ├── gameSync.js
    │   ├── chat.js
    │   └── voice.js
    ├── game/
    │   ├── level1.js
    │   ├── gameManager.js
    │   ├── player.js
    │   └── progression.js
    └── ui/
        ├── common.js
        ├── menu.js
        ├── lobby.js
        ├── settings.js
        └── gameUI.js
```
