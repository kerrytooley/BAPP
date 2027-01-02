import { spawn, type ChildProcess } from 'node:child_process';

import { POSTCODES_PORT } from './postcodes';

/**
 * Toxiproxy sits between the app and the Firebase emulators so scenarios can
 * simulate a poor mobile connection: drop the signal, or add latency. The e2e
 * build (`build:e2e:ios` / `build:e2e:android`) points the app at the proxy
 * ports below. The runner's own REST calls (clearing and querying Firestore) go
 * straight to the emulators, so they're unaffected.
 *
 * Install with `brew install toxiproxy`. The run starts `toxiproxy-server` if
 * it isn't already running, and stops it afterwards only if it started it.
 */

const HOST = process.env.TOXIPROXY_HOST ?? '127.0.0.1';
const API = `http://${HOST}:${process.env.TOXIPROXY_PORT ?? '8474'}`;
const START_TIMEOUT_MS = 15_000;

/** App-facing proxy port -> emulator (or postcodes stand-in) port. Must match the build:e2e scripts. */
export const PROXIES = [
    { name: 'firestore', listen: `${HOST}:18080`, upstream: `${HOST}:8080` },
    { name: 'auth', listen: `${HOST}:19099`, upstream: `${HOST}:9099` },
    { name: 'storage', listen: `${HOST}:19199`, upstream: `${HOST}:9199` },
    { name: 'postcodes', listen: `${HOST}:18099`, upstream: `${HOST}:${POSTCODES_PORT}` },
] as const;

let serverProcess: ChildProcess | undefined;

async function api(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await fetch(`${API}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch((error: unknown) => {
        throw new Error(`[e2e] Toxiproxy isn't reachable at ${API}: ${String(error)}`);
    });
    if (!res.ok) {
        throw new Error(`[e2e] Toxiproxy ${method} ${path} failed: ${res.status} ${await res.text()}`);
    }
    return res;
}

async function isServerUp(): Promise<boolean> {
    try {
        return (await fetch(`${API}/version`)).ok;
    } catch {
        return false;
    }
}

/** Reuse or start toxiproxy-server, then (re)create the emulator proxies. */
export async function ensureToxiproxyRunning(): Promise<void> {
    if (await isServerUp()) {
        console.log('[e2e] Reusing the Toxiproxy server already running.');
    } else {
        console.log('[e2e] Starting the Toxiproxy server...');
        const [host, port] = API.replace('http://', '').split(':');
        const child = spawn('toxiproxy-server', ['-host', host, '-port', port], { stdio: 'ignore' });
        serverProcess = child;
        let failure: string | undefined;
        child.on('error', (error) => (failure = String(error)));
        child.on('exit', (code) => (failure ??= `exited with code ${code}`));

        const deadline = Date.now() + START_TIMEOUT_MS;
        while (!(await isServerUp())) {
            if (failure || Date.now() > deadline) {
                serverProcess = undefined;
                child.kill();
                throw new Error(
                    `[e2e] Couldn't start toxiproxy-server (${failure ?? 'timed out'}). Install it with \`brew install toxiproxy\`.`,
                );
            }
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
    }
    // /populate creates the proxies, or updates ones left by an earlier run.
    await api('POST', '/populate', PROXIES.map((proxy) => ({ ...proxy, enabled: true })));
    await resetNetwork();
}

/** Stop toxiproxy-server, but only if this run started it. */
export async function stopToxiproxy(): Promise<void> {
    const child = serverProcess;
    serverProcess = undefined;
    if (!child?.pid || child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exited;
}

/** Restore a good connection: re-enable every proxy and remove all toxics. */
export async function resetNetwork(): Promise<void> {
    await api('POST', '/reset');
}

async function setEnabled(enabled: boolean): Promise<void> {
    for (const { name } of PROXIES) {
        await api('POST', `/proxies/${name}`, { enabled });
    }
}

/** Drop the connection: open connections close and new ones are refused. */
export const loseSignal = () => setEnabled(false);

/** Stop photos and boundaries downloading, as on a signal too weak for them. */
export const blockMedia = async () => void (await api('POST', '/proxies/storage', { enabled: false }));

export const restoreSignal = () => setEnabled(true);

/** Add about `ms` of round-trip latency (half each way, +/- 10% jitter) to the emulators. */
export async function addLatency(ms: number): Promise<void> {
    for (const { name } of PROXIES) {
        for (const stream of ['upstream', 'downstream'] as const) {
            await api('POST', `/proxies/${name}/toxics`, {
                name: `latency_${stream}`,
                type: 'latency',
                stream,
                attributes: { latency: Math.round(ms / 2), jitter: Math.round(ms / 20) },
            });
        }
    }
}
