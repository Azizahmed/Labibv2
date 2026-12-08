import type { Plugin } from 'vite';

/** The specifiers the built host requires that it couldn't load from app.asar.unpacked: all but Node's own modules. */
export function voiceHostProblems(code: string): string[];
/** Throws when the built host at `file` requires anything it couldn't load beside itself in app.asar.unpacked. */
export function checkVoiceHost(file: string): void;
/** Builds src/main/voiceHost.ts into `<outDir>/voiceHost.js`, one CommonJS file with no chunks, and checks it. */
export function buildVoiceHost(options: { root: string; outDir: string; minify?: boolean; logLevel?: 'info' | 'warn' | 'error' | 'silent' }): Promise<string>;
/** For main's build: builds the voice host beside main's output once main is written (scripts/voiceHost.mjs). */
export function voiceHostPlugin(): Plugin;
