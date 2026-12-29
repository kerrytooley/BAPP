import type { Observation } from './observation';

function lastSeen(observation: Observation): number {
    return (observation.lastSeenAt ?? observation.firstSeenAt ?? observation.createdAt).getTime();
}

/**
 * The species a surveyor has recorded at a location, most recently seen first
 * (by each species' latest `lastSeenAt`, falling back to `firstSeenAt`, then
 * `createdAt`). Each species appears once; observations without one are skipped.
 */
export function recentSpecies(
    observations: Observation[],
    surveyorId: string,
    locationId: string,
): string[] {
    const latest = new Map<string, number>();
    for (const observation of observations) {
        const { species } = observation;
        if (!species || observation.surveyorId !== surveyorId || observation.locationId !== locationId) continue;
        const seen = lastSeen(observation);
        if (seen > (latest.get(species) ?? -Infinity)) latest.set(species, seen);
    }
    return [...latest].sort((a, b) => b[1] - a[1]).map(([species]) => species);
}
