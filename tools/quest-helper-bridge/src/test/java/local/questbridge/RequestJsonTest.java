package local.questbridge;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** A session keeps its newest snapshot, thousands of scene objects whose names and numbers repeat. */
class RequestJsonTest {
  static HttpResponse<String> post(int port, String body) throws Exception {
    return BridgeServerTest.HTTP.send(
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/evaluate"))
            .header("Authorization", "Bearer " + BridgeServerTest.TOKEN)
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build(),
        HttpResponse.BodyHandlers.ofString());
  }

  @Test
  void aSessionKeepsEachRepeatedNameAndValueOnce() throws Exception {
    JsonObject request = BridgeTest.request("shared", 1, "cooks_assistant");
    JsonArray objects = new JsonArray();
    for (int i = 0; i < 50; i++)
      objects.add(
          JsonParser.parseString(
              "{\"id\":1276,\"x\":" + (3200 + i % 10) + ",\"y\":" + (3200 + i / 10)
                  + ",\"plane\":0,\"type\":10,\"orientation\":0}"));
    request.getAsJsonObject("snapshot").add("objects", objects);
    try (var engine = new BridgeEngine()) {
      var server =
          BridgeServer.start(BridgeServerTest.options(Map.of()), engine, System::currentTimeMillis);
      try {
        var response = post(server.getAddress().getPort(), request.toString());
        assertEquals(200, response.statusCode(), response.body());
      } finally {
        server.stop(0);
      }
      Set<String> names = Collections.newSetFromMap(new IdentityHashMap<>());
      Set<String> distinct = new HashSet<>();
      Set<JsonElement> values = Collections.newSetFromMap(new IdentityHashMap<>());
      Set<String> distinctValues = new HashSet<>();
      JsonArray kept = engine.sessions.get("shared").snapshot.state.getAsJsonArray("objects");
      assertEquals(objects, kept);
      for (JsonElement object : kept)
        for (var field : object.getAsJsonObject().entrySet()) {
          names.add(field.getKey());
          distinct.add(field.getKey());
          values.add(field.getValue());
          distinctValues.add(field.getValue().toString());
        }
      assertEquals(distinct.size(), names.size(), "copies of the same names are kept");
      assertEquals(distinctValues.size(), values.size(), "copies of the same values are kept");
    }
  }

  @Test
  void aRequestReadsAsGsonReadsIt() {
    for (String json :
        List.of(
            "{\"a\":[1,-2.5,1e3,12345678901234567890],\"b\":{\"a\":\"a\",\"t\":true,\"n\":null},\"\":\"\\u00e9\"}",
            "{\"x\":1,\"y\":{\"x\":\"1\"},\"z\":[1,\"1\",1.0,[true,\"true\"]]}")) {
      JsonElement read = BridgeServer.parse(json);
      assertEquals(JsonParser.parseString(json), read);
      assertEquals(JsonParser.parseString(json).toString(), read.toString());
    }
    for (String broken : List.of("{\"a\":1} {\"b\":2}", "{\"a\":", "{\"a\" 1}")) {
      assertThrows(JsonParseException.class, () -> JsonParser.parseString(broken));
      assertThrows(JsonParseException.class, () -> BridgeServer.parse(broken), broken);
    }
  }
}
