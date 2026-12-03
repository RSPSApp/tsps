package hdos;

import hdos.rl.pu;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Records the fixed OSRS-namespace actors used by two desktop title scenes. */
final class ExtractLoginNpcs {
    static Map<Integer, List<String>> capture() throws ReflectiveOperationException {
        L3 login = new L3();
        return Map.of(1, capture(login, "y"), 26, capture(login, "x"));
    }

    private static List<String> capture(L3 login, String builder) throws ReflectiveOperationException {
        // These builders submit fixed placements and perform no scheduling or world lookups.
        var method = L3.class.getDeclaredMethod(builder, long.class);
        method.setAccessible(true);
        FTX.placements = new ArrayList<>();
        method.invoke(login, 0L);
        return FTX.placements;
    }
}

final class wV {
    wV(L3 ignored) {}
}

final class FO2 {
    public static String g() { return "recording"; }
}

/** Stubs the NPC placement builder before native model or scene lookup. */
final class FTX {
    static List<String> placements;
    private int id;
    private boolean osrs;
    private pu position;
    private int facing;

    public FTX l(int id, boolean osrs) { this.id = id; this.osrs = osrs; return this; }
    public FTX b(pu position) { this.position = position; return this; }
    public FTX e(_s facing) { this.facing = facing.H; return this; }
    public FTX R() { return this; }
    public FTX k() { return this; }

    public I6 F(long ignored) {
        if (!osrs || position == null || facing < -1 || facing > 7) {
            throw new IllegalStateException("Unsupported desktop title NPC: " + id);
        }
        placements.add(Arrays.toString(new int[]{id, position.w, position.n, position.I, facing}));
        return null;
    }
}
