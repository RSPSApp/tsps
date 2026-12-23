import "./browser-self";

import assert from "node:assert/strict";

import { escapeBracketsOsrs, splitEscapedBracketsOsrs } from "../rs/chat/ChatText";
import { resolveTextTemplates } from "../rs/font/textTemplates";
import { OverheadTextLayer } from "../render/webgpu/overlays/OverheadTextLayer";
import { OverheadTextOverlay } from "../ui/devoverlay/OverheadTextOverlay";

// Public chat reaches the client escaped, as OSRS sends it: a typed < is <lt> and a typed > is <gt>.
// The chatbox drew them as < and >, but overhead text drew "I <lt>3 you". Both overhead
// renderers now read the tags first and then draw each escaped bracket as its own piece.
const typed = "I <3 you <img=1> -> ok";
const escaped = escapeBracketsOsrs(typed);
assert.equal(escaped, "I <lt>3 you <lt>img=1<gt> -<gt> ok");
assert.deepEqual(splitEscapedBracketsOsrs(escaped), ["I ", "<", "3 you ", "<", "img=1", ">", " -", ">", " ok"]);
assert.equal(splitEscapedBracketsOsrs(escaped).join(""), typed, "the pieces are the text as typed");
assert.deepEqual(splitEscapedBracketsOsrs("<lt><lt>"), ["<", "<"]);
assert.deepEqual(splitEscapedBracketsOsrs(""), []);

type Segment = { type: "icon"; iconIndex: number } | { type: "text"; text: string };
const renderers: Array<[string, (text: string) => Segment[]]> = [
    ["WebGL", (text) => (new OverheadTextOverlay({} as any, {} as any) as any).parseSegments(text)],
    ["WebGPU", (text) => (new OverheadTextLayer({} as any, {} as any) as any).parseSegments(text)],
];
const texts = (segments: Segment[]) => segments.map((s) => (s.type === "text" ? s.text : `icon ${s.iconIndex}`));

for (const [name, parse] of renderers) {
    // A typed <img=1> is text, not a crown.
    assert.deepEqual(texts(parse(escaped)), ["I ", "<", "3 you ", "<", "img=1", ">", " -", ">", " ok"], name);

    // A typed @ is a piece of its own too, so a typed @name@ is never a macro.
    assert.deepEqual(texts(parse(escapeBracketsOsrs("@red@ hi"))), ["@", "red", "@", " hi"], name);

    // Real tags still do what they did: colours are dropped and an image tag is an icon.
    assert.deepEqual(texts(parse("<col=ff0000>a<lt>b</col><img=2>c<gt>")), ["a", "<", "b", "icon 2", "c", ">"], name);

    // The font resolves text templates in what it draws, and a template draws nothing. Drawn whole,
    // a typed "<str_x=y>hi" would show as "hi"; drawn as pieces it shows as typed.
    assert.equal(resolveTextTemplates("<str_x=y>hi"), "hi");
    const pieces = texts(parse(escapeBracketsOsrs("<str_x=y>hi")));
    assert.deepEqual(pieces, ["<", "str_x=y", ">", "hi"], name);
    for (const piece of pieces) assert.equal(resolveTextTemplates(piece), piece, `${name}: ${piece}`);
}

console.log("overhead-text-escapes: ok");
