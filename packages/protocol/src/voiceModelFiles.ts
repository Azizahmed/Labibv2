// LABIB: the speech models' files, moved here from the desktop's `voiceModels.ts` (main) so the phone downloads the
// same files from the same pinned URLs, checks the same sha256 and puts them in the same folders. Pure data and the
// pure helpers around it; the downloading itself stays in each app (`VoiceModelsStore` on the desktop, the phone's
// native downloader). Also how each model runs (`VOICE_STT_ENGINES`, `voiceTtsVoice`), moved from the desktop's `voiceEngine.ts`.
import { KOKORO_VOICES, SPEECH_VOICES, voiceFor, type SpeechVoice, type VoiceModelId, type VoiceSttModelId, type VoiceTtsModelId } from './voiceModels';

export interface VoiceModelFile {
  /** its name in the model's folder (may be in a subfolder: `tokenizer/vocab.json`) */
  name: string;
  bytes: number;
  sha256: string;
  /** its path under `base` when that isn't `name` (a file in a subfolder of the repo) */
  from?: string;
  /** where it comes from when that isn't under `base` at all: a pinned npm version on jsDelivr (Nabra's phonemizer) */
  url?: string;
}
export interface VoiceModelSpec {
  id: VoiceModelId;
  /** the folder under `voice-models` */
  dir: string;
  /** a pinned revision's `resolve/<sha>/` URL, ending in `/` */
  base: string;
  files: VoiceModelFile[];
}

/** piper-phonemize 1.6.1 (espeak-ng 1.52 in WebAssembly, GPL-3.0-or-later), as npm published it: Nabra's phonemes */
const PIPER_PHONEMIZE = 'https://cdn.jsdelivr.net/npm/piper-phonemize@1.6.1/';
/**
 * Supertone's own Supertonic 3 (OpenRAIL-M), a pinned revision: its fp32 vector estimator and vocoder. sherpa-onnx's
 * package quantized those two to int8, and its Arabic sounded rough (UTMOS 2.8 at 5 passes, 3.4 fp32 at 8).
 */
const SUPERTONE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/onnx/';
/** where the exported Nabra-Saudi model is published (a pinned Hugging Face revision) */
const NABRA_SAUDI_BASE = 'https://huggingface.co/Aziiizco/nabra-saudi-82m-sherpa-onnx/resolve/d47d2c9754c2496dbc7f0821decf39e3ba7db9fe/';
/** where the exported Nabra-Saudi-7M is published (a pinned Hugging Face revision) */
const NABRA_SAUDI_7M_BASE = 'https://huggingface.co/Aziiizco/nabra-saudi-7m-sherpa-onnx/resolve/560f90822b83124c8f4d21e690256ef8117206ff/';

/**
 * Nabra's phonemizer, beside each Nabra model in its own folder: piper-phonemize (`PIPER_PHONEMIZE`) and the Arabic and
 * English parts of its espeak-ng-data. The desktop reads them in WebAssembly, the phone's piper-phonemize their data.
 */
