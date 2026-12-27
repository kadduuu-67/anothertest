import { getFirebase } from './firebase.js';
import { MAX_PLAYERS } from '../config.js';
import { VoiceChat } from './voice.js';

export class RoomSession {
  constructor({ roomCode, isHost, name, isPublic = false }) {
    this.roomCode = roomCode.toUpperCase();
    this.isHost = isHost;
    this.name = name;
    this.isPublic = isPublic;
    this.players = [];
    this.listeners = new Set();
    this.ready = false;
    this.level = 1;
    this.blindPeerId = null;
    this.status = 'connecting';
    this.closed = false;
    this.unsubs = [];
    this.voice = new VoiceChat(null, status => this.onVoiceStatus?.(status));
    this.chat = { send: (text, playerName) => this.sendChat(text, playerName) };
    this._inputSeq = 0;
    this._started = false;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.snapshot()); }
  snapshot() {
    return { roomCode: this.roomCode, isHost: this.isHost, name: this.name, players: this.players.map(p => ({ ...p })), ready: this.ready, level: this.level, blindPeerId: this.blindPeerId, status: this.status, peerId: this.uid };
  }

  async connect() {
    const m = await getFirebase();
    this.fb = m;
    this.uid = m.auth.currentUser.uid;
    this.roomRef = m.ref(m.db, `rooms/${this.roomCode}`);
    this.metaRef = m.ref(m.db, `rooms/${this.roomCode}/meta`);
    this.playersRef = m.ref(m.db, `rooms/${this.roomCode}/players`);
    this.presenceRef = m.ref(m.db, `rooms/${this.roomCode}/presence/${this.uid}`);

    if (this.isHost) await this.createRoom();
    else await this.joinRoom();

    await m.onDisconnect(this.presenceRef).remove();
    await m.set(this.presenceRef, true);

    // Host crash/close marks the room closed server-side when Firebase detects disconnect.
    if (this.isHost) await m.onDisconnect(this.metaRef).update({ status: 'closed' });
    else {
      await m.onDisconnect(m.ref(m.db, `rooms/${this.roomCode}/guestUid`)).set(null);
      await m.onDisconnect(m.ref(m.db, `rooms/${this.roomCode}/players/${this.uid}`)).remove();
    }

    this.roomData = { hostUid: this.isHost ? this.uid : null, guestUid: null, meta: {}, players: {}, presence: {} };
    this.unsubs.push(m.onValue(m.ref(m.db, `rooms/${this.roomCode}/hostUid`), snap => { this.roomData.hostUid = snap.val(); this.handleRoomData(); }));
    this.unsubs.push(m.onValue(m.ref(m.db, `rooms/${this.roomCode}/guestUid`), snap => { this.roomData.guestUid = snap.val(); this.handleRoomData(); }));
    this.unsubs.push(m.onValue(this.metaRef, snap => { this.roomData.meta = snap.val() || {}; this.handleRoomData(); }));
    this.unsubs.push(m.onValue(this.playersRef, snap => { this.roomData.players = snap.val() || {}; this.handleRoomData(); }));
    this.unsubs.push(m.onValue(m.ref(m.db, `rooms/${this.roomCode}/presence`), snap => { this.roomData.presence = snap.val() || {}; this.handleRoomData(); }));
    const chatQuery = m.query(m.ref(m.db, `rooms/${this.roomCode}/chat`), m.limitToLast(50));
    this.unsubs.push(m.onChildAdded(chatQuery, child => {
      const message = child.val();
      if (message && typeof message.text === 'string') this.onChat?.({ ...message, id: child.key });
    }));

    if (this.isHost && this.isPublic) {
      const { publishRoom } = await import('./directory.js');
      this.directoryUpdate = await publishRoom({ code: this.roomCode, hostName: this.name, playerCount: 1 });
      await m.onDisconnect(m.ref(m.db, `publicRooms/${this.roomCode}`)).remove();
      this.directoryHeartbeat = setInterval(() => this.updateDirectory(), 45000);
    }

    this.status = this.isHost ? 'waiting' : 'connected';
    this.emit();
    return this;
  }

  async createRoom() {
    const m = this.fb;
    const existing = await m.get(this.roomRef);
    if (existing.exists()) throw new Error('That room code is already in use. Create another room.');
    const now = Date.now();
    await m.set(m.ref(m.db, `rooms/${this.roomCode}/hostUid`), this.uid);
    await m.set(this.metaRef, { createdAt: now, updatedAt: now, status: 'lobby', level: 1, blindPeerId: null, hostName: this.name });
    await m.set(m.ref(m.db, `rooms/${this.roomCode}/players/${this.uid}`), { uid: this.uid, name: this.name, role: 'host', ready: false, joinedAt: now });
  }

  async joinRoom() {
    const m = this.fb;
    const roomSnap = await m.get(this.roomRef);
    if (!roomSnap.exists()) throw new Error('Room not found. Check the six-character code and try again.');
    const data = roomSnap.val();
    if (data.meta?.status === 'closed' || data.meta?.status === 'playing') throw new Error('This room is no longer accepting players.');
    if (!data.hostUid) throw new Error('This room is still being created. Try again in a moment.');
    const guestRef = m.ref(m.db, `rooms/${this.roomCode}/guestUid`);
    const claim = await m.runTransaction(guestRef, current => current == null || current === this.uid ? this.uid : undefined, { applyLocally: false });
    if (!claim.committed) throw new Error('This room already has two players.');
    const hostPresence = await m.get(m.ref(m.db, `rooms/${this.roomCode}/presence/${data.hostUid}`));
    if (!hostPresence.exists()) {
      await m.set(guestRef, null);
      throw new Error('The host is no longer connected. Ask them to create a new room.');
    }
    await m.set(m.ref(m.db, `rooms/${this.roomCode}/players/${this.uid}`), { uid: this.uid, name: this.name, role: 'guest', ready: false, joinedAt: Date.now() });
  }

  handleRoomData() {
    if (this.closed || !this.roomData) return;
    const data = this.roomData;
    const meta = data.meta || {};
    if (!this.isHost && meta.status === 'closed') { this.status = 'host-disconnected'; this.emit(); this.onHostLeave?.(); return; }
    this.level = Number(meta.level || 1);
    this.blindPeerId = meta.blindPeerId || null;
    const rawPlayers = data.players || {};
    const presence = data.presence || {};
    this.players = Object.values(rawPlayers).map(p => ({
      peerId: p.uid,
      name: p.name || 'Wayfarer',
      ready: Boolean(p.ready),
      connected: Boolean(presence[p.uid]),
      host: p.role === 'host'
    })).filter(p => p.host || p.peerId === data.guestUid || p.peerId === data.hostUid).slice(0, MAX_PLAYERS);
    const mine = rawPlayers[this.uid];
    if (mine) { this.name = mine.name || this.name; this.ready = Boolean(mine.ready); }
    this.status = meta.status === 'playing' ? 'playing' : (this.players.length > 1 ? 'connected' : 'waiting');
    if (this.isHost) this.updateDirectory({ playerCount: this.players.length, status: meta.status === 'playing' ? 'playing' : 'lobby' });
    if (!this.isHost && meta.status === 'playing' && meta.gameConfig && !this._started) {
      this._started = true;
      this.onStart?.(meta.gameConfig);
    }
    this.emit();
  }

  async setName(name) {
    this.name = String(name).trim().slice(0, 18) || 'Wayfarer';
    await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/players/${this.uid}/name`), this.name);
    if (this.isHost) { await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/meta/hostName`), this.name); this.updateDirectory({ hostName: this.name }); }
  }
  async setReady(value) {
    this.ready = Boolean(value);
    await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/players/${this.uid}/ready`), this.ready);
    this.emit();
  }
  async setLevel(level) {
    if (!this.isHost || level !== 1) return;
    this.level = level;
    await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/meta/level`), level);
    this.emit();
  }
  async setBlind(peerId) {
    if (!this.isHost) return;
    this.blindPeerId = peerId;
    await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/meta/blindPeerId`), peerId);
    this.emit();
  }
  async start() {
    if (!this.isHost) return;
    const connected = this.players.length === 2 && this.players.every(p => p.connected && p.ready);
    if (!connected) return;
    const config = { level: this.level, blindPeerId: this.blindPeerId || 'none', hostPeerId: this.uid, players: this.players };
    await this.fb.update(this.metaRef, { status: 'playing', gameConfig: config, updatedAt: Date.now() });
    this._started = true;
    this.updateDirectory({ status: 'playing', playerCount: 2 });
    this.onStart?.(config);
  }

  async sendChat(text, name) {
    const clean = String(text || '').trim().slice(0, 240);
    if (!clean) return;
    const ref = this.fb.push(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/chat`));
    await this.fb.set(ref, { uid: this.uid, name: String(name || this.name).slice(0, 18), text: clean, at: Date.now() });
  }

  async sendInput(data) {
    if (this.isHost || this.closed) return;
    const payload = { forward: Number(data.forward) || 0, right: Number(data.right) || 0, sprint: Boolean(data.sprint), jump: Boolean(data.jump), seq: ++this._inputSeq, at: Date.now() };
    await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/input/${this.uid}`), payload).catch(error => this.onNetworkError?.(error));
  }
  listenInput(callback) {
    if (!this.isHost) return () => {};
    return this.fb.onValue(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/input`), snap => {
      const all = snap.val() || {};
      const guestUid = this.players.find(p => !p.host)?.peerId;
      if (guestUid && all[guestUid]) callback(all[guestUid], guestUid);
    });
  }
  broadcastState(state) {
    if (!this.isHost || this.closed) return;
    this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/gameState`), { ...state, at: Date.now() }).catch(error => this.onNetworkError?.(error));
  }
  listenState(callback) {
    if (this.isHost) return () => {};
    return this.fb.onValue(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/gameState`), snap => { if (snap.exists()) callback(snap.val()); });
  }
  updateDirectory(patch = {}) { this.directoryUpdate?.(patch); }

  async close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.directoryHeartbeat);
    for (const unsub of this.unsubs) { try { unsub(); } catch {} }
    try {
      if (this.isHost) {
        await this.fb.update(this.metaRef, { status: 'closed', updatedAt: Date.now() });
        await this.fb.remove(this.presenceRef);
        if (this.isPublic) { const { removePublicRoom } = await import('./directory.js'); await removePublicRoom(this.roomCode); }
      } else {
        await this.fb.set(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/guestUid`), null);
        await this.fb.remove(this.fb.ref(this.fb.db, `rooms/${this.roomCode}/players/${this.uid}`));
        await this.fb.remove(this.presenceRef);
      }
    } catch (error) { console.warn('Room cleanup:', error); }
    this.voice?.close();
    this.listeners.clear();
  }
}
