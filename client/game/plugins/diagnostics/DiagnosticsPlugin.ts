import { inject } from "@runelite/client/plugins/PluginInjector";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import type { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { createDiagnosticsNavigationButton } from "./DiagnosticsPanel";

/**
 * Puts the persistent mobile diagnostics viewer on the sidebar rail, beside the other plugin
 * tabs. Always on and hidden from the plugin hub list, like the bug-report button.
 */
export class DiagnosticsPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Diagnostics",
        description: "Startup timeline, render samples, errors and crash recovery.",
        tags: ["diagnostics", "mobile", "crash", "debug"],
        enabledByDefault: true,
        toggleable: false,
        hidden: true,
        configKey: "diagnosticsplugin",
    };

    private readonly clientToolbar = inject(ClientToolbar);
    private navButton?: NavigationButton;

    protected async startUp(): Promise<void> {
        this.navButton = createDiagnosticsNavigationButton();
        this.clientToolbar.addNavigation(this.navButton);
    }

    protected async shutDown(): Promise<void> {
        if (this.navButton) this.clientToolbar.removeNavigation(this.navButton);
        this.navButton = undefined;
    }

    handleClientCommand(command: string): boolean {
        const name = command.trim().split(/\s+/)[0]?.toLowerCase();
        if (name !== "diagnostics" && name !== "diag") return false;
        if (this.navButton) this.clientToolbar.openPanel(this.navButton);
        return true;
    }
}
