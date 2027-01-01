import type { Overlay } from "@runelite/client/ui/overlay/Overlay";
import type { InfoBox } from "@runelite/client/ui/overlay/infobox/InfoBox";
import type { OverlayMenuEntry } from "@runelite/client/ui/overlay/OverlayMenuEntry";

/** RuneLite's OverlayMenuClicked: a click on an overlay's right-click entry that has no callback. */
export class OverlayMenuClicked {
    constructor(private readonly entry: OverlayMenuEntry, private readonly overlay: Overlay) {}

    getEntry(): OverlayMenuEntry {
        return this.entry;
    }

    getOverlay(): Overlay {
        return this.overlay;
    }
}

/** RuneLite's InfoBoxMenuClicked: a click on one of an info box's right-click entries. */
export class InfoBoxMenuClicked {
    constructor(private readonly entry: OverlayMenuEntry, private readonly infoBox: InfoBox) {}

    getEntry(): OverlayMenuEntry {
        return this.entry;
    }

    getInfoBox(): InfoBox {
        return this.infoBox;
    }
}
