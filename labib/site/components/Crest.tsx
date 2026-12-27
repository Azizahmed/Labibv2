/** A Najdi roof line: the stepped crest, and the row of small openings under it, each one repeating picture. */
export const Repeat = ({ id, w, h, d }: { id: string; w: number; h: number; d: string }) => {
  const name = `house-${id.replace(' ', '-')}`;
  return <svg className={id} width="100%" height={h} aria-hidden="true" focusable="false"><defs><pattern id={name} width={w} height={h} patternUnits="userSpaceOnUse"><path d={d} fill="currentColor" /></pattern></defs><rect width="100%" height={h} fill={`url(#${name})`} /></svg>;
};

export const Crest = ({ id }: { id: string }) => <Repeat id={`crest ${id}`} w={32} h={24} d="M0 24V20H4V16H8V8H12V0H20V8H24V16H28V20H32V24z" />;

/** a plan's house: a lit window for each agent that can work at the same time. `faces`: the pictures' addresses */
const PANE: Record<number, number> = { 2: 58, 5: 42, 11: 34, 25: 22 };
export function Windows({ id, count, faces }: { id: string; count: number; faces: string[] }) {
  return (
    <div className="porch" aria-hidden="true">
      <Crest id={id} />
      <div className="panes" style={{ '--pane': `${PANE[count] ?? 34}px` } as React.CSSProperties}>
        {Array.from({ length: count }, (_, i) => <img key={i} className="ff-img" src={faces[i % faces.length]} alt="" width={40} height={40} loading="lazy" decoding="async" />)}
      </div>
    </div>
  );
}
