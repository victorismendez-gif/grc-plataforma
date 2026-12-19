// Gestión de terceros: etiquetas, cláusulas contractuales, carga y descarga en Excel.
import { normalize } from "@/lib/text";
import { parseDate } from "@/lib/process-master";
import { STYLE, type Cell, type Workbook } from "@/lib/xlsx-writer";

export const TP_KIND = {
  proveedor: "Proveedor",
  aliado: "Aliado",
  outsourcing: "Outsourcing",
  consultor: "Consultor",
  cliente: "Cliente",
  otro: "Otro",
} as const;
export const TP_DATA_ACCESS = {
  ninguna: "Sin acceso a información",
  publica: "Información pública",
  interna: "Información interna",
  confidencial: "Información confidencial",
  personal: "Datos personales",
} as const;
export const TP_ACCESS_TYPE = { ninguno: "Ninguno", logico: "Lógico (sistemas)", fisico: "Físico (instalaciones)", logico_fisico: "Lógico y físico" } as const;
export const TP_STATUS = { prospecto: "Prospecto", activo: "Activo", suspendido: "Suspendido", terminado: "Terminado" } as const;
export const TP_RISK = { bajo: "Bajo", medio: "Medio", alto: "Alto", critico: "Crítico" } as const;
export const TP_ANSWER = { cumple: "Cumple", parcial: "Cumple parcial", no_cumple: "No cumple", no_aplica: "No aplica" } as const;
export const TP_DOMAIN = {
  gobierno: "Gobierno",
  seguridad: "Seguridad técnica",
  accesos: "Control de acceso",
  datos: "Protección de datos",
  continuidad: "Continuidad",
  incidentes: "Incidentes",
  cadena: "Cadena de suministro",
  cumplimiento: "Cumplimiento",
} as const;
export const TP_ASSESSMENT_STATUS = { en_curso: "En curso", cerrada: "Cerrada" } as const;

/** Cláusulas de seguridad que se verifican en cada contrato. */
export const TP_CLAUSES = {
  confidencialidad: "Confidencialidad",
  datos_personales: "Tratamiento de datos personales",
  auditoria: "Derecho de auditoría",
  incidentes: "Notificación de incidentes",
  continuidad: "Continuidad del servicio",
  devolucion: "Devolución o eliminación de la información",
  subcontratacion: "Control de subcontratistas",
  acuerdo_nivel: "Acuerdo de niveles de servicio",
} as const;
export type ClauseKey = keyof typeof TP_CLAUSES;

/** Cláusulas que se esperan según el acceso del tercero a la información. */
export function requiredClauses(dataAccess: string | null | undefined, criticality: number | null | undefined): ClauseKey[] {
  const out: ClauseKey[] = [];
  if (dataAccess && dataAccess !== "ninguna" && dataAccess !== "publica") out.push("confidencialidad", "incidentes", "devolucion");
  if (dataAccess === "personal") out.push("datos_personales");
  if ((criticality ?? 0) >= 4) out.push("continuidad", "auditoria", "acuerdo_nivel");
  if ((criticality ?? 0) >= 3 && dataAccess && dataAccess !== "ninguna") out.push("subcontratacion");
  return [...new Set(out)];
}

export function missingClauses(clauses: Record<string, unknown> | null | undefined, required: ClauseKey[]): ClauseKey[] {
  return required.filter((k) => clauses?.[k] !== true);
}

export function riskTone(r: string | null | undefined): string {
  return r === "critico" || r === "alto" ? "crit" : r === "medio" ? "warn" : r === "bajo" ? "good" : "";
}

export function answerTone(a: string | null | undefined): string {
  return a === "cumple" ? "good" : a === "parcial" ? "warn" : a === "no_cumple" ? "crit" : "";
}

/** Días hasta una fecha AAAA-MM-DD (negativo si ya pasó). */
export function daysUntil(date: string | null | undefined, today = new Date()): number | null {
  if (!date) return null;
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - t) / 86400000);
}

// ---------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------
export type TpField =
  | "name" | "tax_id" | "kind" | "service" | "category" | "criticality" | "data_access" | "access_type" | "status"
  | "owner" | "process" | "contact_name" | "contact_email" | "contact_phone" | "country"
  | "contract_number" | "contract_object" | "start_on" | "end_on" | "code";

