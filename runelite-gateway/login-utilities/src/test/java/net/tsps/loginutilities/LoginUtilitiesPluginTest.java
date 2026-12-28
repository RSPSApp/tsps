package net.tsps.loginutilities;

import static org.junit.jupiter.api.Assertions.*;

import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.file.Path;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import net.runelite.api.Client;
import org.junit.jupiter.api.Test;

class LoginUtilitiesPluginTest {
  /** Whether a sign-in request reaches the endpoint while the client has this world selected. */
  private static boolean contacts(String currentHost) throws Exception {
    try (ServerSocket endpoint = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
      endpoint.setSoTimeout(2000);
      LoginUtilitiesPlugin plugin = new LoginUtilitiesPlugin();
      set(
          plugin,
          "host",
          new HostConfiguration(
              URI.create(
                  "https://127.0.0.1:" + endpoint.getLocalPort() + "/login-utilities/v1/session"),
              1,
              Set.of("localhost", "oldschool1.runescape.com"),
              Path.of("unused")));
      set(
          plugin,
          "client",
          Proxy.newProxyInstance(
              Client.class.getClassLoader(),
              new Class<?>[] {Client.class},
              (proxy, method, args) -> {
                if (method.getName().equals("getWorld")) return 1;
                if (method.getName().equals("getWorldHost")) return currentHost;
                throw new UnsupportedOperationException(method.getName());
              }));
      Method request =
          LoginUtilitiesPlugin.class.getDeclaredMethod(
              "request", String.class, String.class, String.class);
      request.setAccessible(true);
      CompletableFuture<Void> sent =
          CompletableFuture.runAsync(
              () ->
                  // The endpoint here never answers, so the request fails either way.
                  assertThrows(
                      InvocationTargetException.class,
                      () -> request.invoke(plugin, "password", "name", "test")));
      boolean contacted;
      try {
        endpoint.accept().close();
        contacted = true;
      } catch (SocketTimeoutException none) {
        contacted = false;
      }
      endpoint.close();
      sent.get(30, TimeUnit.SECONDS);
      return contacted;
    }
  }

  private static void set(LoginUtilitiesPlugin plugin, String name, Object value) throws Exception {
    Field field = LoginUtilitiesPlugin.class.getDeclaredField(name);
    field.setAccessible(true);
    field.set(plugin, value);
  }

  @Test
  void signInIsSentOnlyWhileTheConfiguredWorldIsStillSelected() throws Exception {
    assertTrue(contacts("localhost"));
    assertFalse(contacts("other.invalid"));
    assertFalse(contacts("oldschool1.runescape.com"));
  }
}
