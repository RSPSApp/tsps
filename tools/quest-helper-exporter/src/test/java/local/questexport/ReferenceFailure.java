package local.questexport;

import com.google.gson.JsonObject;

public final class ReferenceFailure extends RuntimeException {
  public final String code, method;
  public final JsonObject request;
  public final com.google.gson.JsonArray requests = new com.google.gson.JsonArray();

  ReferenceFailure(String code, String method, String message) {
    this(code, method, message, null);
  }

  ReferenceFailure(String code, String method, String message, JsonObject request) {
    super(message);
    this.code = code;
    this.method = method;
    this.request = request;
  }

  static ReferenceFailure unsupported(String method) {
    return new ReferenceFailure("UNSUPPORTED_API", method, "No snapshot-backed adapter for " + method);
  }

  static ReferenceFailure missing(String kind, int id) {
    JsonObject req = new JsonObject();
    req.addProperty("kind", kind);
    req.addProperty("id", id);
    return new ReferenceFailure("MISSING_STATE", kind, "Snapshot requires " + kind + " " + id, req);
  }

  static ReferenceFailure missingMany(String kind, java.util.Collection<Integer> ids) {
    ReferenceFailure failure =
        new ReferenceFailure(
            "MISSING_STATE", kind, "Snapshot requires " + ids.size() + " known cache definitions");
    for (int id : ids) {
      JsonObject req = new JsonObject();
      req.addProperty("kind", kind);
      req.addProperty("id", id);
      failure.requests.add(req);
    }
    return failure;
  }

  JsonObject diagnostic() {
    JsonObject d = new JsonObject();
    d.addProperty("code", code);
    d.addProperty("method", method);
    d.addProperty("message", getMessage());
    // What the engine was missing; ReferenceEngine moves it into the result's requests.
    var asked = requests.deepCopy();
    if (request != null) asked.add(request);
    if (!asked.isEmpty()) d.add("requests", asked);
    return d;
  }
}
