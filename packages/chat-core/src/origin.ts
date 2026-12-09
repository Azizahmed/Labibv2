/**
 * The project Labib started from (the owner's ask, wave 5 #8): AppuBot, credited in Settings › About › View credits,
 * the one place a person sees its name. Its code is under the Apache License, Version 2.0, whose section 4 asks that
 * every copy carries the licence's text and a readable copy of the NOTICE file's attribution notices, so both are shown
 * there in full, word for word: `origin.json` holds the repository's own NOTICE and LICENSE (origin.test.ts holds them
 * equal to the files at the root).
 */
import type { Credit } from './credits';
import texts from './origin.json';

export const ORIGIN: Credit = {
  kind: 'code',
  name: 'AppuBot',
  by: 'Sarthak Gupta',
  url: 'https://github.com/sarthakguptadev/AppuBot',
  // the NOTICE file's own words about Labib, so the credit says no more and no less than the attribution does
  used: 'The project Labib started from. Labib is based on its code, used under the Apache License, Version 2.0. Labib is not AppuBot, and is not made, sponsored or approved by AppuBot’s maker.',
  license: 'Apache-2.0',
  licenseFile: 'Apache-2.0.txt',
};

/** The NOTICE file Labib carries, as it is at the repository's root (its attribution notices, the licence's limits). */
export const ORIGIN_NOTICE: string = texts.notice;

/** The Apache License, Version 2.0, as the repository's LICENSE file has it. */
export const ORIGIN_LICENSE: string = texts.license;
