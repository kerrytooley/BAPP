import { toRecentSurvey, type RecentSurvey } from '@services/recentSurveys';
import { adminVisitsOf, fullLabel, groupVisits, visitLabel } from '@utils/visits';
import { buildSurvey } from '../../helpers/factories';

const visit = (surveyId: string, overrides: Partial<RecentSurvey> = {}): RecentSurvey => ({
    surveyId,
    role: 'surveyor',
    name: 'Old Mill Barn',
    postcode: 'SW1A 1AA',
    projectId: 'project-1',
    surveyCreatedAt: new Date(2027, 5, 1, 9, 15).toISOString(),
    lastOpenedAt: new Date(2027, 5, 2).toISOString(),
    surveyDate: new Date(2027, 7, 12).toISOString(),
    startTime: null,
    ...overrides,
});
const at = (hours: number, minutes: number) => new Date(2027, 7, 12, hours, minutes).toISOString();

describe('visitLabel', () => {
    it('tells a dawn and a dusk visit on the same day apart by start time', () => {
        const visits = [visit('dawn', { startTime: at(4, 30) }), visit('dusk', { startTime: at(20, 45) })];
        expect(visits.map((v) => visitLabel(v, visits))).toEqual(['12/08/2027, 04:30', '12/08/2027, 20:45']);
    });

    it('shows when a visit was added if it has no date', () => {
        const undated = visit('a', { surveyDate: null });
        expect(visitLabel(undated, [undated])).toBe('No date yet, added 01/06/2027');
    });

    it('adds the time each was created when visits would still read the same', () => {
        const later = new Date(2027, 5, 1, 16, 40).toISOString();
        const undated = [visit('a', { surveyDate: null }), visit('b', { surveyDate: null, surveyCreatedAt: later })];
        expect(undated.map((v) => visitLabel(v, undated))).toEqual([
            'No date yet, added 01/06/2027, 09:15',
            'No date yet, added 01/06/2027, 16:40',
        ]);
        const dated = [visit('a'), visit('b', { surveyCreatedAt: later })];
        expect(dated.map((v) => visitLabel(v, dated))).toEqual([
            '12/08/2027, added 01/06/2027, 09:15',
            '12/08/2027, added 01/06/2027, 16:40',
        ]);
    });

    it("doesn't claim an entry saved before dates were kept has no date", () => {
        const old = visit('a', { surveyDate: undefined, startTime: undefined });
        expect(visitLabel(old, [old])).toBeNull();
        expect(fullLabel(old, [old])).toBe('Old Mill Barn - SW1A 1AA');
    });
});

describe('groupVisits', () => {
    it('groups by project in the order last opened, with visits newest first and undated last', () => {
        const groups = groupVisits([
            visit('june', { surveyDate: new Date(2027, 5, 14).toISOString() }),
            visit('other', { projectId: 'project-2' }),
            visit('undated', { surveyDate: null }),
            visit('dusk', { startTime: at(20, 45) }),
            visit('dawn', { startTime: at(4, 30) }),
        ]);
        expect(groups.map((g) => g.visits.map((v) => v.surveyId))).toEqual([['dusk', 'dawn', 'june', 'undated'], ['other']]);
        expect(groups[0].latest.surveyId).toBe('june');
    });

    it('never groups surveys without a project', () => {
        expect(groupVisits([visit('a', { projectId: null }), visit('b', { projectId: undefined })])).toHaveLength(2);
    });
});

describe('adminVisitsOf', () => {
    it("lists only this project's admin visits, with this one's live details", () => {
        const survey = buildSurvey({ id: 'this', projectId: 'project-1', date: new Date(2027, 8, 1) });
        const visits = adminVisitsOf(survey, [
            visit('this', { role: 'admin' }),
            visit('earlier', { role: 'admin' }),
            visit('joined', { role: 'surveyor' }),
            visit('elsewhere', { role: 'admin', projectId: 'project-2' }),
        ]);
        expect(visits.map((v) => v.surveyId)).toEqual(['this', 'earlier']);
        expect(visits[0].surveyDate).toBe(toRecentSurvey(survey, 'admin').surveyDate);
    });

    it('puts this visit first, then the others oldest first with undated last', () => {
        const survey = buildSurvey({ id: 'this', projectId: 'project-1', date: new Date(2027, 8, 1) });
        const on = (surveyId: string, month: number) =>
            visit(surveyId, { role: 'admin', surveyDate: new Date(2027, month, 1).toISOString() });
        const visits = adminVisitsOf(survey, [
            visit('undated', { role: 'admin', surveyDate: null }),
            on('october', 9),
            on('june', 5),
        ]);
        expect(visits.map((v) => v.surveyId)).toEqual(['this', 'june', 'october', 'undated']);
    });

    it('lists just this survey when it has no project', () => {
        const survey = buildSurvey({ id: 'this', projectId: null });
        expect(adminVisitsOf(survey, [visit('a', { role: 'admin', projectId: null })]).map((v) => v.surveyId)).toEqual(['this']);
    });
});
