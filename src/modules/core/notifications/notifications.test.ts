import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOptionalCategory, NOTIFICATION_CATEGORY_ORDER } from "./categories";
import {
  isMandatoryObserverCategory,
  joinNames,
  normalizeEmail,
  resolveRecipients,
  runWithConcurrency,
  type GuardianAudienceRow,
} from "./recipients";
import { combinePreferences, maskEmail } from "./preferences";
import { escapeHtml, renderNotificationEmail } from "./templates";

const row = (overrides: Partial<GuardianAudienceRow>): GuardianAudienceRow => ({
  guardianId: "g1",
  guardianEmail: "mama@correo.co",
  guardianFirstName: "Marta",
  guardianActive: true,
  studentId: "s1",
  studentFirstName: "Sofía",
  ...overrides,
});

describe("Avisos por correo: resolución de destinatarios", () => {
  it("envía un solo correo por acudiente aunque tenga varios hijos afectados", () => {
    const { recipients, skipped } = resolveRecipients(
      [
        row({ studentId: "s1", studentFirstName: "Sofía" }),
        row({ studentId: "s2", studentFirstName: "Andrés" }),
        row({ studentId: "s1", studentFirstName: "Sofía" }),
      ],
      { category: "CIRCULAR", optedOut: new Set() },
    );
    assert.equal(recipients.length, 1);
    assert.equal(skipped.length, 0);
    assert.deepEqual(recipients[0]!.childFirstNames, ["Andrés", "Sofía"]);
    assert.equal(recipients[0]!.email, "mama@correo.co");
  });

  it("incluye a ambos acudientes de un mismo estudiante", () => {
    const { recipients } = resolveRecipients(
      [
        row({ guardianId: "g1", guardianEmail: "mama@correo.co" }),
        row({ guardianId: "g2", guardianEmail: "papa@correo.co", guardianFirstName: "Jorge" }),
      ],
      { category: "TASK", optedOut: new Set() },
    );
    assert.deepEqual(
      recipients.map((r) => r.userId),
      ["g1", "g2"],
    );
  });

  it("omite cuentas inactivas y registra quién no tiene correo válido", () => {
    const { recipients, skipped } = resolveRecipients(
      [
        row({ guardianId: "g1", guardianActive: false }),
        row({ guardianId: "g2", guardianEmail: null }),
        row({ guardianId: "g3", guardianEmail: "no-es-un-correo" }),
        row({ guardianId: "g4", guardianEmail: "  Abuela@Correo.CO " }),
      ],
      { category: "OBSERVER", optedOut: new Set() },
    );
    assert.deepEqual(
      recipients.map((r) => [r.userId, r.email]),
      [["g4", "abuela@correo.co"]],
    );
    assert.deepEqual(
      skipped.map((s) => [s.userId, s.reason]),
      [
        ["g2", "NO_EMAIL"],
        ["g3", "NO_EMAIL"],
      ],
    );
  });

  it("respeta la categoría desactivada por el acudiente", () => {
    const { recipients, skipped } = resolveRecipients([row({ guardianId: "g1" }), row({ guardianId: "g2", guardianEmail: "p@x.co" })], {
      category: "CIRCULAR",
      optedOut: new Set(["g1"]),
    });
    assert.deepEqual(
      recipients.map((r) => r.userId),
      ["g2"],
    );
    assert.deepEqual(skipped, [{ userId: "g1", firstName: "Marta", childFirstNames: ["Sofía"], reason: "OPTED_OUT" }]);
  });

  it("los avisos importantes y las situaciones tipo II/III ignoran la exclusión", () => {
    const optedOut = new Set(["g1"]);
    assert.equal(resolveRecipients([row({})], { category: "ANNOUNCEMENT", optedOut }).recipients.length, 1);
    assert.equal(
      resolveRecipients([row({})], { category: "OBSERVER", optedOut, mandatory: true }).recipients.length,
      1,
    );
    assert.equal(resolveRecipients([row({})], { category: "OBSERVER", optedOut }).recipients.length, 0);
    assert.equal(isMandatoryObserverCategory("TYPE_II"), true);
    assert.equal(isMandatoryObserverCategory("TYPE_III"), true);
    assert.equal(isMandatoryObserverCategory("PRAISE"), false);
    assert.equal(isMandatoryObserverCategory("TYPE_I"), false);
  });

  it("solo los avisos importantes son obligatorios", () => {
    assert.deepEqual(
      NOTIFICATION_CATEGORY_ORDER.filter((c) => !isOptionalCategory(c)),
      ["ANNOUNCEMENT"],
    );
  });

  it("normaliza correos y une nombres en español", () => {
    assert.equal(normalizeEmail(" Ana@Lunita.EDU.co "), "ana@lunita.edu.co");
    assert.equal(normalizeEmail("ana@lunita"), null);
    assert.equal(normalizeEmail("a b@lunita.co"), null);
    assert.equal(joinNames([]), "");
    assert.equal(joinNames(["Ana"]), "Ana");
    assert.equal(joinNames(["Ana", "Luis"]), "Ana y Luis");
    assert.equal(joinNames(["Ana", "Luis", "Sofía"]), "Ana, Luis y Sofía");
  });

  it("limita los envíos simultáneos", async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      done.push(n);
      active--;
    });
    assert.equal(peak, 3);
    assert.equal(done.length, 7);
  });
});

