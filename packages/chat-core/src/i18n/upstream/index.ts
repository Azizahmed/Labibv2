import { en as coreEn } from './core.en';
import coreAr from './core.ar';
import { en as sharedEn } from './shared.en';
import sharedAr from './shared.ar';
import { en as prefsEn } from './prefs.en';
import prefsAr from './prefs.ar';
import { en as cloudEn } from './cloud.en';
import cloudAr from './cloud.ar';
import { en as chatEn } from './chat.en';
import chatAr from './chat.ar';
import { en as shellEn } from './shell.en';
import shellAr from './shell.ar';
import { en as mainEn } from './main.en';
import mainAr from './main.ar';

export const UPSTREAM_EN: Record<string, string> = { ...coreEn, ...sharedEn, ...prefsEn, ...cloudEn, ...chatEn, ...shellEn, ...mainEn };
export const UPSTREAM_AR: Record<string, string> = { ...coreAr, ...sharedAr, ...prefsAr, ...cloudAr, ...chatAr, ...shellAr, ...mainAr };
