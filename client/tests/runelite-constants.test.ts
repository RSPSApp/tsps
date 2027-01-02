import assert from "node:assert/strict";

import { Constants } from "@runelite/api/Constants";
import { Color } from "@runelite/awt/Color";
import { releaseApi } from "@runelite/client/plugins/releaseApi";
import { ColorScheme } from "@runelite/client/ui/ColorScheme";
import { JagexColors } from "@runelite/client/ui/JagexColors";

const hex = (color: Color) => (color.getRGB() >>> 0).toString(16).padStart(8, "0");
const colours = (source: object) => Object.fromEntries(Object.entries(source).filter(([, v]) => v instanceof Color).map(([k, v]) => [k, hex(v)]));

// RuneLite's numbers, at the pinned release.
assert.deepEqual(Constants, {
    GAME_FIXED_WIDTH: 765,
    GAME_FIXED_HEIGHT: 503,
    GAME_FIXED_SIZE: { width: 765, height: 503 },
    GAME_FIXED_ASPECT_RATIO: 765 / 503,
    CLIENT_DEFAULT_ZOOM: 512,
    CHUNK_SIZE: 8,
    REGION_SIZE: 64,
    SCENE_SIZE: 104,
    EXTENDED_SCENE_SIZE: 184,
    MAX_Z: 4,
    TILE_FLAG_BRIDGE: 2,
    TILE_FLAG_UNDER_ROOF: 4,
    TILE_FLAG_VIS_BELOW: 8,
    ROOF_FLAG_POSITION: 1,
    ROOF_FLAG_HOVERED: 2,
    ROOF_FLAG_DESTINATION: 4,
    ROOF_FLAG_BETWEEN: 8,
    OVERWORLD_MAX_Y: 4160,
    CLIENT_TICK_LENGTH: 20,
    GAME_TICK_LENGTH: 600,
    ITEM_SPRITE_WIDTH: 36,
    ITEM_SPRITE_HEIGHT: 32,
    HIGH_ALCHEMY_MULTIPLIER: 0.6,
    CLICK_ACTION_NONE: 0,
    CLICK_ACTION_WALK: 1,
    CLICK_ACTION_SET_HEADING: 2,
});

assert.deepEqual(colours(ColorScheme), {
    BRAND_ORANGE: "ffdc8a00",
    BRAND_ORANGE_TRANSPARENT: "78dc8a00",
    DARKER_GRAY_COLOR: "ff1e1e1e",
    DARK_GRAY_COLOR: "ff282828",
    MEDIUM_GRAY_COLOR: "ff4d4d4d",
    LIGHT_GRAY_COLOR: "ffa5a5a5",
    TEXT_COLOR: "ffc6c6c6",
    CONTROL_COLOR: "ff1e1e1e",
    BORDER_COLOR: "ff171717",
    DARKER_GRAY_HOVER_COLOR: "ff3c3c3c",
    DARK_GRAY_HOVER_COLOR: "ff232323",
    PROGRESS_COMPLETE_COLOR: "ff37f046",
    PROGRESS_ERROR_COLOR: "ffe61e1e",
    PROGRESS_INPROGRESS_COLOR: "ffe6961e",
    GRAND_EXCHANGE_PRICE: "ff6ee16e",
    GRAND_EXCHANGE_ALCH: "fff0cf7b",
    GRAND_EXCHANGE_LIMIT: "ff32a0fa",
    SCROLL_TRACK_COLOR: "ff191919",
});

assert.deepEqual(colours(JagexColors), {
    CHAT_PUBLIC_TEXT_OPAQUE_BACKGROUND: "ff0000ff",
    CHAT_PRIVATE_MESSAGE_TEXT_OPAQUE_BACKGROUND: "ff7f0000",
    CHAT_FC_TEXT_OPAQUE_BACKGROUND: "ff7f0000",
    CHAT_FC_NAME_OPAQUE_BACKGROUND: "ff0000ff",
    CHAT_GAME_EXAMINE_TEXT_OPAQUE_BACKGROUND: "ff000000",
    CHAT_TYPED_TEXT_OPAQUE_BACKGROUND: "ff0000ff",
    CHAT_PUBLIC_TEXT_TRANSPARENT_BACKGROUND: "ff9090ff",
    CHAT_PRIVATE_MESSAGE_TEXT_TRANSPARENT_BACKGROUND: "ffbf2020",
    CHAT_FC_TEXT_TRANSPARENT_BACKGROUND: "ffef5050",
    CHAT_FC_NAME_TRANSPARENT_BACKGROUND: "ff9070ff",
    CHAT_GAME_EXAMINE_TEXT_TRANSPARENT_BACKGROUND: "ffffffff",
    CHAT_TYPED_TEXT_TRANSPARENT_BACKGROUND: "ff9090ff",
    MENU_TARGET: "ffff9040",
    TOOLTIP_BACKGROUND: "ffffffa0",
    TOOLTIP_BORDER: "ff000000",
    TOOLTIP_TEXT: "ff000000",
    DARK_ORANGE_INTERFACE_TEXT: "ffff981f",
    YELLOW_INTERFACE_TEXT: "ffffff00",
});
assert.equal(JagexColors.MENU_TARGET_TAG, "<col=ff9040>");

// High alchemy pays exactly three fifths, rounded down.
for (const price of [1, 5, 4_999, 200_000, 2_147_483_647]) {
    assert.equal(Math.floor(price * Constants.HIGH_ALCHEMY_MULTIPLIER), Number((BigInt(price) * 3n) / 5n));
}

// Published plugins can load all three.
void (async () => {
    const api = releaseApi as Record<string, () => Promise<Record<string, unknown>>>;
    assert.equal((await api["runelite/api/Constants"]()).Constants, Constants);
    assert.equal((await api["runelite/client/ui/ColorScheme"]()).ColorScheme, ColorScheme);
    assert.equal((await api["runelite/client/ui/JagexColors"]()).JagexColors, JagexColors);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
