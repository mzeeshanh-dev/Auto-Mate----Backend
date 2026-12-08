import type { Language } from '@/contracts/enums';

const URDU_SCRIPT = /[؀-ۿ]/g;
const LATIN = /[A-Za-z]/g;
const ROMAN_URDU = new Set(
  ('hai hain ho hun hoon tha thi ka ki ke ko mein main mera meri mere aap tum kya kab kahan kyun kaise nahi nahin haan ' +
  'karo karna karen kardo kar do dena dikhao batao chahiye wala wali gaari gadi aaj kal parso barish mausam wapas abhi ' +
  'lagao laga yaad dilana kitna kitni kharcha pichla agla se par aur lekin bhi').split(' '),
);
const ENGLISH = new Set('the is are my your what when should can will show open find add create remind weather tomorrow today please how much and for of'.split(' '));

/** Lightweight script and vocabulary heuristic; the transcript itself is never translated. */
export function detectLanguage(text: string): Language {
  const urdu = text.match(URDU_SCRIPT)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  if (urdu && urdu >= latin) return latin > urdu * 0.5 ? 'mixed' : 'urdu';
  if (urdu) return 'mixed';
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const roman = words.filter((w) => ROMAN_URDU.has(w)).length;
  const english = words.filter((w) => ENGLISH.has(w)).length;
  if (roman && english >= 2 && english >= roman * 0.6) return 'mixed';
  return roman >= 2 || (roman === 1 && words.length <= 3) ? 'roman_urdu' : 'english';
}

export const LANGUAGE_INSTRUCTIONS: Record<Language, string> = {
  english: 'Reply in English.',
  urdu: 'Reply in Urdu using Urdu script.',
  roman_urdu: 'Reply in Roman Urdu (Urdu written with Latin letters). Do not use Urdu script.',
  mixed: 'Reply in the same natural mix of Roman Urdu and English the user used.',
};
