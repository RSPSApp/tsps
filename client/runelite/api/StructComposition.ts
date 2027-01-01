import type { ParamHolder } from "./ParamHolder";

/** A struct: a bundle of params the game's scripts read (RuneLite's StructComposition). */
export interface StructComposition extends ParamHolder {
    getId(): number;
}
