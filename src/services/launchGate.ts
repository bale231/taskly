// Segnale "la prima schermata è pronta" per l'animazione di avvio
// (LaunchAnimation): RootNavigator lo emette in onReady, l'animazione lo
// aspetta prima di dissolversi sulla Home.
let ready = false;
const listeners = new Set<() => void>();

export function markLaunchReady() {
  if (ready) return;
  ready = true;
  listeners.forEach((l) => l());
}

// Animazione di avvio finita e smontata: da qui l'app è davvero a schermo
// (le guide aspettano questo segnale prima di partire).
let done = false;
const doneListeners = new Set<() => void>();

export function markLaunchDone() {
  if (done) return;
  done = true;
  doneListeners.forEach((l) => l());
}

export function onLaunchDone(cb: () => void) {
  if (done) {
    cb();
    return () => {};
  }
  doneListeners.add(cb);
  return () => {
    doneListeners.delete(cb);
  };
}

export function isLaunchReady() {
  return ready;
}

export function onLaunchReady(cb: () => void) {
  if (ready) {
    cb();
    return () => {};
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
