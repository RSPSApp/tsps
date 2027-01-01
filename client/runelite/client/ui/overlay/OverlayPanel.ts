import type { Color } from "@runelite/awt/Color";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension } from "@runelite/awt/Shapes";
import { ComponentConstants } from "./components/ComponentConstants";
import { PanelComponent } from "./components/PanelComponent";
import { Overlay } from "./Overlay";
import { overlayBackgroundColor } from "./OverlayFonts";
import { OverlayPosition } from "./OverlayPosition";

/**
 * RuneLite's OverlayPanel: subclasses fill `panelComponent` in `render(graphics)` and return
 * `super.render(graphics)`. Its children are cleared after each render, as RuneLite does.
 */
export abstract class OverlayPanel extends Overlay {
    protected readonly panelComponent = new PanelComponent();
    private preferredColor: Color | null = null;
    private clearChildren = true;

    protected constructor(name: string, position: OverlayPosition = OverlayPosition.TOP_LEFT) {
        super(name, position);
        this.setResizable(true);
    }

    /** Fill the panel for this frame; return `super.render(graphics)` (RuneLite's render contract). */
    render(graphics: Graphics2D): Dimension | null {
        const oldSize = this.panelComponent.getPreferredSize();
        const preferredSize = this.getPreferredSize();
        if (preferredSize) this.panelComponent.setPreferredSize(preferredSize);
        const oldBackground = this.panelComponent.getBackgroundColor();
        if (oldBackground && ComponentConstants.STANDARD_BACKGROUND_COLOR.equals(oldBackground)) {
            this.panelComponent.setBackgroundColor(this.preferredColor ?? overlayBackgroundColor());
        }
        let dimension: Dimension | null;
        try {
            dimension = this.panelComponent.render(graphics);
        } finally {
            if (this.clearChildren) this.panelComponent.getChildren().length = 0;
        }
        this.panelComponent.setPreferredSize(oldSize);
        this.panelComponent.setBackgroundColor(oldBackground);
        return dimension;
    }

    getPanelComponent(): PanelComponent {
        return this.panelComponent;
    }

    setPreferredColor(color: Color | null): void {
        this.preferredColor = color;
    }

    setClearChildren(clear: boolean): void {
        this.clearChildren = clear;
    }
}
