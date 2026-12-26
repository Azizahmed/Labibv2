/** What the folder field and the folder browser both draw. */

/** A path as its folders (`head`, with the last separator) and the folder's own name (`tail`). */
export function splitPath(path: string): { head: string; tail: string } {
  const trimmed = path.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return at < 0 ? { head: '', tail: path } : { head: trimmed.slice(0, at + 1), tail: trimmed.slice(at + 1) };
}

export const FolderIcon = () => (
  <svg className="lb-ff-icon" width="18" height="18" viewBox="0 0 20 20" aria-hidden>
    <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.6 1.8H16a1.5 1.5 0 0 1 1.5 1.5v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
