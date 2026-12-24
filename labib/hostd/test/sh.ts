import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * The shells these tests run the host's scripts with. On Windows they are Git's: the `bash` on PATH there can be WSL's,
 * which sees other paths and may have no Linux in it.
 */
const git = process.platform === 'win32' ? join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin') : null;
export const BASH = git ? join(git, 'bash.exe') : 'bash';
export const SH = git ? join(git, 'sh.exe') : 'sh';

/** a path as those shells write it: C:\a\b is /c/a/b (tar would read `C:` as another machine's name) */
export const shPath = (p: string): string => (git ? p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`) : p);
