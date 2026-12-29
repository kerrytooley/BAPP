import { describe, it, expect } from 'vitest';
import { recentSpecies } from '../recent-species';
import type { Observation } from '../observation';

const at = (minute: number) => new Date(2026, 6, 13, 21, minute);

function obs(id: string, overrides: Partial<Observation> = {}): Observation {
  return {
    id,
    surveyId: 's1',
    locationId: 'loc1',
    surveyorId: 'sv1',
    species: 'Noctule',
    firstSeenAt: null,
    lastSeenAt: null,
    seenCount: 0,
    heardCount: 0,
    frequency: null,
    direction: null,
    notes: null,
    emergence: false,
    flightPaths: [],
    data: {},
    createdAt: at(0),
    updatedAt: at(0),
    ...overrides,
  };
}

describe('recentSpecies', () => {
  it('is empty when nothing has been recorded', () => {
    expect(recentSpecies([], 'sv1', 'loc1')).toEqual([]);
  });

  it('orders species by when they were last seen, newest first', () => {
    const observations = [
      obs('o1', { species: 'Noctule', lastSeenAt: at(10) }),
      obs('o2', { species: 'Common Pipistrelle', lastSeenAt: at(30) }),
      obs('o3', { species: 'Myotis', lastSeenAt: at(20) }),
    ];
    expect(recentSpecies(observations, 'sv1', 'loc1')).toEqual(['Common Pipistrelle', 'Myotis', 'Noctule']);
  });

  it('lists a species once, ranked by its latest sighting', () => {
    const observations = [
      obs('o1', { species: 'Noctule', lastSeenAt: at(10) }),
      obs('o2', { species: 'Unknown', lastSeenAt: at(20) }),
      obs('o3', { species: 'Noctule', lastSeenAt: at(30) }),
    ];
    expect(recentSpecies(observations, 'sv1', 'loc1')).toEqual(['Noctule', 'Unknown']);
  });

  it('falls back to the first seen time, then when the observation was added', () => {
    const observations = [
      obs('o1', { species: 'Noctule', createdAt: at(25) }),
      obs('o2', { species: 'Serotine', firstSeenAt: at(15), createdAt: at(40) }),
      obs('o3', { species: 'Leisler\'s', lastSeenAt: at(20) }),
    ];
    expect(recentSpecies(observations, 'sv1', 'loc1')).toEqual(['Noctule', 'Leisler\'s', 'Serotine']);
  });

  it('only counts this surveyor\'s observations at this location', () => {
    const observations = [
      obs('o1', { species: 'Noctule', lastSeenAt: at(10) }),
      obs('o2', { species: 'Serotine', surveyorId: 'sv2', lastSeenAt: at(20) }),
      obs('o3', { species: 'Barbastelle', locationId: 'loc2', lastSeenAt: at(30) }),
    ];
    expect(recentSpecies(observations, 'sv1', 'loc1')).toEqual(['Noctule']);
  });

  it('skips observations without a species', () => {
    const observations = [obs('o1', { species: null }), obs('o2', { species: '' })];
    expect(recentSpecies(observations, 'sv1', 'loc1')).toEqual([]);
  });
});
