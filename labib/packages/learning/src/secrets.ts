/**
 * Nothing secret is ever learned: a lesson that holds one is dropped whole (never cut down and kept), and the
 * conversation the reflection reads has them hidden first. What counts: the Vault's own values (passed in), keys and
 * tokens (`looksSecret`, the catalogue's), card numbers (Luhn), IBANs, a password, PIN or code said with its word
 * ("my password is…", "the code is 4821", "كلمة السر…", "الرمز 4821"), and any long run of digits (an account or ID
 * number). Pure.
 */
import { hideKnownSecrets, looksSecret } from '@labib/catalogue';
import { asciiDigits, fold } from './text';

export const SECRET_MARK = '[secret]';

/** A run of 13 to 19 digits (spaces or dashes between groups) that passes the Luhn check: a card number. */
function hasCardNumber(text: string): boolean {
  for (const m of text.matchAll(/(?:\d[ -]?){12,18}\d/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) continue;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/;
/** an account, ID or card number: ten digits or more in a row */
const LONG_NUMBER = /\d{10,}/;
/** the word for a secret, then (within a few words) what it is */
const SECRET_WORD_EN = /\b(?:password|passcode|passwd|pwd|pin|otp|one[- ]time code|verification code|security code|cvv|cvc|2fa code|auth code|login code|secret|api key|token|recovery code|backup code|seed phrase)\b/;
const SECRET_WORD_AR = /(?:كلمه السر|كلمه المرور|كلمه سر|الباسورد|باسورد|الرقم السري|رقم سري|الرمز السري|رمز التحقق|رمز التاكيد|كود التحقق|رمز الدخول|الرمز|الكود|رمز|كود|المفتاح السري|التوكن)/u;
/** a value said with its word: "password is hunter2", "the code: 4821", "كلمة السر: abc" */
const SAID_EN = /\b(?:password|passcode|passwd|pwd|secret|token)\b\s*(?:is|was|=|:)\s*\S{3,}/;
/** a code said with its word holds a digit: "the code is in src/" is not one */
const SAID_EN_CODE = /\b(?:pin|otp|code|cvv|cvc)\b\s*(?:is|was|=|:|-)?\s*\S*\d\S*/;
const SAID_AR = /(?:كلمه السر|كلمه المرور|الباسورد|باسورد|الرقم السري|رقم سري|الرمز|الكود|رمز|كود|التوكن)\s*(?:هي|هو|:|=|-)?\s*\S*\d\S*/u;
/** a short code of digits next to the word for one */
const CODE_NEAR = /\b\d{4,8}\b/;

/** Why `text` holds a secret (the first reason found), or undefined. `known`: the Vault's values (and any other). */
export function secretIn(text: string, known: readonly string[] = []): string | undefined {
  const raw = asciiDigits(text);
  for (const k of known) {
    const v = k.trim();
    if ([...v].length >= 4 && raw.includes(v)) return 'a value saved in the Vault';
  }
  if (looksSecret(raw)) return 'a key or token';
  if (raw.includes('PRIVATE KEY')) return 'a private key';
  if (hasCardNumber(raw)) return 'a card number';
  if (IBAN.test(raw.toUpperCase())) return 'a bank account number';
  if (LONG_NUMBER.test(raw.replace(/[ -](?=\d)/g, ''))) return 'a long number';
  const t = fold(raw);
  if (SAID_EN.test(t) || SAID_EN_CODE.test(t) || SAID_AR.test(t)) return 'a password or code';
  if ((SECRET_WORD_EN.test(t) || SECRET_WORD_AR.test(t)) && CODE_NEAR.test(t)) return 'a code';
  return undefined;
}

export const hasSecret = (text: string, known: readonly string[] = []): boolean => secretIn(text, known) !== undefined;

/**
 * Why a skill's text holds a secret, or undefined. Narrower than `secretIn`: steps are full of long numbers and dates
 * and speak of passwords and codes ("type the code from the SMS"), so only what is surely a secret counts: a value
 * from the Vault, a key or token, a private key, a card number.
 */
export function secretInSteps(text: string, known: readonly string[] = []): string | undefined {
  const raw = asciiDigits(text);
  if (known.some((k) => [...k.trim()].length >= 4 && raw.includes(k.trim()))) return 'a value saved in the Vault';
  if (looksSecret(raw)) return 'a key or token';
  if (raw.includes('PRIVATE KEY')) return 'a private key';
  if (hasCardNumber(raw)) return 'a card number';
  return undefined;
}

/**
 * `text` with what looks secret hidden, line by line (for the transcript the reflection reads): the Vault's values
 * and keys replaced where they are, and a line still holding a secret after that replaced whole.
 */
export function hideSecrets(text: string, known: readonly string[] = []): string {
  return hideKnownSecrets(text, known, SECRET_MARK)
    .split('\n')
    .map((line) => {
      if (!hasSecret(line)) return line;
      // the words that are secrets alone, else the line
      const parts = line.split(/(\s+)/).map((w) => (w.trim() && hasSecret(w) ? SECRET_MARK : w));
      const joined = parts.join('');
      return hasSecret(joined) ? SECRET_MARK : joined;
    })
    .join('\n');
}
