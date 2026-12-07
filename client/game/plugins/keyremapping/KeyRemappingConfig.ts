import { ConfigGroup, ConfigItem, ConfigSection } from "@runelite/client/config/ConfigItem";
import { CTRL_DOWN_MASK, type Keybind, ModifierlessKeybind, VK_UNDEFINED } from "@runelite/client/config/Keybind";

const keybind = (name: string, replaces: string, position: number, keyCode: number, section?: string, modifiers = 0) =>
    ConfigItem<Keybind>({
        name,
        description: `The key which will replace ${replaces}.`,
        position,
        section,
        keybind: true,
        default: new ModifierlessKeybind(keyCode, modifiers),
    });

/** RuneLite's KeyRemappingConfig: group, keys, names and defaults as in RuneLite, with the browser's key codes. */
export const KeyRemappingConfig = ConfigGroup("keyremapping", {
    cameraRemap: ConfigItem({
        name: "Remap camera",
        description: "Configures whether the camera movement uses remapped keys.",
        position: 1,
        section: "camera",
        default: true,
    }),
    up: keybind("Camera up key", "up", 2, 87, "camera"),
    down: keybind("Camera down key", "down", 3, 83, "camera"),
    left: keybind("Camera left key", "left", 4, 65, "camera"),
    right: keybind("Camera right key", "right", 5, 68, "camera"),
    fkeyRemap: ConfigItem({
        name: "Remap F-keys",
        description: "Configures whether f-keys use remapped keys.",
        position: 6,
        section: "fKeys",
        default: false,
    }),
    f1: keybind("F1", "F1", 7, 49, "fKeys"),
    f2: keybind("F2", "F2", 8, 50, "fKeys"),
    f3: keybind("F3", "F3", 9, 51, "fKeys"),
    f4: keybind("F4", "F4", 10, 52, "fKeys"),
    f5: keybind("F5", "F5", 11, 53, "fKeys"),
    f6: keybind("F6", "F6", 12, 54, "fKeys"),
    f7: keybind("F7", "F7", 13, 55, "fKeys"),
    f8: keybind("F8", "F8", 14, 56, "fKeys"),
    f9: keybind("F9", "F9", 15, 57, "fKeys"),
    f10: keybind("F10", "F10", 16, 48, "fKeys"),
    f11: keybind("F11", "F11", 17, 189, "fKeys"),
    f12: keybind("F12", "F12", 18, 187, "fKeys"),
    esc: keybind("ESC", "ESC", 19, 27, "fKeys"),
    space: keybind("Space", "space when dialogs are open", 20, 32),
    control: keybind("Control", "control", 21, VK_UNDEFINED, undefined, CTRL_DOWN_MASK),
}, {
    sections: {
        camera: ConfigSection({ name: "Camera remapping", position: 0 }),
        fKeys: ConfigSection({ name: "F-key remapping", position: 1 }),
    },
});
