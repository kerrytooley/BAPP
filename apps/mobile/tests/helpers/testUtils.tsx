import type { ReactElement } from 'react';
import { act, render } from '@testing-library/react-native';
import type { SurveyContext, SurveyService, Unsubscribe } from '@bapp/domain';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { ActiveSurveyProvider } from '@services/ActiveSurveyProvider';
import { LoadingOverlayProvider } from '@services/LoadingOverlayProvider';
import { buildContext, buildLocation, buildSurvey, buildSurveyor } from './factories';

export type MockSurveyService = jest.Mocked<
    Pick<
        SurveyService,
        | 'createSurvey'
        | 'addVisit'
        | 'getSurveyContext'
        | 'subscribeSurveyContext'
        | 'prefetchMedia'
        | 'updateSurvey'
        | 'setBoundaryImage'
        | 'getBoundaryImage'
        | 'joinSurvey'
        | 'addSurveyor'
        | 'ensureLeadSurveyor'
        | 'removeSurveyor'
        | 'removeLocation'
        | 'updateSurveyor'
        | 'addLocation'
        | 'updateLocation'
        | 'setLocationImage'
        | 'completeSurveyor'
        | 'completeSurvey'
        | 'resumeSurvey'
        | 'getSurvey'
        | 'getCodes'
        | 'adoptSurvey'
        | 'deleteSurvey'
        | 'isAdmin'
        | 'forgetSurvey'
    >
>;

/**
 * Builds a `subscribeSurveyContext` double that synchronously pushes a canned
 * context to the callback (mirroring the cache-first repository) and returns a
 * no-op unsubscribe. This is how the converted consumer screens receive their
 * data via the ActiveSurveyProvider.
 */
export const mockSubscribeContext = (
    context: SurveyContext = buildContext(),
): MockSurveyService['subscribeSurveyContext'] =>
    jest.fn((_surveyId: string, callback: (ctx: SurveyContext) => void): Unsubscribe => {
        callback(context);
        return jest.fn();
    });

/**
 * A controllable `subscribeSurveyContext` double for write-then-render tests.
 * `subscribe` emits `initial` synchronously (mirroring the cache-first
 * repository) and remembers the callback; `emit(ctx)` pushes a follow-up
 * context — the way the real subscription re-emits after a write hits the
 * local cache. Emits are wrapped in `act` so state updates flush.
 */
export interface ControllableSubscription {
    subscribe: MockSurveyService['subscribeSurveyContext'];
    emit: (context: SurveyContext) => void;
}

export const createContextSubscription = (
    initial: SurveyContext = buildContext(),
): ControllableSubscription => {
    let latest: ((ctx: SurveyContext) => void) | null = null;
    const subscribe = jest.fn(
        (_surveyId: string, callback: (ctx: SurveyContext) => void): Unsubscribe => {
            latest = callback;
            callback(initial);
            return jest.fn(() => {
                latest = null;
            });
        },
    );
    const emit = (context: SurveyContext) => {
        act(() => {
            latest?.(context);
        });
    };
    return { subscribe, emit };
};

export const createMockService = (
    overrides: Partial<MockSurveyService> = {},
): MockSurveyService => ({
    createSurvey: jest.fn().mockResolvedValue(buildSurvey()),
    addVisit: jest.fn().mockResolvedValue({ survey: buildSurvey(), boundaryCopied: true }),
    getSurveyContext: jest.fn().mockResolvedValue(buildContext()),
    subscribeSurveyContext: mockSubscribeContext(),
    prefetchMedia: jest.fn(),
    updateSurvey: jest.fn().mockResolvedValue(buildSurvey()),
    setBoundaryImage: jest.fn().mockResolvedValue(undefined),
    getBoundaryImage: jest.fn().mockResolvedValue({ status: 'none' }),
    joinSurvey: jest.fn().mockResolvedValue(buildContext()),
    addSurveyor: jest.fn().mockResolvedValue(buildSurveyor()),
    ensureLeadSurveyor: jest.fn().mockResolvedValue(buildSurveyor({ isLead: true })),
    removeSurveyor: jest.fn().mockResolvedValue('deleted'),
    removeLocation: jest.fn().mockResolvedValue(undefined),
    updateSurveyor: jest.fn().mockResolvedValue(buildSurveyor()),
    addLocation: jest.fn().mockResolvedValue(buildLocation()),
    updateLocation: jest.fn().mockResolvedValue(buildLocation()),
    setLocationImage: jest.fn().mockResolvedValue(buildLocation()),
    completeSurveyor: jest.fn().mockResolvedValue(buildSurveyor({ status: 'done' })),
    completeSurvey: jest.fn().mockResolvedValue(buildSurvey({ status: 'completed' })),
    resumeSurvey: jest.fn().mockResolvedValue(buildContext()),
    getSurvey: jest.fn().mockResolvedValue(buildSurvey()),
    adoptSurvey: jest.fn().mockResolvedValue(true),
    deleteSurvey: jest.fn().mockResolvedValue(undefined),
    isAdmin: jest.fn().mockReturnValue(true),
    forgetSurvey: jest.fn().mockResolvedValue(undefined),
    getCodes: jest.fn().mockResolvedValue({ adminCode: 'ADMIN1', surveyorCode: 'BAT123' }),
    ...overrides,
});

export const renderWithService = (
    ui: ReactElement,
    service: MockSurveyService,
) =>
    render(
        <SurveyServiceProvider value={service as unknown as SurveyService}>
            <LoadingOverlayProvider>{ui}</LoadingOverlayProvider>
        </SurveyServiceProvider>,
    );

/**
 * Like `renderWithService`, but also wraps the screen in an ActiveSurveyProvider
 * for the given `surveyId` — required by screens that read live data via
 * `useActiveSurvey()`.
 */
export const renderWithActiveSurvey = (
    ui: ReactElement,
    service: MockSurveyService,
    surveyId: string | undefined = 'survey-1',
) =>
    render(
        <SurveyServiceProvider value={service as unknown as SurveyService}>
            <ActiveSurveyProvider surveyId={surveyId}>
                <LoadingOverlayProvider>{ui}</LoadingOverlayProvider>
            </ActiveSurveyProvider>
        </SurveyServiceProvider>,
    );

/** A promise the test settles by hand, to hold an async action mid-flight. */
export function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
