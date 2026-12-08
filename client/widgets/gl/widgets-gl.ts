/** Facade – implementation in ./widgetsGl/ */
export {
    type WidgetNode,
    type GLRenderOpts,
    renderWidgetTreeGL,
    beginWidgetUiFrame,
    processWidgetUiInput,
    detachGLUI,
    cleanupInterfaceClickTargets,
    cleanupWidgetClickTarget,
    keepCancelSelectionTarget,
    getVisibleWidgetSurfaceReason,
} from "./widgetsGl";
