import "./browser-self";

import assert from "node:assert/strict";

import { isValidChatChar, parseOutgoingPublicChat, sanitizeChatText } from "../common/chat/chatFormatting";
import { ClientBinaryEncoder } from "../network/packet/ClientBinaryEncoder";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { handleInboundUi } from "../network/serverConnection/handlers/inboundUi";
import { subscribeChatMessages } from "../network/serverConnection/subscriptions/ui";
import type { ChatMessageEvent } from "../network/serverConnection/types/messages";
import { decodeClientPacket, encodeChatMessage } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

/** Public chat's colour and effect ("red:wave:") reach the server with the text. */
const encoder = new ClientBinaryEncoder();
const send = (typed: string) => {
    const formatting = parseOutgoingPublicChat(typed);
    return decodeClientPacket(Buffer.from(encoder.encodeChat(formatting.text, "public", false, formatting)));
};

const plain = send("hello") as any;
assert.equal(plain.text, "hello");
assert.equal(plain.style, undefined, "no style without a prefix");

const styled = send("red:wave:hello") as any;
assert.equal(styled.text, "hello");
assert.deepEqual(styled.style, { colour: 1, effect: 1, pattern: undefined });

// Chat accepts CP-1252's printable upper half (160-255), and it reaches the server unchanged.
const latin1 = Array.from({ length: 96 }, (_, i) => String.fromCharCode(160 + i)).join("");
for (const char of latin1) assert.equal(isValidChatChar(char), true, `U+${char.charCodeAt(0).toString(16)}`);
const accented = "¿Qué tal, señor Müller? ¡Ça coûte £5 à Århus!";
assert.equal(sanitizeChatText(accented), accented);
const typed = "a" + latin1 + "z";
assert.equal(sanitizeChatText(typed), typed);
const received = send("red:wave:" + sanitizeChatText(typed)) as any;
assert.equal(received.text, typed);
assert.deepEqual(received.style, { colour: 1, effect: 1, pattern: undefined });
assert.equal(send(accented).text, accented);
// Control characters (C0, DEL, C1) and characters outside one byte stay out.
assert.equal(sanitizeChatText("A\u0000\n\u007f\u0080\u009fB"), "AB");
for (const char of ["\u20ac", "\u0152", "\u0100", "\u4e2d", "\ud83d\ude00", ""])
    assert.equal(isValidChatChar(char), false, JSON.stringify(char));

// The way back: the server's message to each client in view reaches the chat listener (OsrsClient,
// which styles the speaker's overhead text) with the style still on it. The handler used to drop it.
const heard: ChatMessageEvent[] = [];
const unsubscribe = subscribeChatMessages((event) => heard.push(event));
const hear = (typed: string): ChatMessageEvent => {
    const sent = send(typed) as any;
    const packet = decodeServerPacket(encodeChatMessage("public", sent.text, "Speaker", "", 7, undefined, sent.style));
    assert.ok(packet && handleInboundUi(packet), typed);
    return heard.pop()!;
};
const colours = ["yellow", "red", "green", "cyan", "purple", "white", "flash1", "flash2", "flash3", "glow1", "glow2", "glow3", "rainbow"];
const effects = ["", "wave", "wave2", "shake", "scroll", "slide"];
for (const [color, colourName] of colours.entries()) {
    for (const [effect, effectName] of effects.entries()) {
        const event = hear(`${colourName}:${effectName && `${effectName}:`}hello`);
        assert.equal(event.text, "hello");
        assert.equal(event.playerId, 7);
        const expected = color === 0 && effect === 0 ? undefined : { color, effect, pattern: undefined };
        assert.deepEqual(event.style, expected, `${colourName}:${effectName}`);
    }
}
assert.deepEqual(hear("wave:hello").style, { color: 0, effect: 1, pattern: undefined }, "an effect alone stays yellow");
// The Wiki's example: q is black and 3 is yellow.
const bee = hear("patternq3q3q3q3:wave:I am a bumblebee!!!").style!;
assert.deepEqual([bee.color, bee.effect, Array.from(bee.pattern!)], [20, 1, [26, 3, 26, 3, 26, 3, 26, 3]]);
unsubscribe();
console.log("Chat style tests passed");
