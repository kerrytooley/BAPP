import type { Coordinates } from "@bapp/domain";
import { locatePostcodeArea } from "@utils/surveyTimes";
import { findPostcode } from "@services/postcodeLookup";

export interface MapView {
    centre: Coordinates;
    zoom: number;
}

/** What the map shows once it has settled. */
export interface MapRegion {
    centre: Coordinates;
    /** Degrees of latitude from the top of the map to the bottom. */
    latitudeSpan: number;
}

const PIN_ZOOM = 17;
const POSTCODE_ZOOM = 16;
const AREA_ZOOM = 13;
const NORTHERN_IRELAND: MapView = { centre: { latitude: 54.6, longitude: -6.7 }, zoom: 7.5 };
const UNITED_KINGDOM: MapView = { centre: { latitude: 54.6, longitude: -3.4 }, zoom: 5 };

/** About 1.7 km from top to bottom, where single buildings can be made out. */
const MAX_LATITUDE_SPAN = 0.015;
/** About 5 m. The map can settle a hair away from where it was asked to open. */
const MOVED_DEGREES = 0.00005;

/** Where to open the map: the saved pin, else the best guess from the postcode. */
export async function openingView(pin: Coordinates | null, postcode: string): Promise<MapView> {
    if (pin) return { centre: pin, zoom: PIN_ZOOM };
    const exact = await findPostcode(postcode);
    if (exact) return { centre: exact, zoom: POSTCODE_ZOOM };
    const area = locatePostcodeArea(postcode);
    if (area) return { centre: area, zoom: AREA_ZOOM };
    return /^\s*BT\d/i.test(postcode) ? NORTHERN_IRELAND : UNITED_KINGDOM;
}

/** Why the current map position can't be used yet, or null when it can. */
export function placementHint(opening: MapView, region: MapRegion | null): string | null {
    const moved = !!region && (
        Math.abs(region.centre.latitude - opening.centre.latitude) > MOVED_DEGREES
        || Math.abs(region.centre.longitude - opening.centre.longitude) > MOVED_DEGREES
    );
    if (!moved) return "Move the map until the pin is on the site.";
    if (region.latitudeSpan > MAX_LATITUDE_SPAN) return "Zoom in closer to place the pin accurately.";
    return null;
}

const compact = (postcode: string) => postcode.replace(/\s/g, "").toUpperCase();
export const samePostcode = (a: string, b: string) => compact(a) === compact(b);
