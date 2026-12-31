/**
 * What a problem report sent from the app says about the app itself: a few plain lines, shown to the person before
 * they send it and left out if they choose. Versions, the system, the language and which engines are set up; never a
 * chat, a file, a name, an address of the computer, or a key. Pure, so the test can hold it to that.
 */
export interface AppFacts {
  version: string; system: string; web: boolean; language: string;
  /** the computer on screen, when it isn't this one: its own Labib */
  cloud?: { version?: string | undefined } | undefined;
  /** the engines set up, by name, and whether each is signed in */
  engines: { name: string; ready: boolean }[];
  agents: number; paused: boolean;
}

export function appFacts(f: AppFacts): string {
  return [
    `Labib ${f.version} (${f.web ? 'web' : f.system})`,
    ...(f.cloud ? [`Cloud computer: Labib ${f.cloud.version ?? '?'}`] : []),
    `Language: ${f.language}`,
    `Agents: ${f.agents}${f.paused ? ', stopped' : ''}`,
    `Engines: ${f.engines.length ? f.engines.map((e) => `${e.name}${e.ready ? '' : ' (not signed in)'}`).join(', ') : 'none'}`,
  ].join('\n');
}
