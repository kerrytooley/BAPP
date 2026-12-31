import type { FlightPathPoint } from '@bapp/domain';
import type { ReportFigure, ReportModel, ReportPathGroupMember } from '../model/report-model';
import { icon, themedBat, themedLogo } from './brand';
import { renderRuntime } from './runtime';
import { STYLES } from './styles';
import { renderSummary } from './summary';
import { escapeHtml } from './escape';

/**
 * A base image resolved to bytes, ready to embed in the report.
 *
 * `dataUri` is inlined as the primary `<img src>` because a data URI keeps the
 * `<canvas>` un-tainted (so "copy image" can flatten it to a PNG). `mediaPath`
 * points at the same image copied loosely into the zip's `media/` folder and is
 * used only as an `onerror` fallback if a browser refuses the large data URI.
 */
export interface ResolvedImage {
  dataUri: string;
  mediaPath: string;
}

/**
 * Build the single, self-contained interactive report HTML.
 *
 * Pure and synchronous: all image bytes are resolved beforehand by the platform
 * adapter and handed in via `images` (keyed by `ReportFigure.imageRef`).
 *
 * The figures are rendered twice over: a static version (every figure with its
 * image + overlay, and a legend) that works with JavaScript disabled —
 * phone file previewers such as iOS Quick Look never run scripts — and a hidden
 * interactive version that the runtime reveals when scripts do run. Printing
 * always uses the static version, which the runtime keeps filtered. Base images
 * are inlined once, in the static `<img>`s; the runtime reuses those sources.
 */
