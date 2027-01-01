/** RuneLite's SpriteOverride: an image to show in place of one of the game's sprites, or under an id it doesn't have. */
export interface SpriteOverride {
    getSpriteId(): number;
    /** The image's URL: what a plugin gets from `import icon from "./icon.png"`. */
    getFileName(): string;
}
