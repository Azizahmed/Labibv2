/**
 * Text as Nabra-Saudi reads it. Nabra is a Kokoro model trained on espeak-ng's Arabic phonemes (oddadmix's
 * `arabic_g2p.py`, through misaki and phonemizer), and sherpa-onnx 2 no longer carries espeak-ng: the voice host
 * phonemizes with piper-phonemize (espeak-ng 1.52 in WebAssembly, downloaded with the model) and hands sherpa the
 * phonemes. This makes them what the model was trained on: espeak's affricate ج as Kokoro's one symbol `ʤ` (misaki's
 * tie fixup), its mid-word syllable dots, dental and pharyngealization marks and brackets dropped (`clean_phonemes`).
 * On 438 Arabic sentences (FLEURS and Saudi chat) the phonemes match the training pipeline's word for word; only
 * the spacing around punctuation differs.
 *
 * Arabic's own comma, question mark and semicolon become the Latin ones first: espeak keeps those as pauses and
 * a question's rise, and drops the Arabic ones. Pure; part of the voice host (node only).
 */

/** the longest piece read in one pass: sherpa-onnx's Kokoro dies past ~356 symbols (k2-fsa/sherpa-onnx#4057) */
export const NABRA_MAX_PHONEMES = 250;

/** The text espeak-ng is given: Arabic punctuation as Latin, no tatweel, no bracketed citation marks. */
export function nabraInput(text: string): string {
  return text
    .replace(/ـ/g, '')
    .replace(/،/g, ',')
    .replace(/؟/g, '?')
    .replace(/؛/g, ';')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** espeak-ng's phonemes (one string per sentence) as the model's symbols. */
export function nabraPhonemes(sentences: readonly string[]): string {
  return sentences
    .join(' ')
    .replace(/dʒ/g, 'ʤ')
    .replace(/-/g, '')
    .replace(/(?<=\S)\.(?=\S)/gu, '')
    .replace(/[̪ˤ[\]{}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Phonemes in pieces of at most `max` symbols, cut after punctuation where it can, else at a space. */
export function phonemePieces(phonemes: string, max = NABRA_MAX_PHONEMES): string[] {
  const out: string[] = [];
  let rest = Array.from(phonemes);
  while (rest.length > max) {
    const head = rest.slice(0, max);
    let cut = -1;
    for (let k = head.length - 1; k > max / 3 && cut < 0; k--) if (/[,.;:!?]/.test(head[k]!) && head[k + 1] === ' ') cut = k + 1;
    for (let k = head.length - 1; k > 0 && cut < 0; k--) if (head[k] === ' ') cut = k;
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).join('').trim());
    rest = rest.slice(cut);
  }
  const last = rest.join('').trim();
  if (last) out.push(last);
  return out.filter(Boolean);
}
