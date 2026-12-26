import { describe, expect, it } from 'vitest';
import { AVATAR_STATES, PORTRAITS, avatarForBot, portraitStyle, safeId, shapeStyle, styleSvg } from '@labib/avatar';
import { NATIVE_BLEND_MODES, nativeSafeSvg } from './nativeSvg';

const modes = (xml: string) => [...xml.matchAll(/<feBlend\b[^>]*\bmode="([^"]*)"/g)].map((m) => m[1]);

describe('faces a phone can draw', () => {
  it('turns a blend mode react-native-svg would abort on into a pass-through of the picture under it', () => {
    const out = nativeSafeSvg('<filter><feBlend in="grain" in2="SourceGraphic" mode="soft-light" result="matte"/><feComposite in="matte"/></filter>');
    expect(out).toBe('<filter><feOffset in="SourceGraphic" dx="0" dy="0" result="matte"/><feComposite in="matte"/></filter>');
  });

  it('leaves the blend modes the phone draws, and markup without blends, as they are', () => {
    const ok = '<feBlend in="a" in2="b" mode="multiply" result="c"/><feBlend in="a"/>';
    expect(nativeSafeSvg(ok)).toBe(ok);
    expect(nativeSafeSvg('<svg><circle r="2"/></svg>')).toBe('<svg><circle r="2"/></svg>');
  });

  it('gives every face, in every state, only blend modes the phone draws', () => {
    for (const id of ['bot_a', 'bot_mx074dh38dhz4101', 'bot_mx09hb32e0zdqb09', 'z', 'bot_12345']) {
      for (const color of [undefined, '#c0392b', '#2e86de']) {
        for (const state of AVATAR_STATES) {
          const xml = styleSvg(avatarForBot({ id, color }), { id: safeId(`f-${id}-${state}`), state, framed: true });
          for (const m of modes(nativeSafeSvg(xml))) expect(NATIVE_BLEND_MODES.has(m!)).toBe(true);
        }
      }
    }
  });

  it('draws every character with elements react-native-svg has', () => {
    const drawable = new Set(['svg', 'defs', 'clipPath', 'pattern', 'rect', 'path', 'g', 'circle', 'image']);
    for (const p of PORTRAITS) {
      for (const state of AVATAR_STATES) {
        const xml = nativeSafeSvg(styleSvg(portraitStyle(p, 23), { id: 'f', state }));
        for (const [, tag] of xml.matchAll(/<([A-Za-z]+)/g)) expect(drawable.has(tag!)).toBe(true);
      }
    }
  });

  it('is needed by the kit’s own faces: they do use a mode the phone cannot draw', () => {
    const xml = styleSvg(shapeStyle('cloud', 7), { id: 'f', state: 'idle', framed: true });
    expect(modes(xml).some((m) => !NATIVE_BLEND_MODES.has(m!))).toBe(true);
  });
});
