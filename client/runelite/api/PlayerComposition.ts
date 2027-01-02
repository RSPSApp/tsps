import type { KitType } from "./kit/KitType";

/** A player's look (RuneLite's `PlayerComposition`). */
export interface PlayerComposition {
    /** 0 for body type A, 1 for body type B. */
    getGender(): number;
    /** Hair, torso, legs, feet and skin. */
    getColors(): number[];
    /** By `KitType`: 0 for nothing, 256 and up for a body part, 2048 and up for an item. */
    getEquipmentIds(): number[];
    /** The item worn there, or -1. */
    getEquipmentId(type: KitType): number;
    /** The body part shown there, or -1. */
    getKitId(type: KitType): number;
    /** The NPC the player looks like, or -1. */
    getTransformedNpcId(): number;
}
