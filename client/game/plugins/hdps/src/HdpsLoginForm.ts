import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import { LoginActions } from "../../../login/LoginAction";
import type { LoginFormPresentation } from "../../../login/LoginScreenPresentation";
import { drawCenteredText } from "../../../login/renderer/render/drawUtils";
import type { BitmapFont } from "../../../../rs/font/BitmapFont";
import {
    drawHdpsLoginInput, hdpsLoginScrollTop, readNativeUiFont, HDPS_LOGIN_INPUT_HEIGHT, HDPS_LOGIN_INPUT_WIDTH, type HdpsLoginSprite,
} from "./HdpsLoginAssets";

// Interface 744's credential panel (241) starts 42 pixels below the top of scroll 131.
const FORM_OFFSET = 42;
const USERNAME_Y = 87;
const PASSWORD_Y = 149;
const INPUT_TEXT_WIDTH = 142;
const TITLE_COLOR = 0x461e00;
const OPTION_COLOR = 0x663300;
const STATUS_COLOR = 0xffe1be;

function statusLines(font: BitmapFont, text: string): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && font.measure(candidate) > HDPS_LOGIN_INPUT_WIDTH) {
            lines.push(line);
            line = word;
        } else line = candidate;
    }
    if (line) lines.push(line);
    return lines;
}

export function loadHdpsLoginForm(read: VisualFileReader, sprites: ReadonlyMap<number, HdpsLoginSprite>): LoginFormPresentation {
    const heading = readNativeUiFont(read, 591);
    const plain11 = readNativeUiFont(read, 494);
    const plain12 = readNativeUiFont(read, 495);
    return {
        draw(host, ctx, state, connecting, caretVisible) {
            const center = host.loginBoxCenter;
            const top = hdpsLoginScrollTop(host) + FORM_OFFSET;
            const label = (text: string, y: number, height: number, color = TITLE_COLOR) =>
                drawCenteredText(host, ctx, heading, text, center,
                    top + y + Math.floor((height + heading.maxAscent - heading.maxDescent) / 2), color);

            label("Please Log In", 0, 20);
            const status = connecting ? ["Performing login..."] : [
                state.response0, state.response1 || "Enter your username and password.", state.response2, state.response3,
            ].flatMap(text => statusLines(plain11, text === "Enter your username & password." ? "Enter your username and password." : text));
            const lineHeight = plain11.lineHeight;
            const statusBaseline = top + 32 + Math.floor((42 + plain11.maxAscent - plain11.maxDescent -
                (status.length - 1) * lineHeight) / 2);
            status.forEach((line, index) => drawCenteredText(host, ctx, plain11, line, center, statusBaseline + index * lineHeight, STATUS_COLOR, true));

            const field = (value: string, index: number, y: number, font: BitmapFont, labelText: string, labelY: number, labelHeight: number) => {
                label(labelText, labelY, labelHeight);
                const password = index === 1;
                drawHdpsLoginInput(ctx, sprites, center, top + y, password);
                const cursor = !connecting && caretVisible && state.currentLoginField === index ? "|" : "";
                let text = value + cursor;
                while (text.length > 0 && font.measure(text) > INPUT_TEXT_WIDTH) text = text.slice(1);
                const fieldTop = top + y + 9;
                const baseline = fieldTop + Math.floor((16 + font.maxAscent - font.maxDescent) / 2);
                font.draw(ctx, text, center - INPUT_TEXT_WIDTH / 2, baseline, "#461e00");
            };
            field(state.isUsernameHidden ? "*".repeat(state.username.length) : state.username, 0, USERNAME_Y, plain12, "Username:", 70, 13);
            field(state.getMaskedPassword(), 1, PASSWORD_Y, plain11, "Password:", 130, 12);
            label("Log In", 194, 20, OPTION_COLOR);
            label("Main Menu", 233, 18, OPTION_COLOR);
        },
        click(host, x, y) {
            if (Math.abs(x - host.loginBoxCenter) >= HDPS_LOGIN_INPUT_WIDTH / 2) return undefined;
            const localY = y - hdpsLoginScrollTop(host) - FORM_OFFSET;
            if (localY >= 70 && localY < USERNAME_Y + HDPS_LOGIN_INPUT_HEIGHT) return LoginActions.FIELD_USERNAME;
            if (localY >= 130 && localY < PASSWORD_Y + HDPS_LOGIN_INPUT_HEIGHT) return LoginActions.FIELD_PASSWORD;
            if (localY >= 187 && localY < 224) return LoginActions.LOGIN;
            if (localY >= 225 && localY < 256) return LoginActions.CANCEL;
            return undefined;
        },
    };
}
