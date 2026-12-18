export interface HdpsUiSprite {
    id: number;
    data: string;
    width: number;
    height: number;
}

export interface HdpsUiWidgetRule {
    group: number;
    children: number[];
    dynamicChildren?: number[] | true;
    scripts: number[];
    baseColor?: number;
    color: number;
    opacity?: number;
    type?: number;
    newType?: number;
    explicit?: boolean;
    activeWidget?: boolean;
    varbits?: Array<{ id: number; value: number }>;
}

export interface HdpsUiThemeData {
    id: string;
    name: string;
    sprites: HdpsUiSprite[];
    widgets: HdpsUiWidgetRule[];
    healthBars?: HdpsUiSprite[];
    clickCrossSprites?: HdpsUiSprite[];
    colors?: { overlay?: number; overlayBorder?: number };
}

export interface HdpsUiAssets {
    uiThemes?: HdpsUiThemeData[];
}
