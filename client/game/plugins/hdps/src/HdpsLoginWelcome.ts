import { LoginActions } from "../../../login/LoginAction";
import type { LoginWelcomePresentation } from "../../../login/LoginScreenPresentation";
import type { LoginState } from "../../../login/LoginState";
import { drawCenteredText } from "../../../login/renderer/render/drawUtils";
import { drawHdpsLoginVolume, hdpsLoginScrollTop, HDPS_VOLUME_STEP_WIDTH, HDPS_VOLUME_TRACK_HEIGHT, type HdpsLoginSprite } from "./HdpsLoginAssets";

const rows = [
    { y: 58, label: "Log In", detail: "(Existing User)", action: LoginActions.EXISTING_USER },
    { y: 90, label: "Create Account", detail: "(New User)", action: LoginActions.NEW_USER },
    { y: 122, label: "", detail: "(Click to switch)", action: LoginActions.OPEN_SERVER_LIST },
] as const;

const rememberedRows = [
    { ...rows[0], action: LoginActions.PLAY },
    { ...rows[1], label: "Sign out", detail: "", action: { ...LoginActions.FORGET_REMEMBERED_LOGIN, openLoginForm: true } },
    rows[2],
] as const;

const GRAPHICS_OPTIONS_Y = 222;
const VOLUME_LABEL_Y = 258;
const VOLUME_TRACK_Y = 258;
const MAX_VOLUME_STEP = 4;
const VOLUME_ACTIONS = Array.from({ length: MAX_VOLUME_STEP + 1 }, (_, step) =>
    ({ type: "set_title_music_volume", volume: step / MAX_VOLUME_STEP }) as const);

function volumeStep(state: Pick<LoginState, "titleMusicDisabled" | "titleMusicVolume">): number {
    return state.titleMusicDisabled ? 0 : Math.max(1, Math.round(state.titleMusicVolume * MAX_VOLUME_STEP));
}

export function hdpsWelcomeMenu(
    remembered: boolean, getSprites: () => ReadonlyMap<number, HdpsLoginSprite>, openGraphics?: () => void,
): LoginWelcomePresentation {
    const entries = remembered ? rememberedRows : rows;
    return {
        draw(host, ctx, state, connecting) {
            const top = hdpsLoginScrollTop(host);
            const title = host.fontBold12, detail = host.fontPlain11;
            const color = 0x633410;
            if (connecting === true) {
                if (title) drawCenteredText(host, ctx, title, state.response1, host.loginBoxCenter, top + rows[0].y, color);
                return;
            }
            for (const row of entries) {
                const y = top + row.y;
                const subtitle = row.action === LoginActions.PLAY && state.displayName ? state.displayName : row.detail;
                if (title) drawCenteredText(host, ctx, title, row.label || state.serverName || "Select server", host.loginBoxCenter, y, color);
                if (detail && subtitle) drawCenteredText(host, ctx, detail, subtitle, host.loginBoxCenter, y + 12, color);
            }
            if (title && openGraphics) drawCenteredText(host, ctx, title, "Graphics Options", host.loginBoxCenter, top + GRAPHICS_OPTIONS_Y, color);
            if (detail) drawCenteredText(host, ctx, detail, "Music Volume", host.loginBoxCenter, top + VOLUME_LABEL_Y, color);
            const level = volumeStep(state);
            if (!drawHdpsLoginVolume(ctx, getSprites(), host.loginBoxCenter, top + VOLUME_TRACK_Y, level) && detail) {
                const labels = ["<", "0", "1", "2", "3", "4", ">"];
                labels.forEach((label, index) => drawCenteredText(host, ctx, detail, label,
                    host.loginBoxCenter + (index - 3) * HDPS_VOLUME_STEP_WIDTH, top + VOLUME_TRACK_Y + 18,
                    index === level + 1 ? 0x962b12 : color));
            }
        },
        click(host, x, y, state) {
            const localX = x - host.loginBoxCenter;
            if (Math.abs(localX) > 90) return undefined;
            const localY = y - hdpsLoginScrollTop(host);
            if (openGraphics && localY >= GRAPHICS_OPTIONS_Y - 13 && localY <= GRAPHICS_OPTIONS_Y + 6) {
                openGraphics();
                return undefined;
            }
            if (localY >= VOLUME_TRACK_Y && localY < VOLUME_TRACK_Y + HDPS_VOLUME_TRACK_HEIGHT) {
                const segment = Math.floor(localX / HDPS_VOLUME_STEP_WIDTH + 3.5);
                if (segment < 0 || segment > MAX_VOLUME_STEP + 2) return undefined;
                if (segment === 0) return VOLUME_ACTIONS[Math.max(0, volumeStep(state) - 1)];
                if (segment === MAX_VOLUME_STEP + 2) return VOLUME_ACTIONS[Math.min(MAX_VOLUME_STEP, volumeStep(state) + 1)];
                return VOLUME_ACTIONS[segment - 1];
            }
            return entries.find(row => localY >= row.y - 12 && localY < row.y + 18)?.action;
        },
    };
}
