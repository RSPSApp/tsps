// The cache, the server and its clients hold text in CP1252, one byte a character. A table and not TextDecoder("windows-1252"),
// which some Node releases the repo allows (22.16.0, 24.13.0) decode as Latin-1.

/** Every byte's character. The five bytes CP1252 leaves empty stay as their control characters. */
const CHARS = Array.from({ length: 256 }, (_, byte) => String.fromCharCode(byte));
Array.from("€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ").forEach((char, i) => (CHARS[0x80 + i] = char));

/** The bytes of the characters CP1252 has above U+00FF. */
const HIGH_BYTES = new Map(CHARS.map((char, byte): [number, number] => [char.charCodeAt(0), byte]).filter(([code]) => code > 0xff));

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

/** The byte a character is sent as, and the glyph the client draws it with; "?" for one CP1252 lacks. */
export function cp1252Byte(code: number): number {
  return code > 0xff ? HIGH_BYTES.get(code) ?? 0x3f : code;
}

/** The character a byte stands for. */
export function cp1252Char(byte: number): string {
  return CHARS[byte & 0xff];
}

/** A string as the client reads it, in CP1252, with dashes, curly quotes and the ellipsis written plainly. */
export function cp1252(text: string): Buffer {
  const plain = plainPunctuation(text);
  const bytes = Buffer.alloc(plain.length);
  for (let i = 0; i < plain.length; i++) bytes[i] = cp1252Byte(plain.charCodeAt(i));
  return bytes;
}

/** The string a client sent, or the cache holds, in CP1252. */
export function fromCp1252(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += CHARS[byte];
  return text;
}
