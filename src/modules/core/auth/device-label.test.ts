import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deviceLabel } from "./device-label";

describe("Nombre del equipo (llaves y equipos recordados)", () => {
  it("reconoce celulares y computadores comunes", () => {
    assert.equal(
      deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"),
      "iPhone · Safari",
    );
    assert.equal(
      deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"),
      "Android · Chrome",
    );
    assert.equal(
      deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0"),
      "Windows · Edge",
    );
    assert.equal(
      deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"),
      "Mac · Chrome",
    );
  });
  it("sin navegador conocido usa un nombre genérico", () => {
    assert.equal(deviceLabel(null), "Equipo");
    assert.equal(deviceLabel("curl/8.0"), "Equipo");
  });
});
