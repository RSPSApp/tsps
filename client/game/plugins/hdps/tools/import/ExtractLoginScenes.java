package hdos;

import java.util.ArrayList;
import java.util.Arrays;

/** Records the desktop camera builders against local scene, path and timing stubs. */
public final class ExtractLoginScenes {
    public static void main(String[] args) throws ReflectiveOperationException {
        var tracks = new ArrayList<String>();
        var npcs = ExtractLoginNpcs.capture();
        for (int id = 1; id <= 43; id++) {
            // Scene 34 allocates four pairs but writes five. Scene 39 is seasonal.
            if (id == 34 || id == 39) continue;
            zB.scene = id * 10;
            rL.Z();
            rL.remapped = false;
            _j.paths = new int[2][][];
            FwV.speeds = null;

            kT scene = FCN.A(1);
            if (rL.h != id) throw new IllegalStateException("Unexpected desktop scene: " + rL.h);
            if (rL.remapped) continue;

            int center = (int) QL.B(scene);
            int fade = (int) QL.O(scene);
            if (center < 0 || center >>> 28 != 0 || fade < 0 || fade > 0xffffff ||
                _j.paths[0] == null || _j.paths[1] == null || FwV.speeds == null ||
                _j.paths[0].length != _j.paths[1].length || _j.paths[0].length / 2 - 1 != FwV.speeds.length ||
                Arrays.stream(_j.paths).flatMap(Arrays::stream).anyMatch(knot -> knot == null) ||
                Arrays.stream(FwV.speeds).anyMatch(speed -> speed == null || speed[0] < 0 || speed[1] < 0)) {
                throw new IllegalStateException("Invalid desktop camera track: " + id);
            }
            // Wait for the native choreography before rotating scenes that stop mid-path.
            if (Arrays.stream(FwV.speeds).anyMatch(speed -> speed[0] == 0 || speed[1] == 0)) continue;
            var placements = npcs.get(id);
            tracks.add("{\"id\":" + id +
                ",\"center\":" + Arrays.toString(new int[]{0, (center >>> 14) & 16383, center & 16383}) +
                ",\"fadeColor\":" + fade +
                ",\"paths\":" + Arrays.deepToString(_j.paths) +
                ",\"speeds\":" + Arrays.deepToString(FwV.speeds) +
                (placements == null ? "" : ",\"npcs\":[" + String.join(",", placements) + "]") + "}");
        }
        System.out.println("{\"format\":1,\"tracks\":[\n" + String.join(",\n", tracks) + "\n]}");
    }
}

// Same-package stubs capture the desktop builder's clientscript-opcode inputs.
final class _j {
    static int[][][] paths;

    public static void D(int path, int pairs, long ignored) {
        paths[path] = new int[pairs * 2][];
        if (path == 0) FwV.speeds = new int[pairs - 1][];
    }

    public static void i(int path, int pair, int a, int h0, int b, int h1, int extra, long ignored) {
        paths[path][pair * 2] = knot(a, h0, extra);
        paths[path][pair * 2 + 1] = knot(b, h1, extra);
    }

    private static int[] knot(int packed, int height, int extra) {
        return new int[]{((packed >>> 14) & 16383) * 128, height, (packed & 16383) * 128, extra};
    }
}

final class FwV {
    static int[][] speeds;

    public static String h() { return null; }
    public static void r(String ignored) {}
    public static void C(int segment, int start, int end) { speeds[segment] = new int[]{start, end}; }
}

final class rL {
    public static int h;
    public static boolean R;
    static boolean remapped;
    private static int offsetX, offsetZ;

    public static boolean F() { return false; }
    public static int T() { return -1; }
    public static int h(int x, int z) { return ((x + offsetX) << 14) | (z + offsetZ); }

    public static void N(int source, int target) {
        offsetX = ((target >>> 8) - (source >>> 8)) * 64;
        offsetZ = ((target & 255) - (source & 255)) * 64;
        remapped |= source != target;
    }

    public static void Z() { offsetX = 0; offsetZ = 0; }
}

final class zB {
    static int scene;

    public static int L(int variable, long ignored) { return scene; }
    public static void D(int variable, int value, long ignored) { scene = value; }
}

final class kx {
    public static int[] z() { return new int[0]; }
    public static void N(int[] ignored) {}
}
