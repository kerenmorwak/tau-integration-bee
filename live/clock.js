// A monotonic, server-calibrated clock. Changing a phone's wall clock does not change its timer.
export function createClock(wall = Date.now, monotonic = () => performance.now()) {
  let anchorTime = wall(), anchorTick = monotonic();
  return {
    now: () => anchorTime + monotonic() - anchorTick,
    calibrate(serverTime, sent, received) {
      if (!Number.isFinite(serverTime) || received < sent || received - sent > 5000) return false;
      anchorTime = serverTime + (received - sent) / 2;
      anchorTick = received;
      return true;
    }
  };
}
