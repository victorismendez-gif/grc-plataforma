import { describe, expect, it } from "vitest";
import { checklistSummary, independenceConflicts, isNC, parseAnalysis } from "@/lib/auditing";

describe("auditoría", () => {
  it("resume la lista de verificación sin contar «no aplica»", () => {
    const s = checklistSummary([
      { result: "conforme" }, { result: "conforme" }, { result: "conforme" }, { result: "no_conforme" },
      { result: "no_aplica" }, { result: null },
    ]);
    expect(s).toMatchObject({ total: 6, pending: 1, conforme: 3, no_conforme: 1, no_aplica: 1, pct: 75 });
    expect(checklistSummary([]).pct).toBeNull();
  });

  it("advierte cuando un auditor es responsable de un proceso auditado", () => {
    const c = independenceConflicts(
      [{ profile_id: "u1", name: "Ana" }, { profile_id: null, name: "Externo" }],
      [{ id: "p1", name: "Compras", owner_id: "u1" }, { id: "p2", name: "TI", owner_id: "u2" }],
    );
    expect(c).toEqual(["Ana es responsable del proceso «Compras»."]);
  });

  it("lee el análisis guardado e ignora entradas vacías", () => {
    expect(parseAnalysis([{ label: "¿Por qué? 1", text: "No hay aprobador" }, { label: "x", text: " " }, "basura"]))
      .toEqual([{ label: "¿Por qué? 1", text: "No hay aprobador" }]);
    expect(parseAnalysis(null)).toEqual([]);
  });

  it("distingue no conformidades", () => {
    expect(isNC("nc_mayor") && isNC("nc_menor") && !isNC("observacion")).toBe(true);
  });
});
