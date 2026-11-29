/**
 * The chat's look as the specification's theme variables (`hostContext.styles.variables`, apps.mdx "Theming"): each
 * standard key from the window's own tokens (AppuBot's `--ab-*`, Tailwind's `--font-*`), read as the window has them
 * now, so an app follows the chat's light or dark scheme and its Messages theme. A token the window doesn't have is
 * left out (the view falls back on its own default for it).
 */

/** the spec's key ← the window's token (or a value of Labib's own) */
const FROM_TOKENS: Record<string, string> = {
  '--color-background-primary': '--ab-bg',
  '--color-background-secondary': '--ab-surface',
  '--color-background-tertiary': '--ab-surface-2',
  '--color-background-inverse': '--ab-inverse',
  '--color-background-info': '--ab-accent-soft',
  '--color-background-danger': '--ab-danger-soft',
  '--color-background-success': '--ab-success-soft',
  '--color-background-warning': '--ab-warning-soft',
  '--color-background-disabled': '--ab-surface-2',
  '--color-text-primary': '--ab-fg',
  '--color-text-secondary': '--ab-fg-2',
  '--color-text-tertiary': '--ab-muted',
  '--color-text-inverse': '--ab-bg',
  '--color-text-ghost': '--ab-muted',
  '--color-text-info': '--ab-link',
  '--color-text-danger': '--ab-danger',
  '--color-text-success': '--ab-success',
  '--color-text-warning': '--ab-warning',
  '--color-text-disabled': '--ab-muted',
  '--color-border-primary': '--ab-border',
  '--color-border-secondary': '--ab-border-subtle',
  '--color-border-tertiary': '--ab-hairline',
  '--color-border-inverse': '--ab-inverse',
  '--color-border-info': '--ab-link',
  '--color-border-danger': '--ab-danger',
  '--color-border-success': '--ab-success',
  '--color-border-warning': '--ab-warning',
  '--color-border-disabled': '--ab-border-subtle',
  '--color-ring-primary': '--ab-ring',
  '--color-ring-secondary': '--ab-ring',
  '--color-ring-inverse': '--ab-inverse',
  '--color-ring-info': '--ab-link',
  '--color-ring-danger': '--ab-danger',
  '--color-ring-success': '--ab-success',
  '--color-ring-warning': '--ab-warning',
  '--font-sans': '--font-sans',
  '--font-mono': '--font-mono',
  '--shadow-sm': '--ab-shadow-raised',
  '--shadow-md': '--ab-shadow-lift',
  '--shadow-lg': '--ab-shadow-pop',
};

/** the chat's own measures (its text is 15px, a control's corner 10px, the reply bubble's 16–18px) */
const FIXED: Record<string, string> = {
  '--color-background-ghost': 'transparent',
  '--color-border-ghost': 'transparent',
  '--font-weight-normal': '400',
  '--font-weight-medium': '500',
  '--font-weight-semibold': '600',
  '--font-weight-bold': '700',
  '--font-text-xs-size': '12px',
  '--font-text-sm-size': '13px',
  '--font-text-md-size': '15px',
  '--font-text-lg-size': '17px',
  '--font-heading-xs-size': '13px',
  '--font-heading-sm-size': '15px',
  '--font-heading-md-size': '17px',
  '--font-heading-lg-size': '20px',
  '--font-heading-xl-size': '24px',
  '--font-heading-2xl-size': '30px',
  '--font-heading-3xl-size': '36px',
  '--font-text-xs-line-height': '1.4',
  '--font-text-sm-line-height': '1.45',
  '--font-text-md-line-height': '1.5',
  '--font-text-lg-line-height': '1.5',
  '--font-heading-xs-line-height': '1.35',
  '--font-heading-sm-line-height': '1.3',
  '--font-heading-md-line-height': '1.3',
  '--font-heading-lg-line-height': '1.25',
  '--font-heading-xl-line-height': '1.2',
  '--font-heading-2xl-line-height': '1.15',
  '--font-heading-3xl-line-height': '1.1',
  '--border-radius-xs': '4px',
  '--border-radius-sm': '6px',
  '--border-radius-md': '10px',
  '--border-radius-lg': '14px',
  '--border-radius-xl': '18px',
  '--border-radius-full': '9999px',
  '--border-width-regular': '1px',
  '--shadow-hairline': '0 0 0 1px var(--color-border-tertiary, rgba(127,127,127,.15))',
};

/** The theme variables, `read` giving the window's value of one of its tokens ('' when it has none). */
export function hostStyleVariables(read: (token: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, token] of Object.entries(FROM_TOKENS)) {
    const v = read(token).trim();
    // a value is passed as a CSS value, never anything that could close a rule
    if (v && v.length <= 400 && !/[;{}<>]/.test(v)) out[key] = v;
  }
  return { ...out, ...FIXED };
}
