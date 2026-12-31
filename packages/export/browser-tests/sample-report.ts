import type { ResolvedImage } from '../src/html/build-html';
import { buildReportHtml } from '../src/html/build-html';
import type { ReportFigure, ReportModel, ReportObservation } from '../src/model/report-model';
import { colorForIndex } from '../src/model/colors';

/** A made-up survey for checking how reports render; no real people or places. */
const SPECIES = ['Common pipistrelle', 'Common pipistrelle', 'Soprano pipistrelle', 'Noctule'];
const SURVEYORS = ['Robin Example', 'Sam Sample', 'Alex Specimen'];

const time = (minutes: number) => new Date(Date.UTC(2026, 5, 1, 20, 40 + minutes));

const observations: ReportObservation[] = SPECIES.map((species, index) => ({
  id: `obs_${index + 1}`,
  surveyorId: `sur_${(index % 3) + 1}`,
  locationId: `loc_${(index % 3) + 1}`,
  species,
  firstSeenAt: time(index * 9),
  lastSeenAt: null,
  seenCount: index === 3 ? 0 : index + 1,
  heardCount: 1,
  frequency: null,
  direction: null,
  notes: null,
  emergence: index === 0,
  color: colorForIndex(index),
  label: species,
  overheadPath: null,
  frontViewPath: null,
}));

function figure(
  base: Pick<ReportFigure, 'figureId' | 'kind' | 'title' | 'imageRef' | 'locationId' | 'pins'>,
  shown: ReportObservation[],
): ReportFigure {
  const pathGroups = shown.map((observation, index) => ({
    groupId: `${base.figureId}:${observation.id}`,
    label: `${observation.surveyorId.slice(-1)}${index === 3 ? 'B' : 'A'}`,
    color: colorForIndex(index),
    members: [{
      observationId: observation.id,
      surveyorName: SURVEYORS[Number(observation.surveyorId.slice(-1)) - 1],
      time: observation.firstSeenAt!.toISOString().slice(11, 16),
      species: observation.species!,
    }, ...(index === 1 ? [{ observationId: 'obs_linked', surveyorName: SURVEYORS[1], time: '21:15', species: 'Noctule' }] : [])],
  }));
  return {
    ...base,
    pathGroups,
    showSurveyorNames: base.kind === 'boundary',
    paths: pathGroups.map((group, index) => ({
      observationId: group.members[0].observationId,
      groupId: group.groupId,
      color: group.color,
      label: group.label,
      points: Array.from({ length: 30 }, (_, step) => ({
        x: 0.08 + step * 0.028,
        y: 0.14 + index * 0.21 + 0.05 * Math.sin(step / 4 + index),
      })),
    })),
  };
}

export const sampleReport: ReportModel = {
  survey: {
    id: 'svy_sample',
    name: 'Old Mill Barn dusk survey',
    postcode: 'ZZ99 9ZZ',
    date: new Date('2026-06-01T00:00:00.000Z'),
    status: 'completed',
    startWeather: { temperature: '16', wind: '2', humidity: '64', rain: 'None', cloudCover: '30' },
    endWeather: { temperature: '13', wind: '1', humidity: '71', rain: '0', cloudCover: '45' },
  },
  surveyors: SURVEYORS.map((name, index) => ({
    id: `sur_${index + 1}`,
    number: index + 1,
    name,
    isLead: index === 0,
    status: 'done',
    locationId: `loc_${index + 1}`,
  })),
  locations: ['North gable', 'Courtyard', 'Orchard'].map((name, index) => ({
    id: `loc_${index + 1}`,
    name,
    equipmentInformation: { audioLabel: '', videoLabel: '', otherInfo: '' },
    notes: [],
  })),
  observations,
  figures: [
    figure({
      figureId: 'boundary',
      kind: 'boundary',
      title: 'Robin Example Overhead',
      imageRef: 'plan',
      locationId: null,
      pins: [
        { locationId: 'loc_1', label: 'North gable', x: 0.5, y: 0.13, surveyorNames: ['Robin Example'] },
        { locationId: 'loc_2', label: 'Courtyard', x: 0.2, y: 0.5, surveyorNames: ['Sam Sample'] },
        { locationId: 'loc_3', label: 'Orchard', x: 0.8, y: 0.72, surveyorNames: ['Alex Specimen'] },
      ],
    }, observations),
    figure({ figureId: 'loc_loc_1', kind: 'frontView', title: 'Robin Example Surveyor View', imageRef: 'gable', locationId: 'loc_1', pins: [] }, observations.slice(0, 2)),
    figure({ figureId: 'loc_loc_2', kind: 'frontView', title: 'Sam Sample Surveyor View', imageRef: 'courtyard', locationId: 'loc_2', pins: [] }, observations.slice(1, 3)),
  ],
};

/** Greyscale drawings, so any colour found in a screenshot belongs to a path or pin. */
function drawing(width: number, height: number, shapes: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#d6d6d6"/>${shapes}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const elevation = '<rect y="620" width="1200" height="280" fill="#a8a8a8"/><path d="M300 640V360L600 180L900 360V640Z" fill="#8d8d8d" stroke="#6a6a6a" stroke-width="6"/><rect x="540" y="470" width="120" height="170" fill="#5d5d5d"/>';

export const sampleImages = new Map<string, ResolvedImage>([
  ['plan', { mediaPath: 'media/plan.png', dataUri: drawing(1200, 800, '<path d="M0 650L1200 520V610L0 740Z" fill="#b9b9b9"/><rect x="380" y="220" width="420" height="230" fill="#8d8d8d" stroke="#6a6a6a" stroke-width="6"/><path d="M380 335H800" stroke="#6a6a6a" stroke-width="6"/>') }],
  ['gable', { mediaPath: 'media/gable.png', dataUri: drawing(1200, 900, elevation) }],
  ['courtyard', { mediaPath: 'media/courtyard.png', dataUri: drawing(1200, 900, elevation) }],
]);

export const sampleHtml = (): string => buildReportHtml(sampleReport, sampleImages);
