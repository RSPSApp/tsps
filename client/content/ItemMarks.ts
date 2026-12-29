import { attempt } from "./Hooks";
import { fromRows, rowsOf } from "./PluginContent";

// A small number over the bottom right of what is in an item's picture, wherever the game shows it: the inventory, the bank, a shop, a window.

/** The digits, seven high. */
const DIGITS: Record<string, string[]> = {
    0: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    1: [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
    2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    3: [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
    4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    6: [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
    7: ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
    8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    9: [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
};
const HIGH = 7, OUT = 3, WHITE = 0xffffff, BLACK = 0x000001;
/** What the number is, for an item with this name: the first group of a row's pattern. */
const patterns = fromRows(() => rowsOf("itemMark").flatMap(({ pattern }) => attempt(() => new RegExp(pattern)) ?? []));
/** The pictures that have theirs: the client keeps a picture and gives it again. */
const done = new WeakSet<object>();

export function mark(item: any, picture: { pixels: Int32Array } | undefined, width: number, height: number): void {
    if (!item || !picture || !patterns().length || done.has(picture)) return;
    done.add(picture);
    const text = patterns().map((pattern) => pattern.exec(item.name ?? "")?.[1]).find(Boolean);
    const digits = [...text ?? ""].flatMap((digit) => (DIGITS[digit] ? [DIGITS[digit]] : []));
    if (!digits.length) return;
    // A picture that is drawn larger has larger digits.
    const size = Math.max(1, Math.floor(Math.min(width / 36, height / 32))), wide = digits.reduce((sum, digit) => sum + digit[0].length + 1, -1);
    const dots: [number, number][] = [];
    let left = 0;
    for (const digit of digits) {
        digit.forEach((row, y) => [...row].forEach((dot, x) => { if (dot === "#") dots.push([left + x, y]); }));
        left += digit[0].length + 1;
    }
    // They stick out a bit at the right and the bottom of the item itself.
    let edge = 0, floor = 0;
    picture.pixels.forEach((colour, i) => { if (colour) { edge = Math.max(edge, i % width); floor = Math.max(floor, Math.floor(i / width)); } });
    const right = Math.max(size, Math.min(width - 2 * size, edge + OUT * size) - wide * size + 1), top = Math.min(height - 2 * size, floor + size) - HIGH * size + 1;
    const paint = (x: number, y: number, colour: number) => {
        for (let down = 0; down < size; down++) for (let along = 0; along < size; along++) {
            const px = right + x * size + along, py = top + y * size + down;
            if (px >= 0 && py >= 0 && px < width && py < height) picture.pixels[py * width + px] = colour;
        }
    };
    for (const [x, y] of dots) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) paint(x + i, y + j, BLACK);
    for (const [x, y] of dots) paint(x, y, WHITE);
}
