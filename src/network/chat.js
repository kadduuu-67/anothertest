// Text chat is relayed through Firebase Realtime Database by RoomSession.
export function setupChat(session, onMessage) {
  session.onChat = onMessage;
  return { send: (text, name) => session.sendChat(text, name) };
}