describe("Avisos por correo: plantilla (Ley 1581)", () => {
  it("el aviso del Observador no revela el contenido de la anotación", () => {
    const email = renderNotificationEmail(
      "OBSERVER",
      { recipientName: "Marta", childFirstNames: ["Sofía"], title: "Agresión verbal a un compañero" },
      { baseUrl: "https://campus.ejemplo.co", preferencesToken: "11111111-2222-4333-8444-555555555555" },
    );
    assert.equal(email.subject, "Nueva anotación en el Observador de Sofía");
    assert.ok(!email.text.includes("Agresión"));
    assert.ok(!email.html.includes("Agresión"));
    assert.ok(email.text.includes("https://campus.ejemplo.co/siga/observador"));
  });

  it("escapa HTML y evita saltos de línea en el asunto", () => {
    const email = renderNotificationEmail(
      "CIRCULAR",
      { recipientName: "<b>Jorge</b>", childFirstNames: ["Luis"], title: "Salida\r\nBcc: x@y.co <script>" },
      { baseUrl: "https://campus.ejemplo.co", preferencesToken: "11111111-2222-4333-8444-555555555555" },
    );
    assert.ok(!email.subject.includes("\n"));
    assert.ok(!email.subject.includes("\r"));
    assert.ok(!email.html.includes("<script>"));
    assert.ok(!email.html.includes("<b>Jorge</b>"));
    assert.ok(email.html.includes('lang="es-CO"'));
    assert.equal(escapeHtml(`"<&>'`), "&quot;&lt;&amp;&gt;&#39;");
  });

  it("la tarea incluye asignatura, fecha en hora de Colombia y enlace al Aula", () => {
    const email = renderNotificationEmail(
      "TASK",
      {
        recipientName: "Marta",
        childFirstNames: ["Sofía", "Andrés"],
        title: "Mapa conceptual",
        subjectName: "Ciencias Naturales",
        dueDate: "2026-12-10T04:59:00.000Z",
      },
      { baseUrl: "https://campus.ejemplo.co", preferencesToken: "11111111-2222-4333-8444-555555555555" },
    );
    assert.equal(email.subject, "Nueva tarea de Ciencias Naturales para Sofía y Andrés");
    assert.match(email.text, /9 de diciembre/);
    assert.ok(email.text.includes("https://campus.ejemplo.co/aula/tareas"));
  });

  it("sin URL del Campus no genera enlaces rotos", () => {
    const email = renderNotificationEmail("ANNOUNCEMENT", { recipientName: "Marta", childFirstNames: [] }, { baseUrl: null });
    assert.ok(!email.html.includes("href"));
    assert.match(email.text, /Ingrese al Campus Lunita/);
    assert.match(email.text, /se envían siempre/);
  });

  it("no exige cuenta de acudiente: indica entrar con el usuario del estudiante y trae enlace personal", () => {
    const email = renderNotificationEmail(
      "CIRCULAR",
      { recipientName: "Marta", childFirstNames: ["Sofía"], title: "Salida pedagógica" },
      { baseUrl: "https://campus.ejemplo.co", preferencesToken: "11111111-2222-4333-8444-555555555555" },
    );
    assert.match(email.text, /con el usuario de Sofía/);
    assert.ok(
      email.text.includes("https://campus.ejemplo.co/avisos/preferencias/11111111-2222-4333-8444-555555555555"),
    );
    assert.ok(!email.text.includes("/dashboard/notificaciones"));
    const noToken = renderNotificationEmail("CIRCULAR", { recipientName: "Marta", childFirstNames: [] }, {
      baseUrl: "https://campus.ejemplo.co",
    });
    assert.match(noToken.text, /usuario del estudiante y abra «Avisos por correo»/);
    assert.match(noToken.text, /con el usuario de su hijo\(a\)/);
  });
});

describe("Avisos por correo: preferencias desde la cuenta del estudiante", () => {
  it("una categoría se muestra activa solo si todos los acudientes la reciben", () => {
    const items = combinePreferences(
      ["g1", "g2"],
      [
        { userId: "g1", category: "CIRCULAR", emailEnabled: false },
        { userId: "g2", category: "CIRCULAR", emailEnabled: true },
        { userId: "g2", category: "TASK", emailEnabled: true },
        { userId: "otro", category: "OBSERVER", emailEnabled: false },
        { userId: "g1", category: "ANNOUNCEMENT", emailEnabled: false },
      ],
    );
    const byCategory = Object.fromEntries(items.map((i) => [i.category, i.emailEnabled]));
    assert.equal(byCategory.CIRCULAR, false);
    assert.equal(byCategory.TASK, true);
    assert.equal(byCategory.OBSERVER, true, "las filas de otros acudientes no cuentan");
    assert.equal(byCategory.ANNOUNCEMENT, true, "los avisos importantes siempre van");
    assert.equal(combinePreferences([], []).every((i) => i.emailEnabled), true);
  });

  it("oculta parte del correo del acudiente en la cuenta del estudiante", () => {
    assert.equal(maskEmail("marta.gomez@correo.co"), "ma***@correo.co");
    assert.equal(maskEmail("ab@x.co"), "a***@x.co");
    assert.equal(maskEmail("sin-arroba"), "***");
  });
});
