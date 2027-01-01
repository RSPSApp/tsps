import type { Point } from "@runelite/api/Point";
import type { Dimension } from "@runelite/awt/Shapes";
import type { ConfigManager } from "../../config/ConfigManager";
import { OverlayPosition } from "./OverlayPosition";
import type { OriginX, OriginY } from "./SnapCorners";

const RUNELITE_CONFIG_GROUP = "runelite";
const LOCATION = "_preferredLocation";
const POSITION = "_preferredPosition";
const SIZE = "_preferredSize";
const ORIGIN_X = "_originX";
const ORIGIN_Y = "_originY";

/** Where the player or a plugin put an overlay. Empty for its own place. */
export type OverlayPlace = {
    position?: OverlayPosition;
    /** In layout units from the origin, or in canvas pixels without one. */
    location?: Pick<Point, "x" | "y">;
    originX?: OriginX;
    originY?: OriginY;
    size?: Dimension;
};

/** The saved places, under RuneLite's own keys: `<overlay>_preferredLocation` and the like in the `runelite` group. */
export class OverlayPlaces {
    constructor(private readonly configManager: ConfigManager) {}

    read(name: string): OverlayPlace {
        const get = (key: string) => this.configManager.getConfiguration(RUNELITE_CONFIG_GROUP, name + key);
        const place: OverlayPlace = {};
        const position = get(POSITION);
        if (position && position in OverlayPosition) place.position = position as OverlayPosition;
        const location = numbers(get(LOCATION), ":");
        if (location) {
            place.location = { x: location[0], y: location[1] };
            place.originX = get(ORIGIN_X) as OriginX | undefined;
            place.originY = get(ORIGIN_Y) as OriginY | undefined;
        }
        const size = numbers(get(SIZE), "x");
        if (size) place.size = { width: size[0], height: size[1] };
        return place;
    }

    write(name: string, { position, location, originX, originY, size }: OverlayPlace): void {
        const set = (key: string, value: string | undefined) => {
            if (value === undefined) this.configManager.unsetConfiguration(RUNELITE_CONFIG_GROUP, name + key);
            else this.configManager.setConfiguration(RUNELITE_CONFIG_GROUP, name + key, value);
        };
        set(POSITION, position);
        set(LOCATION, location && `${location.x}:${location.y}`);
        set(ORIGIN_X, location && originX);
        set(ORIGIN_Y, location && originY);
        set(SIZE, size && `${size.width}x${size.height}`);
    }
}

function numbers(text: string | undefined, separator: string): number[] | undefined {
    const values = text?.split(separator).map(Number);
    return values?.length === 2 && values.every(Number.isFinite) ? values : undefined;
}