const NABRA_PHONEMIZER: VoiceModelFile[] = [
  { name: 'piper-phonemize/index.js', bytes: 2_720, sha256: 'f367468350d23b3843e81516ab4fdfcad84c852dda4c1748ae96b0e43d44fb1f', url: `${PIPER_PHONEMIZE}index.js` },
  { name: 'piper-phonemize/piper-phonemize-wasm-nodejs.js', bytes: 81_681, sha256: 'f660fce46fd47fc5f4cc91142c3dfb29a4243a2e16a608f248a4bef62ad7026f', url: `${PIPER_PHONEMIZE}piper-phonemize-wasm-nodejs.js` },
  { name: 'piper-phonemize/piper-phonemize-wasm-nodejs.wasm', bytes: 383_697, sha256: '0ae63ca8f7a8aec18459189a451b282bab060d9b35435d67c423902cd2eeda42', url: `${PIPER_PHONEMIZE}piper-phonemize-wasm-nodejs.wasm` },
  { name: 'piper-phonemize/piper-phonemize.node.js', bytes: 4_704, sha256: 'f3b23929d7fbdb6c898fa821b28920f99b3164d1ed7ccde711bc257c1b7684f5', url: `${PIPER_PHONEMIZE}piper-phonemize.node.js` },
  { name: 'piper-phonemize/package.json', bytes: 916, sha256: '4a1ec1d95b5e54045ef29d856ea4a5c74f4caa0b0850e335351b31a2063e898f', url: `${PIPER_PHONEMIZE}package.json` },
  { name: 'piper-phonemize/espeak-ng-data/phontab', bytes: 55_796, sha256: '886f3fa402cb0ba73d483aa8ad000af47a6b7cc06293c75a97913fba68a530f6', url: `${PIPER_PHONEMIZE}espeak-ng-data/phontab` },
  { name: 'piper-phonemize/espeak-ng-data/phonindex', bytes: 39_074, sha256: '3ca7b8fa3b42624e4b0f152707e7a39245fce569aa99ea47c055d9e622fcf0c4', url: `${PIPER_PHONEMIZE}espeak-ng-data/phonindex` },
  { name: 'piper-phonemize/espeak-ng-data/phondata', bytes: 550_424, sha256: '4e0288957874029a8c3c9f41a8f517ad4bf18127046decbdd4b9d1d6807ce3a3', url: `${PIPER_PHONEMIZE}espeak-ng-data/phondata` },
  { name: 'piper-phonemize/espeak-ng-data/intonations', bytes: 2_040, sha256: '3f8af65fd3eda9759a10f021d61361c120871f463515229c925995c7f90918cc', url: `${PIPER_PHONEMIZE}espeak-ng-data/intonations` },
  { name: 'piper-phonemize/espeak-ng-data/ar_dict', bytes: 478_165, sha256: '72316426e797777fe4df9420935a3b6a79b37d7e3f3948537ba71cd7b21b2541', url: `${PIPER_PHONEMIZE}espeak-ng-data/ar_dict` },
  { name: 'piper-phonemize/espeak-ng-data/en_dict', bytes: 166_944, sha256: '71bd330ba8a2e3e8076e631508208ef49449d6147c17b7bd2b4b1e1468292e35', url: `${PIPER_PHONEMIZE}espeak-ng-data/en_dict` },
  { name: 'piper-phonemize/espeak-ng-data/lang/sem/ar', bytes: 50, sha256: '43f418f8140e5a7bd7096963da20ccba9247f6be1fcdb08cb53dd7967dd72eee', url: `${PIPER_PHONEMIZE}espeak-ng-data/lang/sem/ar` },
  { name: 'piper-phonemize/espeak-ng-data/lang/gmw/en-US', bytes: 257, sha256: '41534c2a22df5dd4f1052ff9e1a33a3ea7bff5a26b5c02bdad5ba8ddb7524704', url: `${PIPER_PHONEMIZE}espeak-ng-data/lang/gmw/en-US` },
];

