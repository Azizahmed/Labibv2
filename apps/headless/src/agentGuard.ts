/**
 * Imported first by `main.ts`, so it runs before any other module of the core is evaluated (one that keeps
 * `promisify(execFile)` from its first line included): with `LABIB_AGENT_USER` set, every program this process starts runs
 * as that user, and its own access checks count its dac_override (`agentUser.ts`). Stops the process when that can't be done: the core never runs agents as itself there.
 */
import { honourDacOverride, runChildrenAs } from './agentUser';

const user = process.env.LABIB_AGENT_USER;
if (user) {
  try {
    runChildrenAs(user);
    honourDacOverride();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
