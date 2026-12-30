import { browserShelf, haveAll } from './files';
import { packFor, VAD_FILE } from './packs';

/** Whether a language's files are on this device already. */
export async function dictationReady(language: string): Promise<boolean> {
  const pack = packFor(language);
  return pack ? haveAll([pack.file, VAD_FILE], browserShelf()).catch(() => false) : false;
}
