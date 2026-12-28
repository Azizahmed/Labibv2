/** The web version's first screens: the page before its script, and the card that takes its place. */
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FrontButton, WebFront } from '../src/webFront';
import { firstPaint } from '../src/webFront/firstPaint';

const at = (p: string): string => fileURLToPath(new URL(p, import.meta.url)).replace(/[\\/]$/, '');

describe('the web version’s first screens', () => {
  it('paints before any script: the face over the card, light until the app says dark, with nothing the page’s policy refuses', () => {
    const html = firstPaint(at('../../brand'), at('..'));
    expect(html).toContain('class="wf wf-first" role="status"');
    expect(html).toContain('.dark .wf-first{');
    expect(html).not.toContain('prefers-color-scheme');
    expect(html).toContain('prefers-reduced-motion');
    expect(html).not.toMatch(/<script|\son\w+=|url\((?!#)|https?:|style="/);
  });

  it('says what is under way to a screen reader, and shows the two finding each other', () => {
    const html = renderToStaticMarkup(<WebFront live pair="waking" title="Waking" line="A minute" />);
    expect(html).toMatch(/role="status"><h1>Waking<\/h1><p>A minute<\/p>/);
    expect(html).toContain('data-link="find"');
    expect(html.match(/aria-hidden="true"/g)!.length).toBe(3);
  });

  it('is Labib’s own face while nothing is known, and a failure is not a status', () => {
    expect(renderToStaticMarkup(<WebFront live title="Opening" />)).not.toContain('mark-scene');
    const failed = renderToStaticMarkup(<WebFront pair="failed" title="No" actions={<FrontButton main onClick={() => undefined}>Try again</FrontButton>} />);
    expect(failed).toContain('data-link="off"');
    expect(failed).not.toContain('role="status"');
    expect(failed).toContain('<button type="button" class="wf-btn main">Try again</button>');
  });
});
