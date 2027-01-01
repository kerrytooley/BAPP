import type {
    Survey,
    Surveyor,
    Location,
    SurveyContext,
    Observation,
} from '@bapp/domain';

const now = new Date(2026, 6, 13, 12, 0, 0);

export const buildSurvey = (overrides: Partial<Survey> = {}): Survey => ({
    id: 'survey-1',
    projectId: null,
    name: 'Dusk count',
    postcode: 'SW1A 1AA',
    sitePin: null,
    date: new Date(2026, 6, 13),
    sunsetTime: new Date(2026, 6, 13, 21, 15),
    startTime: new Date(2026, 6, 13, 20, 0),
    endTime: new Date(2026, 6, 13, 22, 0),
    boundary: null,
    status: 'draft',
    startWeather: { temperature: '1', humidity: '1', wind: '1', cloudCover: '1', rain: '1' },
    endWeather: { temperature: '1', humidity: '1', wind: '1', cloudCover: '1', rain: '1' },
    data: {},
    expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    memberUids: ['device-1'],
    adminUids: ['device-1'],
    termsVersion: 'draft-1',
    termsAcceptedAt: now,
    // Recent-survey entries expire 180 days after creation, so keep surveys "new".
    createdAt: new Date(),
    updatedAt: now,
    ...overrides,
});

export const buildSurveyor = (
    overrides: Partial<Surveyor> = {},
): Surveyor => ({
    id: 'surveyor-1',
    surveyId: 'survey-1',
    locationId: null,
    name: 'Ada',
    isLead: true,
    status: 'pending',
    data: {},
    createdAt: now,
    updatedAt: now,
    ...overrides,
});

export const buildLocation = (
    overrides: Partial<Location> = {},
): Location => ({
    id: 'location-1',
    surveyId: 'survey-1',
    name: null,
    boundaryPosition: { x: 0.5, y: 0.5 },
    frontViewImage: null,
    equipmentImage: null,
    equipmentInformation: { audioLabel: '', videoLabel: '', otherInfo: '' },
    notes: [{ time: new Date, text: 'note' }],
    data: {},
    createdAt: now,
    updatedAt: now,
    ...overrides,
});

export const buildContext = (
    overrides: Partial<SurveyContext> = {},
): SurveyContext => ({
    survey: buildSurvey(),
    locations: [],
    surveyors: [],
    observations: [],
    ...overrides,
});

export const buildObservation = (
    overrides: Partial<Observation> = {},
): Observation => ({
    id: 'obs-1',
    surveyId: 'survey-1',
    locationId: 'location-1',
    surveyorId: 'surveyor-1',
    species: 'Noctule',
    firstSeenAt: new Date(2026, 6, 13, 20, 30),
    lastSeenAt: new Date(2026, 6, 13, 20, 45),
    seenCount: 2,
    heardCount: 1,
    frequency: '45',
    direction: 'N->S',
    notes: 'a nice bat',
    emergence: false,
    flightPaths: [],
    data: {},
    createdAt: now,
    updatedAt: now,
    ...overrides,
});
