// Auditoría (ISO 19011) y hallazgos: etiquetas y reglas de presentación.
export const AUDIT_TYPE = {
  interna: "Interna",
  externa: "Externa",
  certificacion: "Certificación",
  seguimiento: "Seguimiento",
  tercero: "A un tercero",
} as const;
export const AUDIT_METHOD = { presencial: "Presencial", remota: "Remota", mixta: "Mixta" } as const;
export const AUDIT_STATUS = {
  planificada: "Planificada",
  en_ejecucion: "En ejecución",
  informe: "Informe",
  cerrada: "Cerrada",
  cancelada: "Cancelada",
} as const;
export const PROGRAM_STATUS = { borrador: "Borrador", aprobado: "Aprobado", cerrado: "Cerrado" } as const;
export const TEAM_ROLE = { lider: "Auditor líder", auditor: "Auditor", experto: "Experto técnico", observador: "Observador" } as const;
export const ITEM_RESULT = {
  conforme: "Conforme",
  no_conforme: "No conforme",
  observacion: "Observación",
  oportunidad: "Oportunidad de mejora",
  no_aplica: "No aplica",
} as const;
export const FINDING_TYPE = {
  nc_mayor: "No conformidad mayor",
  nc_menor: "No conformidad menor",
  observacion: "Observación",
  oportunidad: "Oportunidad de mejora",
} as const;
export const FINDING_SOURCE = {
  auditoria: "Auditoría",
  incidente: "Incidente",
  revision_direccion: "Revisión por la dirección",
  autoevaluacion: "Autoevaluación",
  queja: "Queja o reclamo",
  tercero: "Tercero",
  continuidad: "Prueba de continuidad",
  otro: "Otro",
} as const;
export const FINDING_STATUS = {
  abierto: "Abierto",
  en_tratamiento: "En tratamiento",
  por_verificar: "Por verificar",
  cerrado: "Cerrado",
  anulado: "Anulado",
} as const;
export const ROOT_CAUSE_METHOD = {
  cinco_porques: "5 porqués",
  ishikawa: "Espina de pescado (Ishikawa)",
  lluvia_ideas: "Lluvia de ideas",
  otro: "Otro",
} as const;
/** Categorías de la espina de pescado adaptadas a seguridad de la información. */
export const ISHIKAWA = ["Personas", "Procesos", "Tecnología", "Información", "Proveedores", "Entorno"] as const;

export function isNC(type: string | null | undefined): boolean {
  return type === "nc_mayor" || type === "nc_menor";
}

export function findingTone(type: string | null | undefined): string {
  return type === "nc_mayor" ? "crit" : type === "nc_menor" ? "warn" : type === "observacion" ? "" : "good";
}

export function resultTone(r: string | null | undefined): string {
  return r === "conforme" ? "good" : r === "no_conforme" ? "crit" : r === "observacion" ? "warn" : "";
}

export function auditStatusTone(s: string | null | undefined): string {
  return s === "cerrada" ? "good" : s === "en_ejecucion" || s === "informe" ? "warn" : s === "cancelada" ? "crit" : "";
}

export function findingStatusTone(s: string | null | undefined): string {
  return s === "cerrado" ? "good" : s === "por_verificar" ? "warn" : s === "abierto" ? "crit" : "";
}

/** Análisis guardado como lista: 5 porqués (texto por nivel) o Ishikawa (categoría: causa). */
export type AnalysisEntry = { label: string; text: string };

export function parseAnalysis(raw: unknown): AnalysisEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is { label?: unknown; text?: unknown } => typeof x === "object" && x !== null)
    .map((x) => ({ label: String(x.label ?? "").slice(0, 60), text: String(x.text ?? "").slice(0, 1000) }))
    .filter((x) => x.text.trim() !== "");
}

/** Resumen de la lista de verificación. */
export function checklistSummary(items: { result: string | null }[]) {
  const by = (r: string) => items.filter((i) => i.result === r).length;
  const evaluated = items.filter((i) => i.result && i.result !== "no_aplica").length;
  const conforme = by("conforme");
  return {
    total: items.length,
    pending: items.filter((i) => !i.result).length,
    conforme,
    no_conforme: by("no_conforme"),
    observacion: by("observacion"),
    oportunidad: by("oportunidad"),
    no_aplica: by("no_aplica"),
    /** Conformidad sobre lo evaluado (sin «no aplica»); null si nada evaluado. */
    pct: evaluated ? Math.round((1000 * conforme) / evaluated) / 10 : null,
  };
}

/**
 * Independencia del auditor (ISO 19011, 7.2): un miembro del equipo no debería
 * auditar un proceso del que es responsable. Devuelve los conflictos.
 */
export function independenceConflicts(
  team: { profile_id: string | null; name: string }[],
  processes: { id: string; name: string; owner_id: string | null }[],
): string[] {
  const out: string[] = [];
  for (const m of team) {
    if (!m.profile_id) continue;
    for (const p of processes) if (p.owner_id === m.profile_id) out.push(`${m.name} es responsable del proceso «${p.name}».`);
  }
  return out;
}