export const VOICE_MODEL_SPECS: Record<VoiceModelId, VoiceModelSpec> = {
  'parakeet-tdt-0.6b-v3': {
    id: 'parakeet-tdt-0.6b-v3',
    dir: 'parakeet-tdt-0.6b-v3-int8',
    base: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 652_184_281, sha256: 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247' },
      { name: 'decoder.int8.onnx', bytes: 11_845_275, sha256: '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e' },
      { name: 'joiner.int8.onnx', bytes: 6_355_277, sha256: '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3' },
      { name: 'tokens.txt', bytes: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
    ],
  },
  'whisper-turbo': {
    id: 'whisper-turbo',
    dir: 'whisper-turbo-int8',
    base: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo/resolve/2ca6ff69fc878651b770880507669577ac41c2ff/',
    files: [
      { name: 'turbo-encoder.int8.onnx', bytes: 674_716_297, sha256: 'b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b' },
      { name: 'turbo-decoder.int8.onnx', bytes: 361_080_764, sha256: '20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547' },
      { name: 'turbo-tokens.txt', bytes: 816_730, sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126' },
    ],
  },
  // AI4Bharat's IndicConformer Hindi (indicconformer_stt_hi_hybrid_ctc_rnnt_large, MIT), its CTC head as a NeMo CTC
  // model for sherpa-onnx, int8; tokens.txt is shared by the repo's 22 Indian languages
  'indicconformer-hi': {
    id: 'indicconformer-hi',
    dir: 'indicconformer-hi-int8',
    base: 'https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a/',
    files: [
      { name: 'model.int8.onnx', from: 'hi/model.int8.onnx', bytes: 197_595_593, sha256: '915c71e04dd7e5378a4057fdebb252b3a587188e4e99db6d7ce0909ad5ad05fa' },
      { name: 'tokens.txt', bytes: 67_605, sha256: 'ee60967630213f31951817ac8b402b92ec18cce80718a24a49b388e56672dfb2' },
    ],
  },
  // NVIDIA's Parakeet Unified English 0.6B (NVIDIA Open Model License), its offline (non-streaming) export, int8
  'parakeet-unified-en': {
    id: 'parakeet-unified-en',
    dir: 'parakeet-unified-en-0.6b-int8',
    base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming/resolve/8c3a10fb13408c7a7054f6898958bf1c64a8d6c7/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 654_040_552, sha256: '6716910b7a0833997fec7a410494c995d70124001a0e9b66d6370d6aced577e0' },
      { name: 'decoder.int8.onnx', bytes: 7_257_753, sha256: 'a5e223392c90e75f8144cdb5eb95af7625db389e39edef2bd1a9c872b3298fe6' },
      { name: 'joiner.int8.onnx', bytes: 1_735_860, sha256: '869f43f7d24595c55581ad3bf249a935fb8a71389fbdaa7504b9f46f93140f8a' },
      { name: 'tokens.txt', bytes: 8_952, sha256: 'dc0b4584ab2e4ddbf888425c076c61b736e7356a015250db7d307e6f1a8188ff' },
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
  // Cohere Transcribe 03-2026 (Apache 2.0), 14 languages, int8; the encoder's weights are in encoder.int8.onnx.data
  'cohere-transcribe': {
    id: 'cohere-transcribe',
    dir: 'cohere-transcribe-14-lang-int8',
    base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-cohere-transcribe-14-lang-int8-2026-04-01/resolve/156a470cf08eefe706a0004f3c52d9ee567ca7a0/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 3_090_822, sha256: 'cf704f8cfa90e3f0a76f9ffc05998bdf00ba9ae983192c14a85a3a5eb008b367' },
      { name: 'encoder.int8.onnx.data', bytes: 2_731_503_072, sha256: 'bcf1b7148c8518ae52df1ad2d2fc2b4e89261ea23e6c874eef1d9f55bcbaa4a3' },
      { name: 'decoder.int8.onnx', bytes: 153_250_705, sha256: '8372ca6c8ff4db8b916ca3592f5c757a715e691b9edec751ba19b29fc854baf9' },
      { name: 'tokens.txt', bytes: 207_437, sha256: '013ede043ae2480e3a9205cc34550d9686100cc682bacc90f702facdfbb93035' },
    ],
  },
  // Cohere Transcribe Arabic 07-2026 (Apache 2.0), fine-tuned from the above for Arabic and its dialects; int8 in the
  // same layout as the official export, by a third party (its tokens.txt is the official one, byte for byte)
  'cohere-transcribe-arabic': {
    id: 'cohere-transcribe-arabic',
    dir: 'cohere-transcribe-arabic-int8',
    base: 'https://huggingface.co/alkaoudabdullah/sherpa-onnx-cohere-transcribe-arabic-int8/resolve/20730128a5d6d7858a9392e0e5dc5d84c10d7057/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 104_834_671, sha256: '995cb6f19542cd20dc98937223800aa9e6adb8b9fc981c7fe7e8cd03863c5c5f' },
      { name: 'encoder.int8.onnx.data', bytes: 2_628_772_864, sha256: '4fba909662042ee39e995f31eedf04b3fb268f89d6a77c2942590cd71fc43db7' },
      { name: 'decoder.int8.onnx', bytes: 153_002_805, sha256: '15eb8f0c753fef8047182d0e45def0223ccb63800bc7dabb48ca2606eed42484' },
      { name: 'tokens.txt', bytes: 207_437, sha256: '013ede043ae2480e3a9205cc34550d9686100cc682bacc90f702facdfbb93035' },
    ],
  },
  // Nabra-Saudi-82M (oddadmix, Apache 2.0), nabra_saudi_82m_v0.pth (the checkpoint its demo serves) exported for
  // sherpa-onnx's Kokoro runtime (fp32: int8 weights read slower here). Its voice pack and symbols are Nabra-82M's, byte for byte. It reads espeak-ng's
  // phonemes: piper-phonemize and the Arabic and English parts of espeak-ng-data come with it, from npm.
  'nabra-saudi': {
    id: 'nabra-saudi',
    dir: 'nabra-saudi-82m',
    base: NABRA_SAUDI_BASE,
    files: [
      { name: 'model.onnx', bytes: 325_834_499, sha256: '7c15775a69877ca4a43562b21da954615ae4cb6fca8f02fedcd0b01c6ea68318' },
      { name: 'voices.bin', bytes: 522_240, sha256: '129d447a7c9bdce1d5b6cb5ecb789bbfd9f427b7775131a97dfa5638583b3b92' },
      { name: 'tokens.txt', bytes: 697, sha256: 'edfe98c9dd03d52ed8bd8d3cd906e32983cccd4e53b3ebc38f0bd4911276549d' },
      ...NABRA_PHONEMIZER,
    ],
  },
  // Nabra-Saudi-7M (oddadmix, Apache 2.0), nabra_saudi_7m.pth: distilled from the 82M (7.48M parameters), exported for
  // sherpa-onnx's Kokoro runtime with the original repo's kokoro_patched/ (its decoder widths), fp32 (fp16 didn't
  // convert, and is no faster on a CPU). Same inputs, voice pack and symbols as the 82M, byte for byte; read the same way.
  'nabra-saudi-7m': {
    id: 'nabra-saudi-7m',
    dir: 'nabra-saudi-7m',
    base: NABRA_SAUDI_7M_BASE,
    files: [
      { name: 'model.onnx', bytes: 30_642_521, sha256: 'b2258051ea35d829e9ed0f4e2c522c9280cbf7c667310ad7433b358782edc932' },
      { name: 'voices.bin', bytes: 522_240, sha256: '129d447a7c9bdce1d5b6cb5ecb789bbfd9f427b7775131a97dfa5638583b3b92' },
      { name: 'tokens.txt', bytes: 697, sha256: 'edfe98c9dd03d52ed8bd8d3cd906e32983cccd4e53b3ebc38f0bd4911276549d' },
      ...NABRA_PHONEMIZER,
    ],
  },
  // NVIDIA's Parakeet TDT 0.6B v2 (CC BY 4.0), English, int8
  'parakeet-tdt-0.6b-v2': {
    id: 'parakeet-tdt-0.6b-v2',
    dir: 'parakeet-tdt-0.6b-v2-int8',
    base: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/1ab9323565ddb038682214b292f588070a538ce2/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 652_184_296, sha256: 'a32b12d17bbbc309d0686fbbcc2987b5e9b8333a7da83fa6b089f0a2acd651ab' },
      { name: 'decoder.int8.onnx', bytes: 7_257_753, sha256: 'b6bb64963457237b900e496ee9994b59294526439fbcc1fecf705b31a15c6b4e' },
      { name: 'joiner.int8.onnx', bytes: 1_739_080, sha256: '7946164367946e7f9f29a122407c3252b680dbae9a51343eb2488d057c3c43d2' },
      { name: 'tokens.txt', bytes: 9_384, sha256: 'ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d' },
    ],
  },
  // Qwen3-ASR 0.6B (Apache 2.0), exported by Wasser1462, int8; its tokenizer in a folder of its own
  'qwen3-asr-0.6b': {
    id: 'qwen3-asr-0.6b',
    dir: 'qwen3-asr-0.6b-int8',
    base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25/resolve/68818b2313fe77bd06f6a7c5068ff3ef59d02b8a/',
    files: [
      { name: 'conv_frontend.onnx', bytes: 44_148_281, sha256: 'd22dc4423e0940e49884e903d2ea2f7e5567c14fc1aed97e4e26d6b8f208ef9e' },
      { name: 'encoder.int8.onnx', bytes: 182_491_662, sha256: '60748d3e6744a57c9c91e1b17424a6c2990567e8adceb0783940c03ed98fa9d9' },
      { name: 'decoder.int8.onnx', bytes: 755_914_231, sha256: '4f6885be5959ae26af3089d38ee7972c5fafbeeb1cf8d5e76eab6d8b61ca5771' },
      { name: 'tokenizer/merges.txt', bytes: 1_671_853, sha256: '8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5' },
      { name: 'tokenizer/tokenizer_config.json', bytes: 12_487, sha256: '4942d005604266809309cabc9f4e9cb89ce855d59b14681fdc0e1cc62ea26c4c' },
      { name: 'tokenizer/vocab.json', bytes: 2_776_833, sha256: 'ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910' },
    ],
  },
  // FunAudioLLM's SenseVoice Small (FunASR model license), Chinese, Cantonese, English, Japanese, Korean, int8
  'sensevoice-small': {
    id: 'sensevoice-small',
    dir: 'sensevoice-small-int8',
    base: 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09/resolve/355f4d4884d8afd08aef04b9007a8556d7b463b2/',
    files: [
      { name: 'model.int8.onnx', bytes: 237_115_547, sha256: '12ca1a2ae7ecf3e0019ef2822307ee0b5cadc9196569e379b4c4026f8205276d' },
      { name: 'tokens.txt', bytes: 315_894, sha256: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc' },
    ],
  },
  // Conway Research's Underdog Bark 3.0 Plus (CC BY 4.0, from Parakeet TDT 0.6B v3), converted for sherpa-onnx by
  // velddev (weights unchanged but int8); its LICENSE and NOTICE come along, as CC BY asks
  'bark-3.0-plus': {
    id: 'bark-3.0-plus',
    dir: 'underdog-bark-3.0-plus-int8',
    base: 'https://huggingface.co/velddev/Underdog-Bark-3.0-Plus-sherpa-onnx/resolve/5f95a80a9da9d392a38df8e9a6609e25be643d07/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 630_748_318, sha256: 'c32c6964e13877500701f1699d2fa92a7f6bc3cd700370ba884c09901c183a16' },
      { name: 'decoder.int8.onnx', bytes: 47_658_545, sha256: '89a081f0cf1500ec64e8a45f24f0bc10d1224aa334191e7f7e6f3226365b06b8' },
      { name: 'joiner.int8.onnx', bytes: 6_123_465, sha256: 'b8fe34824c5d2ec077489e4b4f66907cb47a971e1d34fe96915e9e5427df3c89' },
      { name: 'tokens.txt', bytes: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
      { name: 'NOTICE', bytes: 613, sha256: '0d4bc9bcb50fc5b239e573a7ec5765534636c13b7d312866a9b423ad0b8621cf' },
      { name: 'LICENSE', bytes: 18_657, sha256: '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411' },
    ],
  },
  // Conway Research's Underdog Bark 3.0 Clean (CC BY 4.0, Bark 3.0 Plus that drops fillers), converted as Plus is
  'bark-3.0-clean': {
    id: 'bark-3.0-clean',
    dir: 'underdog-bark-3.0-clean-int8',
    base: 'https://huggingface.co/velddev/Underdog-Bark-3.0-Clean-sherpa-onnx/resolve/bdcbdca05592e01e075a7a0179fe57ef0ccb50d5/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 630_748_321, sha256: 'dd8b0275d775ea664f0306764f80a6d9b357ed7d7a1fc15e8269b08b14e89c47' },
      { name: 'decoder.int8.onnx', bytes: 47_658_545, sha256: '8fb0c48ed66cbc43855912e2e1b75c50037e9d8d628eef11bcb5712b7eab7681' },
      { name: 'joiner.int8.onnx', bytes: 6_123_465, sha256: '2d9a8a895f38a2e132c5c4edf9de4af638c121664329f7a86c473190700c6378' },
      { name: 'tokens.txt', bytes: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
      { name: 'NOTICE', bytes: 615, sha256: '4e627d41fa10efedd84a7dbb915711b0b73c904af1fee8bacdd4a2387bcc5a10' },
      { name: 'LICENSE', bytes: 18_657, sha256: '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411' },
    ],
  },
  // NVIDIA's Nemotron 3.5 ASR streaming 0.6B (OpenMDW 1.1), exported with 1.12 s chunks (its most accurate), int8
  'nemotron-3.5-asr': {
    id: 'nemotron-3.5-asr',
    dir: 'nemotron-3.5-asr-1120ms-int8',
    base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-1120ms-int8-2026-06-11/resolve/cba1c96ca5ef0e8393b50584ae153a79145dc492/',
    files: [
      { name: 'encoder.int8.onnx', bytes: 657_601_521, sha256: '2fff2166acaa535bd969fb223c1f0783d71029f143cb298bc54c2afe85abf772' },
      { name: 'decoder.int8.onnx', bytes: 14_978_075, sha256: '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0' },
      { name: 'joiner.int8.onnx', bytes: 9_504_438, sha256: '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce' },
      { name: 'tokens.txt', bytes: 131_440, sha256: '729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a' },
    ],
  },
  // hexgrad's Kokoro 82M v1.0 (Apache 2.0), fp32: its English voices and lexicons (sherpa-onnx 2 reads Kokoro through
  // a lexicon only, no espeak-ng). The int8 model before 2026-11-29 sounded rougher (UTMOS 3.8, fp32 4.4, the original
  // 4.5) and read 2.4x slower on an x86 CPU; its own folder, so an int8 one on disk is never taken for it.
  'kokoro-en': {
    id: 'kokoro-en',
    dir: 'kokoro-1.0-en',
    base: 'https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_0/resolve/f7b96bb6bef5c5da4d3aa4f4e0498fbbf62dc78b/',
    files: [
      { name: 'model.onnx', bytes: 325_560_556, sha256: 'b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11' },
      { name: 'voices.bin', bytes: 28_200_960, sha256: '1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29' },
      { name: 'tokens.txt', bytes: 687, sha256: '6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425' },
      { name: 'lexicon-us-en.txt', bytes: 5_956_885, sha256: '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14' },
      { name: 'lexicon-gb-en.txt', bytes: 6_366_635, sha256: 'c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7' },
      { name: 'LICENSE', bytes: 11_358, sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30' },
    ],
  },
  'supertonic-3': {
    id: 'supertonic-3',
    dir: 'supertonic-3',
    base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/',
    files: [
      // these two are Supertone's own fp32 files in that package as well (the same bytes)
      { name: 'duration_predictor.onnx', from: 'duration_predictor.int8.onnx', bytes: 3_700_147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
      { name: 'text_encoder.onnx', from: 'text_encoder.int8.onnx', bytes: 36_416_150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
      // these two it quantized: Supertone's fp32 ones instead
      { name: 'vector_estimator.onnx', bytes: 256_534_781, sha256: '883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c', url: `${SUPERTONE}vector_estimator.onnx` },
      { name: 'vocoder.onnx', bytes: 101_424_195, sha256: '085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba', url: `${SUPERTONE}vocoder.onnx` },
      { name: 'unicode_indexer.bin', bytes: 262_144, sha256: '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30' },
      { name: 'voice.bin', bytes: 517_168, sha256: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' },
      { name: 'tts.json', bytes: 8_253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
      { name: 'LICENSE', bytes: 1_070, sha256: '0dfe0d0ba84416fe3879d9a34f4909d8d0137c78d1e95834177b0414ac096fa2' },
    ],
  },
};

export const voiceSpecBytes = (spec: VoiceModelSpec): number => spec.files.reduce((n, f) => n + f.bytes, 0);

/** where a file is fetched: the pinned revision's URL of its path, each segment encoded */
export const voiceFileUrl = (spec: VoiceModelSpec, f: VoiceModelFile): string => f.url ?? spec.base + (f.from ?? f.name).split('/').map(encodeURIComponent).join('/');

/** what `.ok` holds once every file checked out */
export const voiceModelMarker = (spec: VoiceModelSpec): string => JSON.stringify(spec.files.map((f) => [f.name, f.sha256]));

/**
 * How a speech model runs: NeMo transducers (Parakeet, Underdog Bark), NeMo CTC (IndicConformer), Whisper, Cohere
 * Transcribe, Qwen3-ASR, SenseVoice, and NeMo's cache-aware streaming transducer (Nemotron). The desktop's voice host
 * (`voiceHostCore.ts`) and the phone's native module both know these names.
 */
export type VoiceSttEngine = 'nemo-transducer' | 'nemo-ctc' | 'whisper' | 'cohere' | 'qwen3' | 'sense-voice' | 'nemo-streaming';
/** How a voice model runs; Nabra-Saudi is a Kokoro model read from espeak-ng's phonemes. */
export type VoiceTtsEngine = 'supertonic' | 'kokoro' | 'nabra';

/** how each speech model runs, and the silence some want before the words (Underdog Bark was scored with 0.25 s) */
export const VOICE_STT_ENGINES: Record<VoiceSttModelId, { engine: VoiceSttEngine; leadMs?: number }> = {
  'cohere-transcribe-2-nano': { engine: 'cohere' }, // LABIB
  'parakeet-unified-en': { engine: 'nemo-transducer' },
  'cohere-transcribe': { engine: 'cohere' },
  'cohere-transcribe-arabic': { engine: 'cohere' },
  'whisper-turbo': { engine: 'whisper' },
  'parakeet-tdt-0.6b-v2': { engine: 'nemo-transducer' },
  'parakeet-tdt-0.6b-v3': { engine: 'nemo-transducer' },
  'qwen3-asr-0.6b': { engine: 'qwen3' },
  'sensevoice-small': { engine: 'sense-voice' },
  'bark-3.0-plus': { engine: 'nemo-transducer', leadMs: 250 },
  'bark-3.0-clean': { engine: 'nemo-transducer', leadMs: 250 },
  'nemotron-3.5-asr': { engine: 'nemo-streaming' },
  'indicconformer-hi': { engine: 'nemo-ctc' },
};

/** how a voice of a voice model is asked for: its engine, the part of the model it needs, and its speaker id */
export function voiceTtsVoice(model: VoiceTtsModelId, voice: SpeechVoice): { engine: VoiceTtsEngine; variant?: string; speakerId: number } {
  const id = voiceFor(model, voice);
  // one speaker per style pack: a voice other than its own is a file of its own (`voices-<id>.bin`)
  if (model === 'nabra-saudi' || model === 'nabra-saudi-7m') return { engine: 'nabra', ...(id === 'af_msa' ? {} : { variant: id }), speakerId: 0 };
  if (model === 'kokoro-en') {
    const k = KOKORO_VOICES.find(([, v]) => v === id) ?? KOKORO_VOICES[0]!;
    return { engine: 'kokoro', variant: k[1].startsWith('b') ? 'gb' : 'us', speakerId: k[0] };
  }
  return { engine: 'supertonic', speakerId: Math.max(0, (SPEECH_VOICES as readonly string[]).indexOf(id)) };
}
