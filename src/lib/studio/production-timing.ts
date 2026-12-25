// Speed is signed, in viewport heights per second.
export function readingWindow(speed: number, freeMiB = Infinity, busy = false) {
  if (busy || freeMiB < 1024 || speed < 0) return 0;
  if (freeMiB < 2048 || speed < 0.5) return 1;
  return speed < 2 ? 2 : 3;
}

export function renderRange(samples: number[], remaining: number): [number, number] | null {
  const valid = samples.filter(ms => Number.isFinite(ms) && ms > 0).slice(-12);
  if (valid.length < 3 || remaining < 1) return null;
  return [Math.floor(Math.min(...valid) * remaining / 1000), Math.ceil(Math.max(...valid) * remaining / 1000)];
}
