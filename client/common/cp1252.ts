// The cache, the client and the server hold text in CP1252, one byte a character, and the fonts have one glyph per CP1252 byte.

/** Every byte's character. The five bytes CP1252 leaves empty stay as their control characters. */
const CHARS = Array.from({ length: 256 }, (_, byte) => String.fromCharCode(byte));
Array.from("€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ").forEach((char, i) => (CHARS[0x80 + i] = char));

/** The bytes of the characters CP1252 has above U+00FF. */
const HIGH_BYTES = new Map(CHARS.map((char, byte): [number, number] => [char.charCodeAt(0), byte]).filter(([code]) => code > 0xff));

/** The byte a character is sent as, and the glyph it is drawn with; "?" for one CP1252 lacks. */
export function cp1252Byte(code: number): number {
    return code > 0xff ? HIGH_BYTES.get(code) ?? 0x3f : code;
}

/** The character a byte stands for. */
export function cp1252Char(byte: number): string {
    return CHARS[byte & 0xff];
}

export function decodeCp1252(bytes: Uint8Array): string {
    let text = "";
    for (const byte of bytes) text += CHARS[byte];
    return text;
}

/** Whether CP1252 has this character above U+00FF ("€", "œ", "™"). */
export function isHighCp1252(code: number): boolean {
    return HIGH_BYTES.has(code);
}
