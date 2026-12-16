// A server-calibrated clock: the phone's own clock plus a measured offset.
// The offset is kept relative to the wall clock, because a phone's monotonic timer can stop
// while the screen is locked. A monotonic anchor would then fall behind by the whole sleep.
export function createClock(wall = Date.now) {
  let offset = 0, calibrated = false;
  return {
    now: () => wall() + offset,
    get calibrated() { return calibrated; },
    /** serverTime: server time read at the middle of the request; sent/received: wall-clock times. */
    calibrate(serverTime, sent, received) {
      if (!Number.isFinite(serverTime) || received < sent || received - sent > 5000) return false;
      offset = serverTime + (received - sent) / 2 - received;
      calibrated = true;
      return true;
    },
    /** A received server event happened at serverTime, so "now" cannot be earlier than that. */
    atLeast(serverTime) {
      if (!Number.isFinite(serverTime) || this.now() >= serverTime) return false;
      offset += serverTime - this.now();
      return true;
    },
    /** Rough fallback when calibration failed: align to a server time the page has just received. */
    align(serverTime, latency = 400) {
      if (calibrated || !Number.isFinite(serverTime)) return false;
      offset = serverTime + latency - wall();
      return true;
    }
  };
}
// Firestore gives nanoseconds ("...:05.123456789Z"). Not every browser parses more than three digits.
export function parseServerTime(text) {
  if (typeof text !== "string") return NaN;
  return Date.parse(text.replace(/(\.\d{3})\d+/, "$1"));
}
