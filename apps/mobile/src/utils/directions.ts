import { isBlank, type Coordinates, type Survey } from "@bapp/domain";

/** The marked site, or the postcode when there is no pin. */
export type Destination = { pin: Coordinates } | { postcode: string };

export type MapsApp = "Apple Maps" | "Google Maps" | "Waze";

/** Links that only open when the app is installed. iOS needs these listed under LSApplicationQueriesSchemes in app.json. */
export const INSTALLED_CHECKS: ReadonlyArray<{ app: MapsApp; url: string }> = [
    { app: "Google Maps", url: "comgooglemaps://" },
    { app: "Waze", url: "waze://" },
];

export function destinationOf({ sitePin, postcode }: Pick<Survey, "sitePin" | "postcode">): Destination | null {
    if (sitePin) return { pin: sitePin };
    return postcode && !isBlank(postcode) ? { postcode: postcode.trim() } : null;
}

// Fixed decimals (about 10 cm): next to the Greenwich meridian a longitude can otherwise print as "1e-7".
const coordinates = ({ latitude, longitude }: Coordinates) => `${latitude.toFixed(6)},${longitude.toFixed(6)}`;

const queryFor = (destination: Destination) =>
    encodeURIComponent("pin" in destination ? coordinates(destination.pin) : destination.postcode);

export function directionsUrl(app: MapsApp, destination: Destination): string {
    const query = queryFor(destination);
    switch (app) {
        // Apple's newer /directions links need iOS 18.4.
        case "Apple Maps": return `https://maps.apple.com/?daddr=${query}&dirflg=d`;
        case "Google Maps": return `https://www.google.com/maps/dir/?api=1&destination=${query}`;
        case "Waze": return `https://waze.com/ul?${"pin" in destination ? "ll" : "q"}=${query}&navigate=yes`;
    }
}

/** Android offers every installed maps app for a geo: link. It shows the place, with directions a tap away. */
export function geoUrl(destination: Destination): string {
    const centre = "pin" in destination ? coordinates(destination.pin) : "0,0";
    return `geo:${centre}?q=${queryFor(destination)}`;
}
