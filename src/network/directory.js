import { getFirebase } from './firebase.js';

export async function publishRoom(room) {
  const m = await getFirebase();
  const ref = m.ref(m.db, `publicRooms/${room.code}`);
  const existing = await m.get(ref);
  if (existing.exists() && existing.val()?.ownerId !== m.auth.currentUser.uid) throw new Error('That public room code is already listed. Create another room.');
  const record = { code: room.code, hostName: room.hostName, playerCount: room.playerCount || 1, status: 'lobby', updatedAt: Date.now(), ownerId: m.auth.currentUser.uid };
  await m.set(ref, record);
  return async (patch = {}) => {
    try { await m.update(ref, { ...patch, updatedAt: Date.now() }); }
    catch (error) { console.warn('Directory update failed', error); }
  };
}

export async function removePublicRoom(code) {
  try {
    const m = await getFirebase();
    const ref = m.ref(m.db, `publicRooms/${code}`);
    const snap = await m.get(ref);
    if (snap.exists() && snap.val()?.ownerId === m.auth.currentUser.uid) await m.remove(ref);
  } catch (error) { console.warn('Room directory cleanup failed', error); }
}

export async function listPublicRooms() {
  const m = await getFirebase();
  const snap = await m.get(m.ref(m.db, 'publicRooms'));
  const now = Date.now();
  const rooms = [];
  snap.forEach(child => {
    const room = child.val();
    if (room?.code === child.key && room.updatedAt && now - room.updatedAt <= 120000) rooms.push(room);
  });
  return rooms.sort((a, b) => (a.status === 'lobby' ? 0 : 1) - (b.status === 'lobby' ? 0 : 1));
}
