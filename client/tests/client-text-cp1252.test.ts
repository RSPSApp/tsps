import "./browser-self";

import assert from "node:assert/strict";

import { cp1252Byte, cp1252Char } from "../common/cp1252";
import { LoginState } from "../game/login/LoginState";
import { BitStream } from "../game/sync/BitStream";
import { ClientBinaryEncoder, encodeClientMessage } from "../network/packet/ClientBinaryEncoder";
import { PacketBuffer } from "../network/packet/PacketBuffer";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { sendChat, sendClanChat, sendPrivateMessage } from "../network/serverConnection/outgoing/inventoryChat";
import { state } from "../network/serverConnection/state";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { decodeClientPacket, encodeWidgetSetText } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

const TYPED = "\u20ac \u2022 \u2122 \u0153 \u00e9"; // "€ • ™ œ é"
const decode = (frame: Uint8Array) => decodeClientPacket(Buffer.from(frame)) as any;

// What the chatbox calls, through to what the server reads off the socket.
const sent: any[] = [];
(globalThis as any).WebSocket ??= { OPEN: 1 };
state.socket = { readyState: WebSocket.OPEN, send: (frame: Uint8Array) => sent.push(decode(frame)) } as any;
sendChat(TYPED);
sendChat(TYPED, "friends_chat");
sendClanChat(TYPED, 0);
sendPrivateMessage("Friend", TYPED);
assert.deepEqual(sent.map((message) => message.text), [TYPED, TYPED, TYPED, TYPED]);

// A typed input box (chatbox prompts).
for (const type of ["resume_namedialog", "resume_stringdialog"]) {
    assert.equal(decode(encodeClientMessage({ type, payload: { value: TYPED } } as any)).value, TYPED, type);
}

// A login's strings are CP1252 too.
const login = decode(new ClientBinaryEncoder().encodeLogin("someone", TYPED, 1));
assert.equal(login.password, TYPED);

// The server's strings read back as typed, in packets, the scene sync and the cache.
const bytes = Uint8Array.from([0x80, 0x20, 0x95, 0x20, 0x99, 0x20, 0x9c, 0x20, 0xe9, 0]);
assert.equal(new ByteBuffer(bytes).readString(), TYPED);
assert.equal(new BitStream(bytes).readStringCp1252NullTerminated(), TYPED);
assert.equal(new PacketBuffer(bytes).readStringCp1252NullTerminated(), TYPED);
const widgetText = decodeServerPacket(new Uint8Array(encodeWidgetSetText(1, TYPED))) as any;
assert.equal(JSON.stringify(widgetText).includes(TYPED), true);

// Every byte makes the round trip, and a character CP1252 lacks is "?".
for (let byte = 0; byte < 256; byte++) assert.equal(cp1252Byte(cp1252Char(byte).charCodeAt(0)), byte);
assert.deepEqual([0x20ac, 0x153, 0xe9, 0x41, 0x100].map(cp1252Byte), [0x80, 0x9c, 0xe9, 0x41, 0x3f]);

// The login screen refuses a password with a character the official client does not take, and says which it takes.
const loginState = new LoginState();
loginState.username = "someone";
for (const char of ["\u20ac", "\u00a3", "`", "\u00e9"]) {
    loginState.password = `pass${char}word`;
    assert.equal(loginState.getCredentialValidationMessage() === undefined, false, char);
}
loginState.showCredentialValidationError();
assert.deepEqual([loginState.response0, loginState.response1],
    ["Password can only have A-Z, a-z, 0-9, space and", "!\"$%^&*()-_=+[{]};:'@#~,<.>/?\\|"]);
loginState.password = "pass word~\\<|";
assert.equal(loginState.getCredentialValidationMessage(), undefined);
console.log("Client CP1252 text tests passed");
