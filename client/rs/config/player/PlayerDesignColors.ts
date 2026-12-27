// OSRS PlayerDesign / PlayerComposition body color palettes + recolor sources.
// Used by:
// - PlayerComposition.getModel recolors (hair/torso/legs/feet/skin)
// Cycling bounds (palette lengths)

export const PLAYER_BODY_RECOLOR_FROM_1: readonly number[] = [6798, 8741, 25238, 4626, 4550];

export const PLAYER_BODY_RECOLOR_TO_1: readonly (readonly number[])[] = [
    [
        6798, 107, 10283, 16, 4797, 7744, 5799, 4634, -31839, 22433, 2983, -11343, 8, 5281, 10438,
        3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701, -14010, -22122, 937, 8130,
        -13422, 30385,
    ],
    [
        8741, 12, -1506, -22374, 7735, 8404, 1701, -27106, 24094, 10153, -8915, 4783, 1341, 16578,
        -30533, 25239, 8, 5281, 10438, 3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701,
        -14010,
    ],
    [
        25238, 8742, 12, -1506, -22374, 7735, 8404, 1701, -27106, 24094, 10153, -8915, 4783, 1341,
        16578, -30533, 8, 5281, 10438, 3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701,
        -14010,
    ],
    [4626, 11146, 6439, 12, 4758, 10270],
    [4550, 4537, 5681, 5673, 5790, 6806, 8076, 4574, 17050, 0, 127, -31821, -17991, 918],
] as const;

export const PLAYER_BODY_RECOLOR_FROM_2: readonly number[] = [-10304, 9104, -1, -1, -1];

export const PLAYER_BODY_RECOLOR_TO_2: readonly (readonly number[])[] = [
    [
        6554, 115, 10304, 28, 5702, 7756, 5681, 4510, -31835, 22437, 2859, -11339, 16, 5157, 10446,
        3658, -27314, -21965, 472, 580, 784, 21966, 28950, -15697, -14002, -22116, 945, 8144,
        -13414, 30389,
    ],
    [
        9104, 10275, 7595, 3610, 7975, 8526, 918, -26734, 24466, 10145, -6882, 5027, 1457, 16565,
        -30545, 25486, 24, 5392, 10429, 3673, -27335, -21957, 192, 687, 412, 21821, 28835, -15460,
        -14019,
    ],
    [],
    [],
    [],
] as const;

/** Skin colour index -> the varbit that unlocks it (cache [proc,makeover_unlockedcolour]). */
const VARBIT_HW07_SKINCOLS = 4803; // green (8)
const VARBIT_HW15_SKINCOLS = 4804; // black (9), white (10)
const VARBIT_HW17_SKINCOLS = 6007; // blue (11)
const VARBIT_LEAGUE_6_RED_SKIN = 13334; // red (13), league_6_red_skin_unlocked
const SKIN_COLOUR_UNLOCK_VARBITS: ReadonlyMap<number, number> = new Map([
    [8, VARBIT_HW07_SKINCOLS],
    [9, VARBIT_HW15_SKINCOLS],
    [10, VARBIT_HW15_SKINCOLS],
    [11, VARBIT_HW17_SKINCOLS],
    [13, VARBIT_LEAGUE_6_RED_SKIN],
]);

/** Whether the designer offers a skin colour: 0-7 and 12 always, the gated ones once unlocked. */
function isSkinColourUnlocked(colour: number, getVarbit: (id: number) => number): boolean {
    const count = PLAYER_BODY_RECOLOR_TO_1[4].length;
    if (!Number.isInteger(colour) || colour < 0 || colour >= count) return false;
    const varbit = SKIN_COLOUR_UNLOCK_VARBITS.get(colour);
    return varbit === undefined || (getVarbit(varbit) | 0) === 1;
}

/** The next unlocked skin colour from `current` in `dir`, wrapping; a locked current one steps off too. */
export function stepSkinColour(current: number, dir: -1 | 1, getVarbit: (id: number) => number): number {
    const count = PLAYER_BODY_RECOLOR_TO_1[4].length;
    let colour = Number.isInteger(current) && current >= 0 && current < count ? current : dir === 1 ? -1 : count;
    for (let i = 0; i < count; i++) {
        colour = (colour + dir + count) % count;
        if (isSkinColourUnlocked(colour, getVarbit)) return colour;
    }
    return 0;
}
