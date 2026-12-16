// Browsers may refuse the request; the organizer should still keep the laptop plugged in.
let lock = null;
async function keepAwake() {
  if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerdown', keepAwake);
keepAwake();