export function buildReportHtml(
  model: ReportModel,
  images: Map<string, ResolvedImage>,
): string {
  // Equipment images ship in media/ but are not shown as figures in the report.
  const shownModel: ReportModel = {
    ...model,
    figures: model.figures.filter((figure) => figure.kind !== 'equipment'),
  };

  const mediaPaths: Record<string, { mediaPath: string }> = {};
  for (const figure of shownModel.figures) {
    const resolved = images.get(figure.imageRef);
    if (resolved) mediaPaths[figure.imageRef] = { mediaPath: resolved.mediaPath };
  }

  const payload = serializeForScript({ model: shownModel, images: mediaPaths });
  const title = escapeHtml(model.survey.name ?? 'Survey report');
  const staticFigures = shownModel.figures
    .map((figure) => renderStaticFigure(figure, images.get(figure.imageRef)))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>${STYLES}</style>
</head>
<body>
<header id="report-header" class="page masthead">
  <div class="brand">
    <span class="brand-logo">${themedLogo()}</span>
    <span class="wordmark">BAPP</span>
    <span class="brand-kind">Bat survey report</span>
  </div>
  <h1 id="survey-title">${title}</h1>
  <ul id="survey-meta" class="facts">${surveyFacts(model)}</ul>
</header>
${renderSummary(model)}
<div id="static-report" class="page">
${staticFigures
    ? `  <p class="static-note">Showing every flight path. Open this file in a web browser to filter paths and copy images.</p>\n${staticFigures}`
    : '  <p class="static-note">No figures in this report.</p>'}
</div>
<main id="report-main" class="page" hidden>
  <nav id="figure-nav" aria-label="Figures"></nav>
  <section id="figure-panel">
    <div id="figure-toolbar">
      <h2 id="figure-title"></h2>
      <button id="copy-image" class="button button-primary" type="button">${icon('copy')}Copy image</button>
    </div>
    <div id="figure-stage" class="figure-stage">
      <img id="figure-image" alt="" />
      <svg id="figure-overlay" class="figure-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg>
    </div>
    <p id="copy-status" role="status" aria-live="polite"></p>
  </section>
  <aside id="checklist-panel">
    <div id="checklist-header">
      <h2>Flight paths</h2>
      <div id="checklist-controls">
        <button id="select-all" class="button" type="button">All</button>
        <button id="select-none" class="button" type="button">None</button>
      </div>
    </div>
    <ul id="checklist"></ul>
  </aside>
</main>
<footer class="page colophon">${themedBat()}<span>Produced with BAPP</span></footer>
<script id="report-data" type="application/json">${payload}</script>
<script>${renderRuntime()}</script>
</body>
</html>`;
}

const PIN_COLOR = '#FF383C';
// Keep in sync with PIN_SVG in runtime.ts (that copy ships inside the stringified runtime).
const PIN_SVG = `<svg viewBox="-1 -1 26 26" aria-hidden="true"><path d="M12 0C7.03 0 3 4.03 3 9c0 6.75 9 15 9 15s9-8.25 9-15c0-4.97-4.03-9-9-9z" fill="${PIN_COLOR}" stroke="#ffffff" stroke-width="1.5"/><circle cx="12" cy="9" r="3.2" fill="#ffffff"/></svg>`;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function surveyFacts(model: ReportModel): string {
  const { postcode, date, status } = model.survey;
  const facts: string[] = [];
  if (postcode) facts.push(`<li>${icon('map-pin')}${escapeHtml(postcode)}</li>`);
  if (date) {
    const text = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
    facts.push(`<li>${icon('calendar')}${text}</li>`);
  }
  facts.push(
    `<li class="status status-${escapeHtml(status)}">${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</li>`,
  );
  return facts.join('');
}

/**
 * Normalized `[0,1]` points in the overlay's 1000-unit viewBox. A 1-unit viewBox
 * draws the same shape but relies on heavy sub-pixel scaling in the browser.
 * Keep in sync with overlayPoints in runtime.ts.
 */
function overlayPoints(points: FlightPathPoint[]): string {
  return points
    .map((p) => `${Math.round(p.x * 10000) / 10},${Math.round(p.y * 10000) / 10}`)
    .join(' ');
}

/** One figure as plain HTML/SVG: base image, every path and pin, and a legend. */
function renderStaticFigure(
  figure: ReportFigure,
  image: ResolvedImage | undefined,
): string {
  const title = escapeHtml(figure.title);
  const img = image
    ? `<img data-figure-id="${escapeHtml(figure.figureId)}" src="${escapeHtml(image.dataUri)}" alt="${title}" />`
    : '';

  const polylines = figure.paths
    .map((path) => {
      return `<polyline data-group="${escapeHtml(path.groupId)}" points="${overlayPoints(path.points)}" fill="none" stroke="${escapeHtml(path.color)}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />`;
    })
    .join('');
  const pins = figure.pins
    .map((pin) => {
      const who = pin.surveyorNames.length ? ` (${pin.surveyorNames.join(', ')})` : '';
      return `<span class="pin-marker" data-pin="${escapeHtml(pin.locationId)}" style="left:${pin.x * 100}%;top:${pin.y * 100}%" title="${escapeHtml(pin.label + who)}">${PIN_SVG}</span>`;
    })
    .join('');

  const pinItems = figure.pins.map((pin) => {
    const who = pin.surveyorNames.length ? ` \u2014 ${pin.surveyorNames.join(', ')}` : '';
    return `<li data-pin="${escapeHtml(pin.locationId)}"><div class="check-item"><span class="pin-swatch">${PIN_SVG}</span><span class="check-label">${escapeHtml(pin.label + who)}</span></div></li>`;
  });

  const groupItems = figure.pathGroups.map((group) => {
    const members = group.members
      .map((m) => `<li>${escapeHtml(memberText(m, figure.showSurveyorNames))}</li>`)
      .join('');
    return `<li data-group="${escapeHtml(group.groupId)}"><div class="check-item"><span class="swatch" style="background:${escapeHtml(group.color)}"></span><span class="check-label">${escapeHtml(group.label)}</span></div><ul class="group-members">${members}</ul></li>`;
  });

  const items = [...pinItems, ...groupItems];
  const legend = items.length
    ? items.join('')
    : '<li class="check-item empty">No flight paths on this figure.</li>';

  return `  <section class="static-figure">
    <h2>${title}</h2>
    <div class="figure-stage">${img}<svg class="figure-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none">${polylines}</svg>${pins}</div>
    <ul class="legend">${legend}</ul>
  </section>`;
}

/** Keep in sync with memberText in runtime.ts. */
function memberText(member: ReportPathGroupMember, showSurveyorName: boolean): string {
  return [showSurveyorName ? member.surveyorName : null, member.time, member.species]
    .filter(Boolean)
    .join(' \u2022 ');
}

/** Serialize JSON safely for inlining inside a `<script>` element. */
function serializeForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
