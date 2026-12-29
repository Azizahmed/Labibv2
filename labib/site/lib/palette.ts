/**
 * The website's own colours, light and dark, over the kit's (`webVars` in @labib/brand keeps the names and has the logo's
 * charcoal, the buttons and the states, so the account and admin pages follow). The app shown inside a page keeps the
 * app's own colours: `.kit-look` in components/Root.tsx. `--coal` is the logo's charcoal in both looks, for what stays
 * dark in light too. Threads (`--sadu-*`) are the weave's (lib/sadu.ts); `--mud*` the house's (components/House.tsx).
 */
import { LOGO_COLORS } from '@labib/brand';

type Look = Record<string, string>;

const light: Look = {
  page: '#ffffff', raised: '#ffffff', sunken: '#f1f2f4', card: '#f6f7f8', coal: LOGO_COLORS.tile,
  ink: '#16181b', 'ink-2': '#42464d', muted: '#646971', line: '#e2e4e7', 'line-2': '#c4c8ce',
  wash: 'rgba(22, 24, 27, .06)', pop: '0 1px 2px rgba(22, 24, 27, .08), 0 24px 60px -18px rgba(22, 24, 27, .28)',
  'sadu-r': '#b3262a', 'sadu-o': '#eb9d2c', 'sadu-g': '#2f7f57', 'sadu-b': '#2f5fa8', 'sadu-w': '#f6f1e4', 'sadu-k': '#1b1512',
  mud: '#dcb583', 'mud-2': '#cda06a', 'on-mud': '#33200f', plaster: '#fbf6ea', hollow: '#2a1c12', ground: '#c08f58',
  sky: '#a9dcef', sun: '#f3c04a',
};
const dark: Look = {
  page: '#262624', raised: '#30302e', sunken: '#393937', card: '#2c2c2a',
  ink: '#eceae2', 'ink-2': '#c2c0b6', muted: '#a9a79d', line: '#3e3e38', 'line-2': '#5a5952',
  wash: 'rgba(236, 234, 226, .08)', pop: '0 1px 2px rgba(0, 0, 0, .5), 0 30px 80px -20px rgba(0, 0, 0, .85)',
  'sadu-r': '#a92428', 'sadu-o': '#dd922a', 'sadu-g': '#2c7651', 'sadu-b': '#2e5a9c', 'sadu-w': '#ece5d5', 'sadu-k': '#0f0c0a',
  mud: '#8a603a', 'mud-2': '#764f2e', 'on-mud': '#fbf1e2', plaster: '#ead9bf', hollow: '#160e08', ground: '#5d3d22',
  sky: '#2f6f8c', sun: '#e2b948',
};
const css = (look: Look) => Object.entries(look).map(([k, v]) => `--${k}:${v}`).join(';');

export const siteVars = { light: css(light), dark: css(dark) };
export const PAGE_COLOR = { light: light.page!, dark: dark.page! };