export const TP_COLUMNS: { field: TpField; header: string; width: number; aliases: string[] }[] = [
  { field: "code", header: "ID", width: 10, aliases: ["id", "codigo", "codigotercero"] },
  { field: "name", header: "Tercero", width: 34, aliases: ["tercero", "nombre", "razonsocial", "proveedor", "nombredeltercero"] },
  { field: "tax_id", header: "NIT", width: 16, aliases: ["nit", "identificacion", "documento", "rut", "rfc", "taxid"] },
  { field: "kind", header: "Tipo", width: 14, aliases: ["tipo", "tipodetercero", "relacion"] },
  { field: "service", header: "Servicio", width: 40, aliases: ["servicio", "objeto", "descripcion", "serviciocontratado"] },
  { field: "category", header: "Categoría", width: 20, aliases: ["categoria", "clasificacion"] },
  { field: "criticality", header: "Criticidad", width: 12, aliases: ["criticidad", "criticidad15"] },
  { field: "data_access", header: "Acceso a la información", width: 24, aliases: ["accesoalainformacion", "informacion", "nivelinformacion", "accesoainformacion"] },
  { field: "access_type", header: "Tipo de acceso", width: 20, aliases: ["tipodeacceso", "acceso"] },
  { field: "status", header: "Estado", width: 12, aliases: ["estado"] },
  { field: "owner", header: "Responsable interno", width: 26, aliases: ["responsableinterno", "responsable", "administradordelcontrato", "supervisor"] },
  { field: "process", header: "Proceso", width: 26, aliases: ["proceso", "procesoqueapoya"] },
  { field: "contact_name", header: "Contacto", width: 22, aliases: ["contacto", "nombrecontacto"] },
  { field: "contact_email", header: "Correo", width: 26, aliases: ["correo", "email", "correocontacto"] },
  { field: "contact_phone", header: "Teléfono", width: 16, aliases: ["telefono", "celular"] },
  { field: "country", header: "País", width: 14, aliases: ["pais"] },
  { field: "contract_number", header: "N.º contrato", width: 16, aliases: ["ncontrato", "nocontrato", "numerocontrato", "numerodecontrato", "contrato"] },
  { field: "contract_object", header: "Objeto del contrato", width: 36, aliases: ["objetodelcontrato", "objetocontrato"] },
  { field: "start_on", header: "Inicio", width: 12, aliases: ["inicio", "fechainicio", "fechadeinicio"] },
  { field: "end_on", header: "Fin", width: 12, aliases: ["fin", "fechafin", "fechadefin", "vencimiento", "fechadevencimiento"] },
];

export function detectTpColumns(headers: string[]): Record<string, TpField> {
  const out: Record<string, TpField> = {};
  const used = new Set<TpField>();
  for (const h of headers) {
    const n = normalize(h).replace(/[^a-z0-9]/g, "");
    const c = TP_COLUMNS.find((c) => !used.has(c.field) && c.aliases.includes(n));
    if (c) { out[h] = c.field; used.add(c.field); }
  }
  return out;
}

const fromLabel = (map: Record<string, string>, v: string): string | undefined => {
  const n = normalize(v).replace(/[^a-z0-9]/g, "");
  if (!n) return undefined;
  for (const [k, l] of Object.entries(map)) {
    if (normalize(k).replace(/[^a-z0-9]/g, "") === n || normalize(l).replace(/[^a-z0-9]/g, "") === n) return k;
  }
  return undefined;
};

export type TpImportRow = Partial<Record<Exclude<TpField, "code">, string>> & { line: number };

