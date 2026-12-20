import { describe, expect, it } from "vitest";
import { hoursLabel, parseHours, tierOf, timeErrors } from "@/lib/continuity";

describe("continuidad", () => {
  it("clasifica el nivel por RTO igual que la base", () => {
    expect([tierOf(1), tierOf(4), tierOf(8), tierOf(24), tierOf(48), tierOf(72), tierOf(168), tierOf(null)]).toEqual([1, 1, 2, 2, 3, 3, 4, null]);
  });

  it("valida la coherencia de los tiempos", () => {
    expect(timeErrors({ mtpd: 8, rto: 4, rpo: 1 })).toEqual([]);
    expect(timeErrors({ mtpd: 4, rto: 8, rpo: 0 })).toEqual(["El RTO no puede ser mayor que el MTPD."]);
    expect(timeErrors({ mtpd: null, rto: null, rpo: null })).toEqual([]);
  });

  it("lee y muestra horas", () => {
    expect([parseHours("4"), parseHours("0,5"), parseHours(""), parseHours("abc"), parseHours("9000")]).toEqual([4, 0.5, null, null, null]);
    expect([hoursLabel(0.5), hoursLabel(4), hoursLabel(48), hoursLabel(168), hoursLabel(30), hoursLabel(null)]).toEqual(["0,5 h", "4 h", "2 d", "1 sem", "30 h", "—"]);
  });
});
