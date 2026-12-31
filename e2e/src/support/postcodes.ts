import { createServer, type Server } from 'node:http';

/**
 * A stand-in for postcodes.io, so scenarios don't depend on a public service or
 * send it anything. The e2e build looks postcodes up here, through Toxiproxy,
 * so losing signal cuts it off too.
 */

export const POSTCODES_PORT = 8099;

const CENTRES: Record<string, { latitude: number; longitude: number }> = {
    'SW1A 1AA': { latitude: 51.501009, longitude: -0.141588 },
};
/** Given as the nearest to any point, so it differs from the postcode the scenarios type. */
const NEAREST = { postcode: 'SW1E 6LA', latitude: 51.4995, longitude: -0.1405 };

/** Where the map opens for a postcode the stand-in knows. */
export function centreOf(postcode: string): { latitude: number; longitude: number } {
    const centre = CENTRES[postcode];
    if (!centre) throw new Error(`[e2e] The postcodes stand-in doesn't know "${postcode}"`);
    return centre;
}

let server: Server | undefined;

export async function startPostcodes(): Promise<void> {
    const started = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const postcode = decodeURIComponent(url.pathname.replace(/^\/postcodes\/?/, ''));
        const result = postcode ? CENTRES[postcode] && { postcode, ...CENTRES[postcode] } : [NEAREST];
        res.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result ? { status: 200, result } : { status: 404, error: 'Postcode not found' }));
    });
    await new Promise<void>((resolve, reject) => {
        started.once('error', reject);
        started.listen(POSTCODES_PORT, '127.0.0.1', resolve);
    });
    server = started;
}

export async function stopPostcodes(): Promise<void> {
    const running = server;
    server = undefined;
    if (!running) return;
    running.closeAllConnections();
    await new Promise((resolve) => running.close(resolve));
}