/** Filas del Excel → filas para third_party_import (las celdas vacías no se envían). */
export function mapTpRows(raw: Record<string, unknown>[], headerLine = 1): { rows: TpImportRow[]; errors: string[] } {
  const errors: string[] = [];
  const rows: TpImportRow[] = [];
  if (!raw.length) return { rows, errors: ["El archivo no tiene filas."] };
  const cols = detectTpColumns([...new Set(raw.flatMap((r) => Object.keys(r)))]);
  if (!Object.values(cols).includes("name")) return { rows, errors: ["Falta la columna «Tercero» (nombre)."] };
  raw.forEach((r, i) => {
    const line = headerLine + 1 + i;
    const v: Partial<Record<TpField, string>> = {};
    for (const [h, f] of Object.entries(cols)) {
      const cell = r[h];
      if (cell === null || cell === undefined || String(cell).trim() === "") continue;
      v[f] = f === "start_on" || f === "end_on" ? parseDate(cell) ?? `!${String(cell)}` : String(cell).replace(/\s+/g, " ").trim();
    }
    if (Object.keys(v).length === 0 || (Object.keys(v).length === 1 && v.code)) return;
    const row: TpImportRow = { line };
    const enumOf = (f: "kind" | "data_access" | "access_type" | "status", map: Record<string, string>, what: string) => {
      if (!v[f]) return;
      const k = fromLabel(map, v[f]!);
      if (!k) errors.push(`Fila ${line}: ${what} «${v[f]}» no es válido (${Object.values(map).join(", ")}).`);
      else row[f] = k;
    };
    enumOf("kind", TP_KIND, "el tipo");
    enumOf("data_access", TP_DATA_ACCESS, "el acceso a la información");
    enumOf("access_type", TP_ACCESS_TYPE, "el tipo de acceso");
    enumOf("status", TP_STATUS, "el estado");
    if (v.criticality) {
      const n = Number.parseInt(v.criticality, 10);
      const byName = fromLabel({ 1: "Muy baja", 2: "Baja", 3: "Media", 4: "Alta", 5: "Muy alta" }, v.criticality);
      const c = n >= 1 && n <= 5 ? String(n) : byName;
      if (!c) errors.push(`Fila ${line}: la criticidad va de 1 a 5.`);
      else row.criticality = c;
    }
    for (const f of ["start_on", "end_on"] as const) {
      if (v[f]?.startsWith("!")) errors.push(`Fila ${line}: la fecha «${v[f]!.slice(1)}» no es válida (usa AAAA-MM-DD o DD/MM/AAAA).`);
      else if (v[f]) row[f] = v[f];
    }
    if (v.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.contact_email)) errors.push(`Fila ${line}: el correo «${v.contact_email}» no es válido.`);
    for (const f of ["name", "tax_id", "service", "category", "owner", "process", "contact_name", "contact_email", "contact_phone", "country", "contract_number", "contract_object"] as const) {
      if (v[f]) row[f] = v[f];
    }
    if (!row.name) errors.push(`Fila ${line}: falta el nombre del tercero.`);
    rows.push(row);
  });
  return { rows, errors };
}

export type TpSheetRow = {
  code: string; name: string; tax_id: string | null; kind: string; service: string | null; category: string | null;
  criticality: number | null; data_access: string; access_type: string; status: string; owner: string | null; process: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; country: string | null;
  contract_number: string | null; contract_object: string | null; start_on: string | null; end_on: string | null;
  risk_level: string | null; compliance: number | null; next_review_on: string | null; missing: string[];
};

