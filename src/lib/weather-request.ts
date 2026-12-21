/**
 * Reads a weather route of our own server and, when the server cannot reach
 * Open-Meteo (502), asks Open-Meteo from this phone instead. The free limit
 * counts per network address: the server shares its address with other
 * Cloudflare sites and often finds the limit used up, a phone has its own.
 *
 * `direct` should import its code lazily, so it costs nothing until needed.
 * It must round the coordinates: the provider needs no exact position.
 */
export async function requestWeather<Body extends object>(
  url: string,
  direct: () => Promise<Body>,
  failureMn: string,
  init?: RequestInit,
): Promise<Body> {
  const response = await fetch(url, init);
  if (response.ok) return await response.json() as Body;
  const { error } = await response.json().catch(() => ({})) as { error?: string };
  const message = error ?? failureMn;
  if (response.status !== 502) throw new Error(message);
  try {
    const body = await direct();
    // `direct` does not take the signal, so a late answer is dropped here.
    init?.signal?.throwIfAborted();
    return body;
  } catch {
    throw new Error(message);
  }
}

/** ~1 km: enough for a model with cells several km wide, without giving away an exact place. */
export function roundedKm(degrees: number): number {
  return Math.round(degrees * 100) / 100;
}
