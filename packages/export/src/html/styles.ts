import { BRAND_COLOURS as C } from './brand';
import { BRAND_FONT_FACES } from './brand-fonts.generated';

const CHECK_MARK = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
);

/**
 * Reports are opened in whatever viewer the phone offers, including WebViews
 * that are years old and never updated. Stick to CSS that Chromium 83 (Android
 * 11's stock WebView) supports: no `inset`, no `gap` in flex containers and no
 * `aspect-ratio`. An ignored `inset` once hid every flight path.
 */
export const STYLES = `
/* Oleo Script (c) 2012 Soytutype; Archivo Black (c) 2017 and Open Sans (c) 2020 their Project Authors.
   Subset and renamed, under the SIL Open Font License 1.1: https://openfontlicense.org */
${BRAND_FONT_FACES}
:root {
  color-scheme: dark;
  --bg: ${C.dark};
  --card: ${C.cardbackground};
  --raised: ${C.inputBackground};
  --border: ${C.buttonBorder};
  --text: ${C.light};
  --muted: ${C.inputTitle};
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 400 15px/1.5 'BAPP Body', 'Open Sans', sans-serif;
}
.page { max-width: 1240px; margin: 0 auto; padding: 0 20px; }
h1, h2 { font-family: 'BAPP Title', 'Archivo Black', sans-serif; font-weight: 400; letter-spacing: 0.5px; }
h1 { margin: 0; font-size: 30px; line-height: 1.2; overflow-wrap: anywhere; }
h2 { margin: 0; font-size: 18px; line-height: 1.35; overflow-wrap: anywhere; }
.icon { flex: none; display: block; }

.masthead { padding-top: 24px; }
.masthead::after { content: ''; display: block; margin-top: 24px; border-bottom: 1px solid var(--border); }
.brand { display: flex; align-items: center; margin-bottom: 28px; }
.brand-logo svg { display: block; width: auto; height: 48px; }
.logo-ground { fill: var(--bg); }
.wordmark { margin-left: 14px; font: 700 28px/1 'BAPP Wordmark', cursive; }
.brand-kind { margin-left: auto; color: var(--muted); font-size: 14px; }
.facts { display: flex; flex-wrap: wrap; margin: 10px 0 0; padding: 0; list-style: none; color: var(--muted); }
.facts li { display: flex; align-items: center; margin: 4px 20px 0 0; }
.facts .icon { margin-right: 7px; }
.status::before { content: ''; width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; background: ${C.inputBorder}; }
.status-completed::before { background: ${C.green}; }
.status-active::before { background: ${C.amber}; }

.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); grid-gap: 16px; align-items: start; padding-top: 24px; }
.card { min-width: 0; padding: 18px; background: var(--card); border-radius: 16px; }
.card-title { display: flex; align-items: center; margin-bottom: 10px; }
.card-title .icon, .card-title svg { margin-right: 10px; }
.card-title svg:not(.icon) { flex: none; width: 24px; height: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 8px 0 8px 10px; border-top: 1px solid var(--border); text-align: right; vertical-align: top; font-weight: 400; }
th:first-child, td:first-child { padding-left: 0; text-align: left; overflow-wrap: anywhere; }
thead th { border-top: 0; padding-top: 0; color: var(--muted); font-weight: 600; }
tfoot th, tfoot td { font-weight: 600; }
.people { margin: 0; padding: 0; list-style: none; font-size: 14px; }
.people li { display: flex; padding: 8px 0; border-top: 1px solid var(--border); }
.people li:first-child { border-top: 0; }
.people-number { flex: none; width: 24px; font-weight: 600; }
.people-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.people-detail { display: block; color: var(--muted); }

#report-main { display: grid; grid-template-columns: minmax(0, 1fr) 320px; grid-gap: 16px 24px; align-items: start; padding-top: 32px; }
#figure-nav { grid-column: 1 / -1; display: flex; max-width: 100%; justify-self: start; padding: 4px; overflow-x: auto; background: var(--card); border-radius: 48px; }
.figure-tab { flex: none; min-height: 44px; padding: 8px 18px; border: 0; border-radius: 48px; background: transparent; color: var(--muted); font: 600 14px/1.3 'BAPP Body', 'Open Sans', sans-serif; cursor: pointer; }
.figure-tab[aria-current="true"] { background: var(--text); color: var(--bg); }
#figure-panel { min-width: 0; }
#figure-toolbar, #checklist-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
#figure-toolbar h2, #checklist-header h2 { min-width: 0; margin-right: 12px; }
.button { display: inline-flex; flex: none; align-items: center; min-height: 44px; padding: 8px 18px; border: 1px solid var(--text); border-radius: 48px; background: var(--bg); color: var(--text); font: 600 14px/1.3 'BAPP Body', 'Open Sans', sans-serif; cursor: pointer; }
.button-primary { background: var(--text); color: var(--bg); }
.button .icon { width: 16px; height: 16px; margin-right: 8px; }
.button + .button { margin-left: 8px; }
#checklist-controls { display: flex; flex: none; }
button:focus-visible, input:focus-visible, summary:focus-visible { outline: 3px solid var(--muted); outline-offset: 2px; }

.figure-stage { position: relative; overflow: hidden; border-radius: 16px; background: var(--card); line-height: 0; }
.figure-stage img { display: block; width: 100%; height: auto; }
.figure-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.pin-marker { position: absolute; width: 28px; height: 28px; transform: translate(-50%, -100%); line-height: 0; }
.pin-marker svg, .pin-swatch svg { display: block; width: 100%; height: 100%; }
#copy-status { min-height: 22px; margin: 8px 0 0; color: var(--muted); font-size: 14px; }

#static-report { padding-top: 32px; }
.static-note { margin: 0 0 20px; color: var(--muted); }
.static-figure { max-width: 900px; margin-bottom: 40px; }
.static-figure h2 { margin-bottom: 12px; }
.legend, #checklist, .group-members { margin: 0; padding: 0; list-style: none; }
.legend { margin-top: 12px; }
.legend > li, #checklist > li { border-top: 1px solid var(--border); }
.legend > li:first-child, #checklist > li:first-child { border-top: 0; }
.check-item { display: flex; align-items: center; min-height: 44px; padding: 6px 0; }
#checklist .check-item:not(.empty) { cursor: pointer; }
.check-item.highlight .check-label { text-decoration: underline; text-underline-offset: 4px; }
.check-item.empty { color: var(--muted); }
.swatch { flex: none; width: 24px; height: 5px; margin-right: 12px; border-radius: 3px; }
.pin-swatch { flex: none; width: 24px; height: 20px; margin-right: 12px; line-height: 0; }
.check-label { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.check-item input { flex: none; width: 22px; height: 22px; margin: 0 12px 0 0; -webkit-appearance: none; appearance: none; border: 2px solid ${C.inputBorder}; border-radius: 6px; background: transparent center / 16px no-repeat; cursor: pointer; }
.check-item input:checked { border-color: ${C.light}; background-color: ${C.light}; background-image: url("data:image/svg+xml,${CHECK_MARK}"); }
.group-details { margin: -8px 0 8px 70px; }
.group-details summary { padding: 6px 0; color: var(--muted); font-size: 14px; cursor: pointer; }
.group-members { color: var(--muted); font-size: 14px; }
.group-members li { padding: 2px 0; }
.legend .group-members { margin: -8px 0 10px 36px; }
#checklist li > .group-members { margin: -8px 0 10px 70px; }

.colophon { display: flex; align-items: center; margin-top: 40px; padding-top: 20px; padding-bottom: 32px; color: var(--muted); font-size: 14px; }
.colophon svg { flex: none; width: 34px; height: auto; margin-right: 12px; }

@media (max-width: 900px) {
  #report-main { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 480px) {
  .page { padding-left: 16px; padding-right: 16px; }
  h1 { font-size: 25px; }
}
@media print {
  @page { margin: 14mm; }
  :root { color-scheme: light; --bg: #fff; --card: #fff; --raised: #fff; --border: #c8c8c8; --text: #000; --muted: #444; }
  body { font-size: 10.5pt; }
  .page { max-width: none; padding-left: 0; padding-right: 0; }
  #report-main, .static-note { display: none !important; }
  #static-report[hidden] { display: block !important; }
  .card { padding: 12px; border: 1px solid var(--border); break-inside: avoid; }
  .static-figure { max-width: none; margin: 0; break-before: page; page-break-before: always; }
  .static-figure h2 { break-after: avoid; }
  .figure-stage { display: inline-block; border-radius: 0; break-inside: avoid; }
  .figure-stage img { width: auto; max-width: 100%; max-height: 165mm; }
  .check-item { min-height: 0; }
  .legend > li { break-inside: avoid; }
  .legend .group-members { margin-top: 0; }
  .swatch, .status::before { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;
