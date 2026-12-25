import { Fragment } from 'react';
import { SUPPORT_EMAIL } from '@/lib/site';

/** the support address as a link, left to right inside Arabic */
export const Support = () => <a href={`mailto:${SUPPORT_EMAIL}`} className="email"><bdi dir="ltr">{SUPPORT_EMAIL}</bdi></a>;

/** a line of words with `{support}` and other `{name}` parts put in */
export function Words({ text, parts = {} }: { text: string; parts?: Record<string, React.ReactNode> }) {
  const all: Record<string, React.ReactNode> = { support: <Support />, ...parts };
  return <>{text.split(/(\{\w+\})/).map((p, i) => { const k = /^\{(\w+)\}$/.exec(p)?.[1]; return <Fragment key={i}>{k && k in all ? all[k] : p}</Fragment>; })}</>;
}