/** Registro de terceros para descargar (sirve de plantilla de carga). */
export function buildTpWorkbook(input: { orgName: string; brandColor?: string; rows: TpSheetRow[]; date?: Date }): Workbook {
  const extra = ["Riesgo", "Cumplimiento %", "Próxima evaluación", "Cláusulas faltantes"];
  const header: Cell[] = [...TP_COLUMNS.map((c) => c.header), ...extra].map((v) => ({ v, s: STYLE.header }));
  const enumLabel = (map: Record<string, string>, k: string | null) => (k ? map[k] ?? k : null);
  const rows: Cell[][] = [header];
  for (const r of input.rows) {
    rows.push([
      { v: r.code, s: STYLE.text }, r.name, r.tax_id ? { v: r.tax_id, s: STYLE.text } : null, enumLabel(TP_KIND, r.kind),
      r.service ? { v: r.service, s: STYLE.wrap } : null, r.category, r.criticality, enumLabel(TP_DATA_ACCESS, r.data_access),
      enumLabel(TP_ACCESS_TYPE, r.access_type), enumLabel(TP_STATUS, r.status), r.owner, r.process, r.contact_name,
      r.contact_email, r.contact_phone ? { v: r.contact_phone, s: STYLE.text } : null, r.country,
      r.contract_number ? { v: r.contract_number, s: STYLE.text } : null, r.contract_object,
      r.start_on ? { v: r.start_on, s: STYLE.text } : null, r.end_on ? { v: r.end_on, s: STYLE.text } : null,
      enumLabel(TP_RISK, r.risk_level), r.compliance, r.next_review_on ? { v: r.next_review_on, s: STYLE.text } : null,
      r.missing.length ? r.missing.map((k) => TP_CLAUSES[k as ClauseKey] ?? k).join("; ") : null,
    ]);
  }
  const lists = [Object.values(TP_KIND), Object.values(TP_DATA_ACCESS), Object.values(TP_ACCESS_TYPE), Object.values(TP_STATUS), ["1", "2", "3", "4", "5"]];
  const listRows: Cell[][] = [["Tipo", "Acceso", "Tipo de acceso", "Estado", "Criticidad"].map((v) => ({ v, s: STYLE.header }))];
  for (let k = 0; k < Math.max(...lists.map((l) => l.length)); k++) listRows.push(lists.map((l) => l[k] ?? null));
  const col = (f: TpField) => String.fromCharCode(65 + TP_COLUMNS.findIndex((c) => c.field === f));
  const last = Math.max(2, rows.length) + 500;
  const date = (input.date ?? new Date()).toISOString().slice(0, 10);
  const ins: Cell[][] = [];
  const merges: string[] = [];
  const line = (t: string, s: number = STYLE.wrap) => { ins.push([{ v: t, s }]); merges.push(`A${ins.length}:B${ins.length}`); };
  line(`Registro de terceros · ${input.orgName} · ${date}`, STYLE.title);
  [
    "1. Una fila por tercero; si tiene varios contratos, repite el tercero en otra fila con el número y objeto del otro contrato.",
    "2. El tercero se reconoce por el NIT y, si no tiene NIT, por el nombre. Las celdas vacías no borran lo que ya está en la plataforma.",
    "3. Criticidad de 1 (muy baja) a 5 (muy alta): qué tanto depende la organización del servicio. Define qué preguntas se hacen y cada cuánto se reevalúa (5: 6 meses, 3-4: 12 meses, 1-2: 24 meses).",
    "4. Acceso a la información y tipo de acceso definen qué cláusulas debe tener el contrato (confidencialidad, datos personales, auditoría, incidentes…).",
    "5. Responsable interno: si coincide con el nombre o correo de un usuario, queda vinculado; si no, se guarda el texto. Proceso: si no existe, se crea.",
    "6. Las columnas Riesgo, Cumplimiento, Próxima evaluación y Cláusulas faltantes son informativas: las calcula la plataforma.",
    "7. La carga muestra una vista previa; si hay errores no se aplica ningún cambio.",
  ].forEach((t) => line(t));
  return {
    sheets: [
      {
        name: "Terceros",
        rows,
        columns: [...TP_COLUMNS.map((c) => ({ width: c.width })), { width: 10 }, { width: 14 }, { width: 16 }, { width: 40 }],
        freeze: { rows: 1, cols: 2 },
        autoFilter: `A1:${String.fromCharCode(65 + TP_COLUMNS.length + extra.length - 1)}${Math.max(2, rows.length)}`,
        validations: [
          { sqref: `${col("kind")}2:${col("kind")}${last}`, type: "list", formula1: "Lista_Tipo" },
          { sqref: `${col("data_access")}2:${col("data_access")}${last}`, type: "list", formula1: "Lista_Acceso" },
          { sqref: `${col("access_type")}2:${col("access_type")}${last}`, type: "list", formula1: "Lista_TipoAcceso" },
          { sqref: `${col("status")}2:${col("status")}${last}`, type: "list", formula1: "Lista_Estado" },
          { sqref: `${col("criticality")}2:${col("criticality")}${last}`, type: "whole", formula1: "1", formula2: "5", error: "La criticidad va de 1 a 5" },
        ],
        rowHeights: { 0: 30 },
        fitWidth: true,
      },
      { name: "Instrucciones", rows: ins, columns: [{ width: 70 }, { width: 70 }], merges, fitWidth: true },
      { name: "Listas", rows: listRows, hidden: true },
    ],
    definedNames: {
      Lista_Tipo: `Listas!$A$2:$A$${lists[0].length + 1}`,
      Lista_Acceso: `Listas!$B$2:$B$${lists[1].length + 1}`,
      Lista_TipoAcceso: `Listas!$C$2:$C$${lists[2].length + 1}`,
      Lista_Estado: `Listas!$D$2:$D$${lists[3].length + 1}`,
    },
    brandColor: input.brandColor,
  };
}
