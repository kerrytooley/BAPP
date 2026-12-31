import { RUNTIME_IIFE } from './runtime-source.generated';

/**
 * Returns the browser runtime (as a string) embedded verbatim into `report.html`.
 * This returns a PRE-BAKED string constant, NOT `runtime.toString()`.
 * On Hermes (React Native) `Function.prototype.toString()` returns a
 * `function runtime() { [bytecode] }` stub, which would ship a broken runtime to
 * the report. The authored {@link runtime} function below is transpiled and
 * baked into `runtime-source.generated.ts` by a generator test; that committed
 * string is what Metro ships to the device and what we embed here.
 */
export function renderRuntime(): string {
  return RUNTIME_IIFE;
}

/**
 * Wraps the authored {@link runtime} function as a self-invoking source string.
 * Used ONLY in Node (the generator/drift test) — never on-device.
 */
export function renderRuntimeFromSource(): string {
  return `(${runtime.toString()})();`;
}

// The function below is never called in Node; it is transpiled, stringified and
// shipped to the browser (see the generator test). It intentionally uses only
// DOM globals available at runtime.
export function runtime(): void {
  interface Point { x: number; y: number; }
  interface FigurePath { observationId: string; groupId: string; color: string; label: string; points: Point[]; }
  interface PathGroupMember { observationId: string; surveyorName: string | null; time: string; species: string; }
  interface PathGroup { groupId: string; label: string; color: string; members: PathGroupMember[]; }
  interface FigurePin { locationId: string; label: string; x: number; y: number; surveyorNames: string[]; }
  interface Figure {
    figureId: string;
    kind: string;
    title: string;
    imageRef: string;
    locationId: string | null;
    paths: FigurePath[];
    pathGroups: PathGroup[];
    showSurveyorNames: boolean;
    pins: FigurePin[];
  }
  interface Observation { id: string; label: string; color: string; species: string | null; }
  interface Survey { name: string | null; postcode: string | null; date: string | null; status: string; }
  interface Model {
    survey: Survey;
    observations: Observation[];
    figures: Figure[];
  }
  interface ResolvedMedia { mediaPath: string; }

  const doc = document;
  const blob = doc.getElementById('report-data');
  if (!blob || !blob.textContent) return;
  const data = JSON.parse(blob.textContent) as { model: Model; images: Record<string, ResolvedMedia>; };
  const model = data.model;
  const images = data.images;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const hidden = new Set<string>();
  const openGroups = new Set<string>();
  const hiddenPins = new Set<string>();
  const PIN_COLOR = '#FF383C';
  const PIN_PATH = 'M12 0C7.03 0 3 4.03 3 9c0 6.75 9 15 9 15s9-8.25 9-15c0-4.97-4.03-9-9-9z';
  const PIN_SVG = '<svg viewBox="-1 -1 26 26" aria-hidden="true"><path d="' + PIN_PATH + '" fill="' + PIN_COLOR
    + '" stroke="#ffffff" stroke-width="1.5"/><circle cx="12" cy="9" r="3.2" fill="#ffffff"/></svg>';
  let activeFigureId = model.figures.length ? model.figures[0].figureId : '';


  const $ = (id: string) => doc.getElementById(id)!;

  if (!model.figures.length) return;

  // Scripts run, so swap the no-JS static report for the interactive one.
  $('static-report').hidden = true;
  $('report-main').hidden = false;

  // Base images are inlined once, in the static figures; reuse those sources.
  function inlineSource(figureId: string): string | null {
    const staticImgs = doc.querySelectorAll('img[data-figure-id]');
    for (let i = 0; i < staticImgs.length; i++) {
      const el = staticImgs[i];
      if (el.getAttribute('data-figure-id') === figureId) return el.getAttribute('src');
    }
    return null;
  }

  /** Printing uses the static figures, so keep them showing the same paths and pins. */
  function syncStaticReport(): void {
    const marks = $('static-report').querySelectorAll('[data-group], [data-pin]');
    for (let i = 0; i < marks.length; i++) {
      const groupId = marks[i].getAttribute('data-group');
      const isHidden = groupId !== null
        ? hidden.has(groupId)
        : hiddenPins.has(marks[i].getAttribute('data-pin')!);
      if (isHidden) marks[i].setAttribute('hidden', ''); else marks[i].removeAttribute('hidden');
    }
  }

  // ---- Figure navigation ------------------------------------------------
  const nav = $('figure-nav');
  nav.hidden = model.figures.length < 2;
  model.figures.forEach((figure) => {
    const tab = doc.createElement('button');
    tab.type = 'button';
    tab.className = 'figure-tab';
    tab.textContent = figure.title;
    tab.setAttribute('data-figure', figure.figureId);
    tab.addEventListener('click', () => selectFigure(figure.figureId));
    nav.appendChild(tab);
  });

  function currentFigure(): Figure | undefined {
    return model.figures.filter((f) => f.figureId === activeFigureId)[0];
  }

  function groupForObservation(figure: Figure, observationId?: string): string | undefined {
    if (!observationId) return undefined;
    const group = figure.pathGroups.filter((g) =>
      g.members.some((m) => m.observationId === observationId))[0];
    return group ? group.groupId : undefined;
  }

  /** Keep in sync with memberText in build-html.ts. */
  function memberText(member: PathGroupMember, showSurveyorName: boolean): string {
    return [showSurveyorName ? member.surveyorName : null, member.time, member.species]
      .filter(Boolean)
      .join(' \u2022 ');
  }

  /** Keep in sync with overlayPoints in build-html.ts. */
  function overlayPoints(points: Point[]): string {
    return points
      .map((p) => Math.round(p.x * 10000) / 10 + ',' + Math.round(p.y * 10000) / 10)
      .join(' ');
  }

  function selectFigure(figureId: string, highlightObs?: string): void {
    activeFigureId = figureId;
    const tabs = nav.querySelectorAll('.figure-tab');
    for (let i = 0; i < tabs.length; i++) {
      const el = tabs[i] as HTMLElement;
      const active = el.getAttribute('data-figure') === figureId;
      el.setAttribute('aria-current', active ? 'true' : 'false');
      if (active) nav.scrollLeft = el.offsetLeft - nav.offsetLeft - 16;
    }
    renderFigure(highlightObs);
  }

  // ---- Figure rendering -------------------------------------------------
  function renderFigure(highlightObs?: string): void {
    const figure = currentFigure();
    const img = $('figure-image') as HTMLImageElement;
    const overlay = $('figure-overlay');
    $('figure-title').textContent = figure ? figure.title : '';
    while (overlay.firstChild) overlay.removeChild(overlay.firstChild);
    if (!figure) { img.removeAttribute('src'); return; }

    const resolved = images[figure.imageRef];
    const src = inlineSource(figure.figureId);
    if (src) {
      img.src = src;
      img.onerror = () => { img.onerror = null; if (resolved) img.src = resolved.mediaPath; };
      img.alt = figure.title;
    } else {
      img.onerror = null;
      img.removeAttribute('src');
      img.alt = '';
    }

    const highlightGroup = groupForObservation(figure, highlightObs);
    figure.paths.forEach((path) => {
      if (hidden.has(path.groupId)) return;
      const poly = doc.createElementNS(SVG_NS, 'polyline');
      poly.setAttribute('points', overlayPoints(path.points));
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke-linejoin', 'round');
      poly.setAttribute('stroke-linecap', 'round');
      poly.setAttribute('stroke', path.color);
      poly.setAttribute('stroke-width', path.groupId === highlightGroup ? '6' : '3');
      poly.setAttribute('vector-effect', 'non-scaling-stroke');
      overlay.appendChild(poly);
    });

    const stage = $('figure-stage');
    const oldPins = stage.querySelectorAll('.pin-marker');
    for (let i = 0; i < oldPins.length; i++) stage.removeChild(oldPins[i]);
    figure.pins.forEach((pin) => {
      if (hiddenPins.has(pin.locationId)) return;
      // HTML (not SVG) so the pin keeps its shape; the overlay stretches with the image.
      const marker = doc.createElement('span');
      marker.className = 'pin-marker';
      marker.style.left = pin.x * 100 + '%';
      marker.style.top = pin.y * 100 + '%';
      const who = pin.surveyorNames.length ? ' (' + pin.surveyorNames.join(', ') + ')' : '';
      marker.title = pin.label + who;
      marker.innerHTML = PIN_SVG;
      stage.appendChild(marker);
    });

    renderChecklist(figure, highlightGroup);
    syncStaticReport();
  }

  // ---- Per-flight-path checklist ---------------------------------------
  function renderChecklist(figure: Figure, highlightGroup?: string): void {
    const list = $('checklist');
    while (list.firstChild) list.removeChild(list.firstChild);

    figure.pins.forEach((pin) => {
      const item = doc.createElement('li');
      const row = doc.createElement('label');
      row.className = 'check-item';

      const cb = doc.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !hiddenPins.has(pin.locationId);
      cb.addEventListener('change', () => {
        if (cb.checked) hiddenPins.delete(pin.locationId); else hiddenPins.add(pin.locationId);
        renderFigure();
      });

      const swatch = doc.createElement('span');
      swatch.className = 'pin-swatch';
      swatch.innerHTML = PIN_SVG;

      const text = doc.createElement('span');
      text.className = 'check-label';
      text.textContent = pin.surveyorNames.length
        ? pin.label + ' — ' + pin.surveyorNames.join(', ')
        : pin.label;

      row.appendChild(cb);
      row.appendChild(swatch);
      row.appendChild(text);
      item.appendChild(row);
      list.appendChild(item);
    });

    if (!figure.pathGroups.length && !figure.pins.length) {
      const empty = doc.createElement('li');
      empty.className = 'check-item empty';
      empty.textContent = 'No flight paths on this figure.';
      list.appendChild(empty);
      return;
    }

    figure.pathGroups.forEach((group) => {
      const groupId = group.groupId;
      const highlighted = groupId === highlightGroup;
      if (highlighted) openGroups.add(groupId);

      const item = doc.createElement('li');

      const row = doc.createElement('label');
      row.className = 'check-item' + (highlighted ? ' highlight' : '');

      const cb = doc.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !hidden.has(groupId);
      cb.addEventListener('change', () => {
        if (cb.checked) hidden.delete(groupId); else hidden.add(groupId);
        renderFigure();
      });

      const swatch = doc.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = group.color;

      const text = doc.createElement('span');
      text.className = 'check-label';
      text.textContent = group.label;

      row.appendChild(cb);
      row.appendChild(swatch);
      row.appendChild(text);
      item.appendChild(row);

      if (cb.checked) {
        const members = doc.createElement('ul');
        members.className = 'group-members';
        group.members.forEach((member) => {
          const li = doc.createElement('li');
          li.textContent = memberText(member, figure.showSurveyorNames);
          members.appendChild(li);
        });

        if (group.members.length === 1) {
          item.appendChild(members);
        } else {
          const details = doc.createElement('details');
          details.className = 'group-details';
          details.open = openGroups.has(groupId);
          details.addEventListener('toggle', () => {
            if (details.open) openGroups.add(groupId); else openGroups.delete(groupId);
          });
          const summary = doc.createElement('summary');
          summary.textContent = group.members.length + ' observations';
          details.appendChild(summary);
          details.appendChild(members);
          item.appendChild(details);
        }
      }

      list.appendChild(item);
    });
  }

  $('select-all').addEventListener('click', () => { hidden.clear(); hiddenPins.clear(); renderFigure(); });
  $('select-none').addEventListener('click', () => {
    const figure = currentFigure();
    if (figure) {
      figure.pathGroups.forEach((g) => hidden.add(g.groupId));
      figure.pins.forEach((p) => hiddenPins.add(p.locationId));
    }
    renderFigure();
  });

  // ---- Copy image (flatten base + overlay to a single PNG) --------------
  $('copy-image').addEventListener('click', () => { void copyImage(); });

  async function copyImage(): Promise<void> {
    const status = $('copy-status');
    const figure = currentFigure();
    const img = $('figure-image') as HTMLImageElement;
    if (!figure || !img.naturalWidth) { status.textContent = 'Nothing to copy yet.'; return; }

    const canvas = doc.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) { status.textContent = 'Canvas unavailable.'; return; }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, canvas.width * 0.004);
    figure.paths.forEach((path) => {
      if (hidden.has(path.groupId) || !path.points.length) return;
      ctx.strokeStyle = path.color;
      ctx.beginPath();
      path.points.forEach((p, i) => {
        const x = p.x * canvas.width;
        const y = p.y * canvas.height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    const pinShape = new Path2D(PIN_PATH);
    const pinScale = Math.max(24, canvas.width * 0.035) / 24;
    figure.pins.forEach((pin) => {
      if (hiddenPins.has(pin.locationId)) return;
      ctx.save();
      // The path's tip is at (12, 24) in its 24x24 box; anchor that on the location.
      ctx.translate(pin.x * canvas.width - 12 * pinScale, pin.y * canvas.height - 24 * pinScale);
      ctx.scale(pinScale, pinScale);
      ctx.fillStyle = PIN_COLOR;
      ctx.fill(pinShape);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke(pinShape);
      ctx.beginPath();
      ctx.arc(12, 9, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    });

    try {
      const clip = (navigator as unknown as { clipboard?: { write?: (items: unknown[]) => Promise<void> } }).clipboard;
      const ClipboardItemCtor = (window as unknown as { ClipboardItem?: new (data: Record<string, Blob>) => unknown }).ClipboardItem;
      if (clip && clip.write && ClipboardItemCtor) {
        const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (pngBlob) {
          await clip.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
          status.textContent = 'Copied image to clipboard.';
          return;
        }
      }
      throw new Error('clipboard-unavailable');
    } catch {
      const link = doc.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = (figure.title || 'figure') + '.png';
      link.click();
      status.textContent = 'Clipboard blocked \u2014 downloaded PNG instead.';
    }
  }

  // ---- Deep-link landing (?fig=..&obs=..) ------------------------------
  function applyDeepLink(): void {
    const params = new URLSearchParams(window.location.search);
    const fig = params.get('fig');
    const obs = params.get('obs') || undefined;
    const target = fig && model.figures.filter((f) => f.figureId === fig)[0] ? fig : activeFigureId;
    selectFigure(target, obs);
  }

  applyDeepLink();
}
