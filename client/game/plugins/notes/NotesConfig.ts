import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";

export const NotesConfig = ConfigGroup("notes", {
    notes: ConfigItem({ name: "Notes", description: "Notes persisted locally.", textArea: true, default: "" }),
});
