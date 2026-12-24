/** The characters CP1252 has at 0x80 to 0x9f and Latin-1 has not, but for those PLAIN_PUNCTUATION writes plainly. */
const CP1252_ONLY = new Map<number, number>([
  [0x20ac, 0x80], [0x0192, 0x83], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a],
  [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2022, 0x95], [0x02dc, 0x98],
  [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

/** Typed punctuation the game's fonts have no picture for (the dialogue font has none of it), as the plain characters they do have. */
const PLAIN_PUNCTUATION: Record<string, string> = {
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
  "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'",
  "\u201c": '"', "\u201d": '"', "\u201e": '"',
  "\u2026": "...",
  "\u200b": "", // a zero-width space, which one Wiki transcript has
};

/** Text with its punctuation as the client draws it: what is sent, and what ChatTextLayout measures and breaks. */
export function plainPunctuation(text: string): string {
  return text.replace(/[\u0100-\uffff]/g, (char) => PLAIN_PUNCTUATION[char] ?? char);
}

/** A string as the client reads it, in CP1252, with dashes, curly quotes and the ellipsis written plainly. */
export function cp1252(text: string): Buffer {
  return Buffer.from(plainPunctuation(text).replace(/[\u0100-\uffff]/g, (char) => {
    const byte = CP1252_ONLY.get(char.charCodeAt(0));
    return byte === undefined ? "?" : String.fromCharCode(byte);
  }), "latin1");
}
