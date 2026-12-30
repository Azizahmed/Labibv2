// LABIB: the speech model's files, moved here from the desktop's `voiceModels.ts` (main) so the phone downloads the
// same files from the same pinned URLs, checks the same sha256 and puts them in the same folder. Pure data and the
// pure helpers around it; the downloading itself stays in each app (`VoiceModelsStore` on the desktop, the phone's
// native downloader).
import type { VoiceModelId } from './voiceModels';

export interface VoiceModelFile {
  /** its name in the model's folder and under `base` */
  name: string;
  bytes: number;
  sha256: string;
}
export interface VoiceModelSpec {
  id: VoiceModelId;
  /** the folder under `voice-models` */
  dir: string;
  /** a pinned revision's `resolve/<sha>/` URL, ending in `/` */
  base: string;
  files: VoiceModelFile[];
}

export const VOICE_MODEL_SPECS: Record<VoiceModelId, VoiceModelSpec> = {
  // LABIB: TinyASR's Arabic and English models, the voice detector it needs, and tinylid, which tells the two languages
  // apart. Kept as they come (gzip), unpacked as they are loaded. The window's live dictation keeps its own copy of the
  // first three (`labib/packages/dictation/src/packs.ts`): the same files, which a test there checks.
  tinyasr: {
    id: 'tinyasr',
    dir: 'tinyasr-ar-en',
    base: 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/',
    files: [
      { name: 'ar.tzf.gz', bytes: 31_288_207, sha256: '5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4' },
      { name: 'en-ru-uk.tzf.gz', bytes: 33_400_935, sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53' },
      { name: 'silero_vad.onnx.gz', bytes: 1_936_861, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' },
      { name: 'tinylid.bin.gz', bytes: 3_878_012, sha256: '3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79' },
    ],
  },
  // LABIB: Cohere Transcribe 2.0 Nano (Apache 2.0, 450M parameters, 14 languages), int4. No official sherpa-onnx export
  // exists yet (k2-fsa/sherpa-onnx issue 4418): this is the community package whose decoder loads on ONNX Runtime
  // 1.28.2, the one inside sherpa-onnx 2.0.x (the first layout crashed it), through the same Cohere interface. Each
  // `.onnx` finds its weights in the `.data` file beside it by that name, so no file is renamed.
  'cohere-transcribe-2-nano': {
    id: 'cohere-transcribe-2-nano',
    dir: 'cohere-transcribe-2-nano-int4',
    base: 'https://huggingface.co/choppli/choppli-cohere-transcribe-2-nano-sherpa/resolve/9a7bd0840fd99dc24dd6191544b72938b94448f1/',
    files: [
      { name: 'encoder.onnx', bytes: 378_953, sha256: 'fe9533c8ca1751a387f953dee23630b93af3a4200753e8c9adc024fb8d13f8c2' },
      { name: 'encoder.onnx.data', bytes: 375_134_208, sha256: '11578f6b291907a062353bdd0fdfb96d68bf12283b007d9638e5fbd0ae24d984' },
      { name: 'decoder.onnx', bytes: 362_820, sha256: '51c9adbf4d6a2524d2024a2ca445152e171dd735c7637c75f229f608a1cb2e19' },
      { name: 'decoder.onnx.data', bytes: 311_586_816, sha256: '6c0ca42832d509d6700af31141d2f7d3c6f643c294b4b7532f7a949722d60a70' },
      { name: 'tokens.txt', bytes: 207_432, sha256: '21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899' },
    ],
  },
};

export const voiceSpecBytes = (spec: VoiceModelSpec): number => spec.files.reduce((n, f) => n + f.bytes, 0);

/** where a file is fetched: the pinned revision's URL of its path, each segment encoded */
export const voiceFileUrl = (spec: VoiceModelSpec, f: VoiceModelFile): string => spec.base + f.name.split('/').map(encodeURIComponent).join('/');

/** what `.ok` holds once every file checked out */
export const voiceModelMarker = (spec: VoiceModelSpec): string => JSON.stringify(spec.files.map((f) => [f.name, f.sha256]));
