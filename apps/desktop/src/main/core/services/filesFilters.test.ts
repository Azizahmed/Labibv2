import { describe, expect, it } from 'vitest';
import { isVoiceFile } from '../store';
import { latestPage } from './files';

// LABIB: feedback 2026-12-20 #3 (voice conversations aren't Files) and #5 (a page built again takes its place in Pages)
describe('what Files and Pages leave out', () => {
  it('knows a voice conversation by its mark, or by the names Labib gives recordings and spoken replies', () => {
    expect(isVoiceFile({ name: 'notes.webm', mimeType: 'audio/webm', voice: true })).toBe(true);
    expect(isVoiceFile({ name: 'voice-2026-12-07.webm', mimeType: 'audio/webm' })).toBe(true);
    expect(isVoiceFile({ name: 'reply-abc.ogg', mimeType: 'audio/ogg' })).toBe(true);
    expect(isVoiceFile({ name: 'podcast.mp3', mimeType: 'audio/mpeg' })).toBe(false);
    expect(isVoiceFile({ name: 'voice-memo.pdf', mimeType: 'application/pdf' })).toBe(false);
  });

  it('keeps the newest page of each chat and title, and leaves other lists alone', () => {
    const newestFirst = [
      { id: 'b', threadId: 't1', caption: 'Sales', name: 'sales.html' },
      { id: 'a', threadId: 't1', caption: 'sales ', name: 'sales.html' },
      { id: 'c', threadId: 't2', caption: 'Sales', name: 'sales.html' },
      { id: 'd', threadId: 't1', caption: 'Costs', name: 'costs.html' },
    ];
    expect(newestFirst.filter(latestPage(true)).map((f) => f.id)).toEqual(['b', 'c', 'd']);
    expect(newestFirst.filter(latestPage(false)).map((f) => f.id)).toEqual(['b', 'a', 'c', 'd']);
  });
});
