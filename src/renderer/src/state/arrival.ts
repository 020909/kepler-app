/**
 * Launch, moment 1: "open this episode at this second" handed from one station to the next.
 *
 * Data's quality line knows the episode and the second a problem starts; Visualise owns the
 * playhead. The request waits here until Visualise has its rows, then is taken once.
 */
let pending: { readonly episode: number; readonly seconds: number; readonly why: string | null } | null = null;

export function requestArrival(episode: number, seconds: number, why: string | null = null): void {
  pending = { episode, seconds: Math.max(0, seconds), why };
}

export function takeArrival(): { readonly episode: number; readonly seconds: number; readonly why: string | null } | null {
  const taken = pending;
  pending = null;
  return taken;
}
