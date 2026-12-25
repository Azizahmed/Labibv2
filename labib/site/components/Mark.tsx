/** Labib's mark, drawn as shapes so its eyes can open and close (@labib/brand's mark.ts; the motion is mark.css's) */
import { markParts, type MarkEyes, type MarkKind } from '@labib/brand';

export function Mark({ eyes = 'open', kind = 'labib' }: { eyes?: MarkEyes; kind?: MarkKind }) {
  const m = markParts(kind);
  return <svg className="mark" viewBox={m.viewBox} width={m.width} data-eyes={eyes} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: m.inner }} />;
}
