export const MUMBAI: [number, number] = [19.076, 72.8777];

export class LocationError extends Error {}

export function currentPosition(timeoutMs = 10_000): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new LocationError('This browser cannot share your location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      (e) =>
        reject(
          new LocationError(
            e.code === e.PERMISSION_DENIED
              ? 'Location access is blocked. Allow it in your browser settings, or place the pin by hand.'
              : 'Could not get your location. Place the pin by hand.',
          ),
        ),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
    );
  });
}

/** Reverse geocode via OpenStreetMap Nominatim (no key). Returns a short street label. */
export async function streetName(lat: number, lon: number): Promise<string | null> {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${lat}&lon=${lon}`,
      { headers: { 'Accept-Language': 'en' } },
    );
    if (!r.ok) return null;
    const d = (await r.json()) as { address?: Record<string, string> };
    const a = d.address ?? {};
    const parts = [a.road ?? a.pedestrian ?? a.neighbourhood, a.suburb ?? a.city_district].filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  } catch {
    return null;
  }
}
