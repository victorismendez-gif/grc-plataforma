import { describe, expect, it } from "vitest";
import { buildTpWorkbook, daysUntil, detectTpColumns, mapTpRows, missingClauses, requiredClauses } from "@/lib/third-party";
import { buildXlsx } from "@/lib/xlsx-writer";

describe("terceros", () => {
  it("reconoce las columnas de la plantilla y nombres comunes", () => {
    const cols = detectTpColumns(["ID", "Razón social", "NIT", "Criticidad", "Acceso a la información", "Fecha de vencimiento", "Supervisor"]);
    expect(Object.values(cols).sort()).toEqual(["code", "criticality", "data_access", "end_on", "name", "owner", "tax_id"].sort());
  });

  it("convierte las etiquetas y fechas del Excel", () => {
    const { rows, errors } = mapTpRows([
      { Tercero: "Nube Andina SAS", NIT: "900123456-7", Tipo: "Proveedor", Criticidad: "Muy alta", "Acceso a la información": "Datos personales", Inicio: "01/02/2026", Fin: 46387 },
      { Tercero: "Mensajería", Tipo: "Socio", Criticidad: 7, Correo: "malo" },
      { Tercero: "", NIT: "" },
    ], 1);
    expect(rows[0]).toMatchObject({ line: 2, name: "Nube Andina SAS", kind: "proveedor", criticality: "5", data_access: "personal", start_on: "2026-02-01", end_on: "2026-12-31" });
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatch(/Fila 3: el tipo «Socio»/);
    expect(rows).toHaveLength(2);
  });

  it("exige el nombre", () => {
    expect(mapTpRows([{ NIT: "1" }]).errors[0]).toMatch(/Tercero/);
  });

  it("pide cláusulas según el acceso y la criticidad", () => {
    expect(requiredClauses("ninguna", 2)).toEqual([]);
    const r = requiredClauses("personal", 5);
    expect(r).toEqual(expect.arrayContaining(["confidencialidad", "datos_personales", "auditoria", "continuidad", "subcontratacion"]));
    expect(missingClauses({ confidencialidad: true, incidentes: true }, ["confidencialidad", "incidentes", "devolucion"])).toEqual(["devolucion"]);
  });

  it("cuenta días hasta una fecha", () => {
    expect(daysUntil("2026-12-29", new Date(2026, 11, 19))).toBe(10);
    expect(daysUntil("2026-12-18", new Date(2026, 11, 19))).toBe(-1);
    expect(daysUntil(null)).toBeNull();
  });

  it("genera el Excel del registro", () => {
    const wb = buildTpWorkbook({
      orgName: "Org", rows: [{
        code: "TER-0001", name: "Nube", tax_id: "900", kind: "proveedor", service: null, category: null, criticality: 5, data_access: "personal",
        access_type: "logico", status: "activo", owner: null, process: null, contact_name: null, contact_email: null, contact_phone: null,
        country: null, contract_number: "C-1", contract_object: "Hosting", start_on: "2026-01-01", end_on: "2026-12-31",
        risk_level: "alto", compliance: 87.5, next_review_on: "2027-06-19", missing: ["auditoria"],
      }],
    });
    expect(wb.sheets[0].rows[1][3]).toBe("Proveedor");
    expect(wb.sheets[0].rows[1][23]).toBe("Derecho de auditoría");
    expect(buildXlsx(wb).length).toBeGreaterThan(1000);
  });
});
