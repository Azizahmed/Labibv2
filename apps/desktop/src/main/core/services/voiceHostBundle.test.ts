import { fork } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildVoiceHost, voiceHostProblems } from '../../../../scripts/voiceHost.mjs';
import type { HostResponse } from './voiceHostCore';

// The packaged voice host runs from app.asar.unpacked/out/main, where voiceHost.js is the only file of out/main
// (electron-builder.yml `asarUnpack`); main's index.js stays in app.asar. From 2026.1203.4 on, Rolldown's shared
// runtime made it `require("./index.js")`, and every packaged voice call died with MODULE_NOT_FOUND.
const DESKTOP = resolve(__dirname, '../../../..');
const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

describe('voiceHostProblems', () => {
  it('flags the require of main that broke the packaged host', () => {
    expect(voiceHostProblems('require("./index.js");var e=new(require("./chunks/voiceHostCore-DrDlNC3r.js")).t;'))
      .toEqual(['./index.js', './chunks/voiceHostCore-DrDlNC3r.js']);
  });

  it("allows Node's own modules only", () => {
    expect(voiceHostProblems('let e=require("node:fs"),t=require(`node:module`),o=require("os");')).toEqual([]);
    expect(voiceHostProblems('const x=require("electron");import("sherpa-onnx-node")')).toEqual(['electron', 'sherpa-onnx-node']);
  });
});

describe('the built voice host', () => {
  it('is one file that starts and answers with nothing else beside it', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'voice-host-'));
    dirs.push(outDir);
    const file = await buildVoiceHost({ root: DESKTOP, outDir, logLevel: 'silent' });
    expect(readdirSync(outDir).sort()).toEqual(['tinyasr-relaxed.wasm', 'tinyasr.wasm', 'voiceHost.js']); // LABIB: TinyASR beside it

    // as voiceEngine.forkVoiceHost starts it, under plain Node instead of Electron-as-Node
    const child = fork(file, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let stderr = '';
    const ask = (m: unknown) => new Promise<HostResponse>((res) => { child.once('message', (r) => res(r as HostResponse)); child.send(m as object); });
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });
    try {
      const answer = await new Promise<HostResponse>((res, rej) => {
        child.once('message', (m) => res(m as HostResponse));
        child.once('exit', (code) => rej(new Error(`voice host exited (${code}): ${stderr}`)));
        child.send({ id: 7, type: 'warm', addonPath: join(outDir, 'no-addon.node'), modelDir: outDir, language: 'ar' });
      });
      // no sherpa-onnx addon here: the host is up and says so, rather than dying
      expect(answer).toMatchObject({ id: 7, error: 'runtime-unavailable' });
      // LABIB: TinyASR's own code is in the file; only its model is missing here
      expect(await ask({ id: 8, type: 'tiny.warm', modelDir: outDir, languages: ['ar'] })).toMatchObject({ id: 8, error: 'model-load-failed', detail: expect.stringMatching(/ENOENT.*\.gz/) });
    } finally {
      child.kill();
    }
  });
});
