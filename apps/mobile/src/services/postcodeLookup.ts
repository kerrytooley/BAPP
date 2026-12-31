import { isBlank, validatePostcode, type Coordinates } from "@bapp/domain";

/** Overridden by e2e builds, which use a local copy of the service. */
const BASE_URL = process.env.EXPO_PUBLIC_POSTCODES_URL || "https://api.postcodes.io";
const TIMEOUT_MS = 5000;
// The furthest postcodes.io searches. Remote sites can be well away from an address.
const SEARCH_RADIUS_METRES = 2000;

interface PostcodeResult { postcode: string; latitude: number | null; longitude: number | null }

// Commercial use of Northern Ireland postcode data needs a paid licence.
const isNorthernIreland = (postcode: string) => /^BT\d/i.test(postcode.trim());

/** Null for any failure: the lookup is a convenience, and the admin can always do without it. */
async function request<T>(path: string): Promise<T | null> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(`${BASE_URL}${path}`, { signal: abort.signal });
        if (!response.ok) return null;
        return ((await response.json()) as { result: T | null }).result ?? null;
    } catch {
        // Not logged: the error can include the URL, and so the site's location.
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** The centre of a full postcode. */
export async function findPostcode(postcode: string): Promise<Coordinates | null> {
    if (isBlank(postcode) || validatePostcode(postcode) || isNorthernIreland(postcode)) return null;
    const found = await request<PostcodeResult>(`/postcodes/${encodeURIComponent(postcode.trim())}`);
    // Some valid postcodes have no location on record.
    if (found?.latitude == null || found.longitude == null) return null;
    return { latitude: found.latitude, longitude: found.longitude };
}

/** The postcode closest to a point, or null when there is none nearby. */
export async function nearestPostcode({ latitude, longitude }: Coordinates): Promise<string | null> {
    const found = await request<PostcodeResult[]>(
        `/postcodes?lon=${longitude}&lat=${latitude}&limit=1&radius=${SEARCH_RADIUS_METRES}`,
    );
    const postcode = found?.[0]?.postcode;
    return postcode && !isNorthernIreland(postcode) ? postcode : null;
}
