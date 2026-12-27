// Voice is deliberately disabled in the Firebase-relay prototype. Firebase carries
// game/chat traffic, but it is not a TURN service and does not relay microphone media.
export class VoiceChat {
  constructor(_room, onStatus = () => {}) { this.onStatus = onStatus; this.muted = false; this.volume = 0.8; }
  async enable() {
    const message = 'Voice chat is not available in this build. Gameplay and text chat use Firebase and do not need WebRTC/TURN.';
    this.onStatus('Voice unavailable — no TURN service configured');
    throw new Error(message);
  }
  setMuted(value) { this.muted = Boolean(value); }
  setVolume(value) { this.volume = value; }
  close() {}
}
