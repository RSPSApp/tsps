/*
 * Copyright (c) 2019, Trevor <https://github.com/Trevor159>
 * Copyright (c) 2021, Zoinkwiz <https://github.com/Zoinkwiz>
 * All rights reserved.
 * Ported to TypeScript from Quest Helper (tools/QuestHelperWorldMapPoint.java, DirectionArrow.java).
 * BSD 2-Clause License, see tools/quest-helper-bridge/quest-helper-upstream/LICENSE.
 */
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { WorldMapPoint } from "@runelite/client/ui/overlay/worldmap/WorldMapPoint";
import { runeliteImage } from "@runelite/client/ui/runeliteImages";

/** The angles Quest Helper has an edge arrow for (quest_step_arrow{,_45,...,_315}.png). */
export const ARROW_ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

/**
 * The images the marker draws: RuneLite's clue_arrow.png, the quest icon (QuestStep.getQuestImage,
 * sprite SideiconsInterface.QUESTS frame 0, handed in by the plugin) and Quest Helper's eight edge
 * arrows. Each loads once, on first request; a getter returns null until its image is ready.
 */
export class QuestHelperMapImages {
    private readonly loaded = new Map<string, HTMLCanvasElement>();
    private readonly requested = new Set<string>();

    constructor(private readonly questImageSource: () => HTMLCanvasElement | null) {}

    private load(file: string): HTMLCanvasElement | null {
        const canvas = this.loaded.get(file);
        if (canvas || this.requested.has(file) || typeof Image === "undefined" || typeof document === "undefined") return canvas ?? null;
        this.requested.add(file);
        const image = new Image();
        image.onload = () => {
            const loaded = document.createElement("canvas");
            loaded.width = image.width;
            loaded.height = image.height;
            loaded.getContext("2d")?.drawImage(image, 0, 0);
            this.loaded.set(file, loaded);
        };
        image.src = runeliteImage(file);
        return null;
    }

    /** ImageUtil.loadImageResource(getClass(), "/util/clue_arrow.png"). */
    iconBackground(): HTMLCanvasElement | null {
        return this.load("cluescrolls/clue_arrow.png");
    }

    questImage(): HTMLCanvasElement | null {
        return this.questImageSource();
    }

    /** Icon.QUEST_STEP_ARROW{,_<rotation>}. */
    arrow(rotation: number): HTMLCanvasElement | null {
        return this.load(rotation === 0 ? "quest_step_arrow.png" : `quest_step_arrow_${rotation}.png`);
    }
}

/**
 * QuestHelperWorldMapPoint: the active step's marker on the world map. The clue arrow with the
 * quest icon drawn over it, anchored at the arrow's tip; snapped to the map's edge it shows the
 * quest step arrow pointing towards the step.
 */
export class QuestHelperWorldMapPoint extends WorldMapPoint {
    private questWorldImage: HTMLCanvasElement | null = null;
    private questWorldImagePoint: { x: number; y: number } | null = null;
    private activeRotation = 0;
    /** Whether both images were in when the marker was composed; until then it is composed again on each read. */
    private composed = false;

    constructor(worldPoint: WorldPoint, private readonly images: QuestHelperMapImages) {
        super(worldPoint, null);
        this.setName("Quest Helper");
        this.setSnapToEdge(true);
        this.setJumpOnClick(true);
        this.compose();
        this.setImage(this.questWorldImage);
        this.setImagePoint(this.questWorldImagePoint);
    }

    /**
     * Upstream composes the marker once, from images it loads synchronously; here the arrow and
     * the quest icon arrive later, so the marker is composed again until both are in.
     */
    private compose(): void {
        const background = this.images.iconBackground();
        const image = this.images.questImage();
        this.questWorldImage = background ? composeMarker(background, image) : image;
        this.questWorldImagePoint = this.questWorldImage ? { x: Math.trunc(this.questWorldImage.width / 2), y: this.questWorldImage.height } : null;
        this.composed = background !== null && image !== null;
    }

    getImage(): HTMLCanvasElement | null {
        if (!this.composed) {
            this.compose();
            if (!this.isCurrentlyEdgeSnapped()) this.onEdgeUnsnap();
        }
        if (this.isCurrentlyEdgeSnapped() && !super.getImage()) this.onEdgeSnap();
        return super.getImage();
    }

    onEdgeSnap(): void {
        this.setImage(this.images.arrow(this.activeRotation));
        this.setImagePoint(null);
    }

    onEdgeUnsnap(): void {
        this.setImage(this.questWorldImage);
        this.setImagePoint(this.questWorldImagePoint);
    }

    rotateArrow(rotation: number): void {
        if (this.activeRotation === rotation) return;
        this.activeRotation = rotation;
        if (this.isCurrentlyEdgeSnapped()) this.setImage(this.images.arrow(rotation));
    }

    getRotation(): number {
        return this.activeRotation;
    }
}

/** The clue arrow with the quest icon drawn `buffer` pixels in from its top left. */
function composeMarker(background: HTMLCanvasElement, image: HTMLCanvasElement | null): HTMLCanvasElement {
    if (typeof document === "undefined") return background;
    const canvas = document.createElement("canvas");
    canvas.width = background.width;
    canvas.height = background.height;
    const context = canvas.getContext("2d");
    if (!context) return background;
    context.drawImage(background, 0, 0);
    if (image) {
        const buffer = Math.max(Math.trunc(background.width / 2) - Math.trunc(image.width / 2), 0);
        context.drawImage(image, buffer, buffer);
    }
    return canvas;
}

/**
 * SpriteManager.getSprite builds the image from SpritePixels.getWidth/getHeight, the sprite's trimmed
 * sub-image, not its full canvas. Cuts a just-loaded sprite down to that sub-image so the canvas made
 * from it is the image upstream composes.
 */
export function trimToSubImage<T extends { width: number; height: number; subWidth: number; subHeight: number; xOffset: number; yOffset: number }>(sprite: T): T {
    sprite.width = sprite.subWidth;
    sprite.height = sprite.subHeight;
    sprite.xOffset = 0;
    sprite.yOffset = 0;
    return sprite;
}

/**
 * DirectionArrow.renderWorldMapArrow: the edge arrow's angle for a marker drawn at `drawPoint`
 * outside the map view (java.awt.Rectangle bounds, right and bottom edges excluded), or null
 * while the marker is inside the view and the arrow keeps its angle.
 */
export function worldMapArrowRotation(view: { x: number; y: number; w: number; h: number }, drawPoint: { x: number; y: number } | undefined): number | null {
    if (!drawPoint) return null;
    const minX = view.x, minY = view.y, maxX = view.x + view.w, maxY = view.y + view.h;
    if (drawPoint.x >= minX && drawPoint.x < maxX && drawPoint.y >= minY && drawPoint.y < maxY) return null;
    if (drawPoint.x < minX) return drawPoint.y < minY ? 225 : drawPoint.y > maxY ? 135 : 180;
    if (drawPoint.x > maxX) return drawPoint.y < minY ? 315 : drawPoint.y > maxY ? 45 : 0;
    return drawPoint.y < minY ? 270 : drawPoint.y > maxY ? 90 : null;
}
