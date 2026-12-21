// LABIB: which page Pages has open (feedback 2026-12-20 #5): a page an agent built opens in Pages, full size, with its
// chat beside it, from the list or from the card the chat shows in its place.
import { create } from 'zustand';
import type { FileAttachment } from '@appubot/protocol';
import { ui } from '../../lib/store';

export const usePagesNav = create<{ open: FileAttachment | null }>()(() => ({ open: null }));

/** Pages, with this page open; `threadId`: the chat it was built in, when the page itself doesn't say */
export function openInPages(file: FileAttachment, threadId?: string): void {
  usePagesNav.setState({ open: threadId && !file.threadId ? { ...file, threadId } : file });
  ui.openPage('pages');
}

/** back to the list of pages */
export function closePageInPages(): void {
  usePagesNav.setState({ open: null });
}
