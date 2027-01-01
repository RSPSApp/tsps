package local.questexport;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.ref.WeakReference;
import org.junit.jupiter.api.Test;

/** A dropped session must be collectable: Mockito's inline mock maker used to keep every one. */
class SessionReleaseTest {
  @Test
  void closedSessionIsCollected() throws Exception {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("release", 1, "cooks_assistant"));
      var snapshot = new WeakReference<>(engine.sessions.get("release").snapshot);
      assertTrue(engine.closeSession("release"));
      assertCollected(snapshot);
    }
  }

  @Test
  void replacedSessionIsCollected() throws Exception {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("switch", 1, "cooks_assistant"));
      var snapshot = new WeakReference<>(engine.sessions.get("switch").snapshot);
      engine.evaluate(ReferenceTest.request("switch", 2, "the_restless_ghost"));
      assertCollected(snapshot);
    }
  }

  private static void assertCollected(WeakReference<?> reference) throws InterruptedException {
    for (int i = 0; i < 50 && reference.get() != null; i++) {
      System.gc();
      Thread.sleep(20);
    }
    assertNull(reference.get(), "a dropped session is still reachable");
  }
}
