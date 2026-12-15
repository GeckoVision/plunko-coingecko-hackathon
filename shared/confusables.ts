/**
 * Ticker skeletons: a ticker spelled with letters from another script that
 * look like Latin ones ("ՍЅᎠТ") reads as "USDT" to a person. The skeleton is
 * what a reader sees: NFKC, uppercase, then common Cyrillic, Greek, Armenian
 * and Cherokee look-alikes folded to Latin.
 *
 * The table is deliberately the common subset, not the full Unicode
 * confusables list; anything outside it still trips `hasUnusualLetters`.
 */

// Keys are the UPPERCASE form, because the input is uppercased before folding.
const FOLD: Record<string, string> = {
  // Cyrillic
  "\u0410": "A", // А
  "\u0412": "B", // В
  "\u0421": "C", // С
  "\u0415": "E", // Е
  "\u041D": "H", // Н
  "\u0406": "I", // І
  "\u0408": "J", // Ј
  "\u041A": "K", // К
  "\u041C": "M", // М
  "\u041E": "O", // О
  "\u0420": "P", // Р
  "\u0405": "S", // Ѕ
  "\u0422": "T", // Т
  "\u0425": "X", // Х
  "\u0423": "Y", // У
  "\u04AE": "Y", // Ү
  "\u0500": "D", // Ԁ
  "\u051A": "Q", // Ԛ
  "\u051C": "W", // Ԝ
  "\u04C0": "I", // Ӏ
  // Greek
  "\u0391": "A", // Α
  "\u0392": "B", // Β
  "\u0395": "E", // Ε
  "\u0396": "Z", // Ζ
  "\u0397": "H", // Η
  "\u0399": "I", // Ι
  "\u039A": "K", // Κ
  "\u039C": "M", // Μ
  "\u039D": "N", // Ν
  "\u039F": "O", // Ο
  "\u03A1": "P", // Ρ
  "\u03A4": "T", // Τ
  "\u03A5": "Y", // Υ
  "\u03A7": "X", // Χ
  // Armenian
  "\u054D": "U", // Ս
  "\u0555": "O", // Օ
  "\u054F": "S", // Տ
  // Cherokee
  "\u13A0": "D", // Ꭰ
  "\u13A1": "R", // Ꭱ
  "\u13A2": "T", // Ꭲ
  "\u13AA": "A", // Ꭺ
  "\u13AB": "J", // Ꭻ
  "\u13AC": "E", // Ꭼ
  "\u13B3": "W", // Ꮃ
  "\u13B7": "M", // Ꮇ
  "\u13BB": "H", // Ꮋ
  "\u13C0": "G", // Ꮐ
  "\u13C3": "Z", // Ꮓ
  "\u13CF": "B", // Ꮟ
  "\u13D2": "R", // Ꮢ
  "\u13DA": "S", // Ꮪ
  "\u13DF": "C", // Ꮯ
  "\u13DE": "L", // Ꮮ
  "\u13E2": "P", // Ꮲ
  "\u13E6": "K", // Ꮶ
  "\u13D9": "V", // Ꮩ
  "\u13F4": "B", // Ᏼ
};

export function symbolSkeleton(symbol: string): string {
  const upper = symbol.normalize("NFKC").toUpperCase();
  let out = "";
  for (const char of upper) out += FOLD[char] ?? char;
  return out;
}

/** True when the symbol holds a letter outside plain ASCII (emoji and digits do not count). */
export function hasUnusualLetters(symbol: string): boolean {
  for (const char of symbol.normalize("NFKC")) {
    if (char.charCodeAt(0) > 0x7f && /\p{L}/u.test(char)) return true;
  }
  return false;
}
