import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DESTINATIONS,
  findActiveDestination,
  findActiveItem,
  flattenItems,
  getDestinations,
  getNavigation,
  groupItems,
} from "./navigation";
import type { Role } from "./roles";

const ROLES: Role[] = ["STUDENT", "GUARDIAN", "TEACHER", "COORDINATOR", "ADMIN"];

describe("Navegación de 4 destinos", () => {
  for (const role of ROLES) {
    it(`${role}: máximo 4 destinos y cada módulo en exactamente uno`, () => {
      const defs = DESTINATIONS[role];
      assert.ok(defs.length <= 4, "más de 4 destinos");
      const placed = defs.flatMap((d) => flattenItems(d.items).map((i) => i.key));
      assert.equal(new Set(placed).size, placed.length, "un módulo aparece en dos destinos");

      // Ninguna función actual se pierde: todo módulo del rol tiene destino.
      for (const item of getNavigation(role)) {
        assert.ok(placed.includes(item.key), `${item.key} sin destino para ${role}`);
      }
      // Y ningún destino ofrece un módulo que el rol no puede ver.
      const allowed = new Set(getNavigation(role).map((i) => i.key));
      for (const key of placed) assert.ok(allowed.has(key), `${key} no permitido para ${role}`);
    });
  }

  it("la ruta más específica gana (boletín final vs. boletines; insignias vs. cursos)", () => {
    const nav = getNavigation("STUDENT");
    assert.equal(findActiveItem(nav, "/siga/boletines/final")?.key, "finalReport");
    assert.equal(findActiveItem(nav, "/siga/boletines")?.key, "reportCards");
    assert.equal(findActiveItem(nav, "/aula/insignias")?.key, "badges");
    assert.equal(findActiveItem(nav, "/aula/tareas")?.key, "tasks");
    assert.equal(findActiveItem(nav, "/aula/abc-123/quiz/x")?.key, "courses");
    assert.equal(findActiveItem(nav, "/siga/calificacionesX"), null);
  });

  it("agrupa Matrículas y pagos en Admisiones y Finanzas, en orden", () => {
    const dests = getDestinations("ADMIN", getNavigation("ADMIN"));
    const matriculas = dests.find((d) => d.key === "matriculas");
    assert.ok(matriculas);
    assert.equal(matriculas.short, "Matrículas");
    assert.deepEqual(
      groupItems(matriculas.items).map((g) => [g.label, g.items.map((i) => i.key)]),
      [
        ["Admisiones", ["enrollment", "admissionPayments", "simat"]],
        ["Finanzas", ["pensions", "billing", "paymentSettings"]],
      ],
    );
    // Destino sin grupos: un solo bloque sin rótulo.
    const [inicio] = getDestinations("STUDENT", getNavigation("STUDENT"));
    assert.ok(inicio);
    assert.deepEqual(groupItems(inicio.items).map((g) => g.label), [undefined]);
  });

  it("la bitácora de correos queda en Resumen para el personal", () => {
    for (const role of ["ADMIN", "COORDINATOR"] as const) {
      const dests = getDestinations(role, getNavigation(role));
      assert.equal(findActiveDestination(dests, "/admin/notificaciones")?.key, "resumen");
    }
  });

  it("ubica el destino activo del estudiante", () => {
    const dests = getDestinations("STUDENT", getNavigation("STUDENT"));
    assert.equal(findActiveDestination(dests, "/aula/insignias")?.key, "progreso");
    assert.equal(findActiveDestination(dests, "/aula/abc-123")?.key, "clases");
    assert.equal(findActiveDestination(dests, "/dashboard")?.key, "inicio");
  });
});
