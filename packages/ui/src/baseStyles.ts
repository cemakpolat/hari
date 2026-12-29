// Native-element defaults for everything inside a ThemeProvider.
//
// Components set size and colour with inline styles. Those can't express hover, focus,
// placeholder or select-arrow styling, so that lives here. `:where()` keeps specificity at
// zero, so consumer CSS always wins. `!important` is used only where inline styles would
// otherwise hide the focus ring or select arrow.

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23808a9a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E")`;

export const BASE_STYLES = `
:where([data-hari-theme]) { accent-color: var(--hari-accent); -webkit-font-smoothing: antialiased; line-height: 1.5; }
:where([data-hari-theme]) :where(*, *::before, *::after) { box-sizing: border-box; }
:where([data-hari-theme]) ::selection { background: var(--hari-accent); color: var(--hari-accent-text); }
:where([data-hari-theme]) ::placeholder { color: var(--hari-text-muted); opacity: 1; }

:where([data-hari-theme]) :where(button, input, select, textarea) { font-family: inherit; letter-spacing: inherit; }
:where([data-hari-theme]) :where(button, summary, select, label:has(input)) { cursor: pointer; }
:where([data-hari-theme]) :where(button, input, select, textarea, a, summary) {
  transition: background-color .15s, border-color .15s, color .15s, box-shadow .15s, filter .15s;
}
:where([data-hari-theme]) :where(button) {
  padding: .45rem .875rem; font-size: .8125rem; font-weight: 500;
  color: var(--hari-text); background-color: var(--hari-surface);
  border: 1px solid var(--hari-border); border-radius: var(--hari-radius-md);
}
:where([data-hari-theme]) :where(input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color]), select, textarea) {
  padding: .5rem .75rem; font-size: .875rem;
  color: var(--hari-text); background-color: var(--hari-surface);
  border: 1px solid var(--hari-border); border-radius: var(--hari-radius-md);
}
:where([data-hari-theme]) :where(input[type=checkbox], input[type=radio]) { width: 1rem; height: 1rem; }
[data-hari-theme] select:not([multiple], [size]) {
  appearance: none; -webkit-appearance: none;
  background-image: ${CHEVRON} !important; background-repeat: no-repeat !important;
  background-position: right .5rem center !important; background-size: 1rem !important;
  padding-right: 1.875rem !important;
}
[data-hari-theme] button:hover:not(:disabled) { filter: brightness(var(--hari-hover, .96)); }
[data-hari-theme] button:active:not(:disabled) { filter: brightness(var(--hari-active, .9)); }
[data-hari-theme] :where(button, input, select, textarea, a, summary, [tabindex]):focus-visible {
  outline: 2px solid var(--hari-border-focus) !important; outline-offset: 2px;
}
:where([data-hari-theme]) :where(button, input, select, textarea):where(:disabled) { cursor: not-allowed; opacity: .55; }

:where([data-hari-theme]) :where(table) { border-collapse: collapse; font-variant-numeric: tabular-nums; }
:where([data-hari-theme]) :where(a) { color: var(--hari-accent); text-underline-offset: .2em; }
:where([data-hari-theme]) :where(code, pre, kbd) { font-family: var(--hari-font-mono); }
:where([data-hari-theme]) :where(*) { scrollbar-width: thin; scrollbar-color: var(--hari-border) transparent; }

@media (prefers-reduced-motion: reduce) {
  :where([data-hari-theme]) * { transition-duration: .01ms !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
}
`;
