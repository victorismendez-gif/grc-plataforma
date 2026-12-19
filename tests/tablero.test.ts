import { describe, expect, it } from "vitest";
import { complianceTone, daysLeft, pct, pendingCount } from "@/lib/dashboard";
import { implementationOf } from "@/lib/soa-rules";
import { digest, parseFrom } from "@/lib/mailer";

describe("tablero", () => {
  it("calcula porcentajes y semáforo", () => {
    expect(pct(3, 4)).toBe(75);
    expect(pct(1, 0)).toBeNull();
    expect([complianceTone(90), complianceTone(70), complianceTone(10), complianceTone(null)]).toEqual(["good", "warn", "crit", ""]);
  });

  it("cuenta pendientes y días", () => {
    expect(pendingCount({ acciones: [{ id: "1", plan_id: "p", titulo: "x", vence: null, estado: "pendiente", avance: 0 }], politicas: [] })).toBe(1);
    expect(daysLeft("2026-12-20", new Date(2026, 11, 19))).toBe(1);
  });
});

describe("declaración de aplicabilidad", () => {
  it("toma el mejor estado de los controles asociados", () => {
    expect(implementationOf(true, ["planeado", "implementado"])).toBe("implementado");
    expect(implementationOf(true, ["no_aplica"])).toBe("sin_control");
    expect(implementationOf(true, [])).toBe("sin_control");
    expect(implementationOf(false, ["implementado"])).toBe("no_aplica");
  });
});

describe("correo", () => {
  it("lee el remitente", () => {
    expect(parseFrom("Plataforma GRC <grc@alobien.co>")).toEqual({ name: "Plataforma GRC", email: "grc@alobien.co" });
    expect(parseFrom("grc@alobien.co")).toEqual({ email: "grc@alobien.co" });
  });

  it("arma el resumen y escapa el contenido", () => {
    const m = digest({ orgName: "alobien", name: "Ana", siteUrl: "https://x.test", items: [{ title: "<b>Hallazgo</b>", body: null, link: "/hallazgos/1" }] });
    expect(m.subject).toBe("alobien: tienes 1 pendiente en la plataforma GRC");
    expect(m.html).toContain("&lt;b&gt;Hallazgo&lt;/b&gt;");
    expect(m.html).toContain("https://x.test/hallazgos/1");
    expect(m.text).toContain("- <b>Hallazgo</b>");
  });
});
