/** RuneLite's InputType: what the chatbox asks for, in `VarClientID.MESLAYERMODE`. Java's `getType()` is the value itself here. */
export const InputType = {
    RUNELITE_CHATBOX_PANEL: -3,
    RUNELITE: -2,
    NONE: 0,
    PRIVATE_MESSAGE: 6,
    SEARCH: 11,
} as const;

export type InputType = (typeof InputType)[keyof typeof InputType];
