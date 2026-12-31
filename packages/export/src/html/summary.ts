import type { ReportModel, ReportWeather } from '../model/report-model';
import { icon, themedBat } from './brand';
import { escapeHtml } from './escape';

/** Conditions, surveyors and species, leaving out anything that wasn't recorded. */
export function renderSummary(model: ReportModel): string {
  const cards = [renderSpecies(model), renderSurveyors(model), renderConditions(model)]
    .filter(Boolean)
    .join('\n');
  return cards ? `<section id="survey-summary" class="page summary" aria-label="Survey summary">\n${cards}\n</section>` : '';
}

function card(symbol: string, title: string, body: string): string {
  return `  <div class="card"><h2 class="card-title">${symbol}${title}</h2>${body}</div>`;
}

const withUnit = (unit: string) => (value: string) =>
  isNaN(Number(value)) ? value : `${value}${unit}`;

const READINGS: [keyof ReportWeather, string, (value: string) => string][] = [
  ['temperature', 'Temperature', withUnit(' \u00b0C')],
  ['cloudCover', 'Cloud cover', withUnit('%')],
  ['humidity', 'Humidity', withUnit('%')],
  ['wind', 'Wind', (value) => (isNaN(Number(value)) ? value : `Beaufort ${value}`)],
  ['rain', 'Rain', withUnit(' min')],
];

function renderConditions({ survey }: ReportModel): string {
  const cell = (value: string | null, format: (value: string) => string) =>
    `<td>${value === null ? '\u2013' : escapeHtml(format(value))}</td>`;
  const rows = READINGS
    .filter(([key]) => survey.startWeather[key] !== null || survey.endWeather[key] !== null)
    .map(([key, label, format]) =>
      `<tr><th scope="row">${label}</th>${cell(survey.startWeather[key], format)}${cell(survey.endWeather[key], format)}</tr>`);
  if (!rows.length) return '';
  return card(icon('cloud'), 'Conditions',
    `<table><thead><tr><th></th><th scope="col">Start</th><th scope="col">End</th></tr></thead><tbody>${rows.join('')}</tbody></table>`);
}

function renderSurveyors({ surveyors, locations }: ReportModel): string {
  if (!surveyors.length) return '';
  const locationNames = new Map(locations.map((l) => [l.id, l.name]));
  const people = surveyors.map((surveyor) => {
    const location = surveyor.locationId ? locationNames.get(surveyor.locationId) : null;
    const detail = [surveyor.isLead ? 'Lead surveyor' : null, location].filter(Boolean).join(', ');
    return `<li><span class="people-number">${surveyor.number}</span><span class="people-name">${escapeHtml(surveyor.name ?? 'Unnamed surveyor')}${
      detail ? `<span class="people-detail">${escapeHtml(detail)}</span>` : ''}</span></li>`;
  });
  return card(icon('users'), 'Surveyors', `<ul class="people">${people.join('')}</ul>`);
}

function renderSpecies({ observations }: ReportModel): string {
  if (!observations.length) return '';
  const bySpecies = new Map<string, { records: number; seen: number; heard: number }>();
  const total = { records: 0, seen: 0, heard: 0 };
  for (const observation of observations) {
    const species = observation.species ?? 'Unknown species';
    const counts = bySpecies.get(species) ?? { records: 0, seen: 0, heard: 0 };
    bySpecies.set(species, counts);
    for (const sum of [counts, total]) {
      sum.records += 1;
      sum.seen += observation.seenCount;
      sum.heard += observation.heardCount;
    }
  }
  const row = (name: string, counts: typeof total) =>
    `<tr><th scope="row">${escapeHtml(name)}</th><td>${counts.records}</td><td>${counts.seen}</td><td>${counts.heard}</td></tr>`;
  const rows = [...bySpecies]
    .sort(([nameA, a], [nameB, b]) => b.records - a.records || (nameA < nameB ? -1 : 1))
    .map(([name, counts]) => row(name, counts));
  return card(themedBat(), 'Species',
    `<table><thead><tr><th scope="col">Species</th><th scope="col">Records</th><th scope="col">Seen</th><th scope="col">Heard</th></tr></thead><tbody>${rows.join('')}</tbody>${
      rows.length > 1 ? `<tfoot>${row('Total', total)}</tfoot>` : ''}</table>`);
}
