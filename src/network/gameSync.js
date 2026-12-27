// Firebase relay transport. Host simulates; guest sends inputs and receives snapshots.
export function createGameSync(session, isHost, callbacks) {
  const stopInput = isHost ? session.listenInput((data, uid) => callbacks.onInput?.(data, uid)) : null;
  const stopState = !isHost ? session.listenState(state => callbacks.onState?.(state)) : null;
  return {
    sendInput(data) { if (!isHost) session.sendInput(data); },
    broadcastState(data) { if (isHost) session.broadcastState(data); },
    event(data) { if (isHost && data?.type === 'complete') session.broadcastState({ players: session.latestPlayers || {}, complete: true }); },
    dispose() { stopInput?.(); stopState?.(); }
  };
}
