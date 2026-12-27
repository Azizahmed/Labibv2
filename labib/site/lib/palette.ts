/**
 * The website's own colours, light and dark, over the kit's (`webVars` in @labib/brand keeps the names, so the account
 * and admin pages follow). The app shown inside a page keeps the app's own colours: `.kit-look` in components/Root.tsx.
 * Threads (`--sadu-*`) are the weave's (lib/sadu.ts); `--mud*` the house's (components/House.tsx).
 */
type Look = Record<string, string>;

const light: Look = {
  page: '#ffffff', raised: '#ffffff', sunken: '#f3f4f1', card: '#f5f6f3',
  ink: '#121512', 'ink-2': '#3e453f', muted: '#636b64', line: '#e1e5df', 'line-2': '#c3cac2',
  moss: '#1f6b45', 'on-moss': '#ffffff', deep: '#1c6340', soft: '#e3f1e8', block: '#12442b',
  wash: 'rgba(18, 21, 18, .06)', pop: '0 1px 2px rgba(18, 21, 18, .08), 0 24px 60px -18px rgba(18, 21, 18, .28)',
  'sadu-r': '#b3262a', 'sadu-o': '#eb9d2c', 'sadu-g': '#2f7f57', 'sadu-b': '#2f5fa8', 'sadu-w': '#f6f1e4', 'sadu-k': '#1b1512',
  mud: '#dcb583', 'mud-2': '#cda06a', 'on-mud': '#33200f', plaster: '#fbf6ea', hollow: '#2a1c12', ground: '#c08f58',
  sky: '#a9dcef', sun: '#f3c04a',
};
const dark: Look = {
  page: '#0b0d0b', raised: '#161916', sunken: '#1c201c', card: '#141714',
  ink: '#f4f6f2', 'ink-2': '#c6ccc5', muted: '#98a198', line: '#262b26', 'line-2': '#414942',
  moss: '#86cfa4', 'on-moss': '#0b0d0b', deep: '#8fd6ac', soft: '#14281d', block: '#06100a',
  wash: 'rgba(244, 246, 242, .08)', pop: '0 1px 2px rgba(0, 0, 0, .5), 0 30px 80px -20px rgba(0, 0, 0, .85)',
  'sadu-r': '#a92428', 'sadu-o': '#dd922a', 'sadu-g': '#2c7651', 'sadu-b': '#2e5a9c', 'sadu-w': '#ece5d5', 'sadu-k': '#0f0c0a',
  mud: '#8a603a', 'mud-2': '#764f2e', 'on-mud': '#fbf1e2', plaster: '#ead9bf', hollow: '#160e08', ground: '#5d3d22',
  sky: '#2f6f8c', sun: '#e2b948',
};
const css = (look: Look) => Object.entries(look).map(([k, v]) => `--${k}:${v}`).join(';');

export const siteVars = { light: css(light), dark: css(dark) };
export const PAGE_COLOR = { light: light.page!, dark: dark.page! };
