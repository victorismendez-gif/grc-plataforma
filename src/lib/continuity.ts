// Continuidad del negocio (BIA y planes): etiquetas, escalas y reglas de presentación.
export const BIA_STATUS = { borrador: "Borrador", aprobado: "Aprobado", obsoleto: "Obsoleto" } as const;
export const BIA_ENTRY_STATUS = { pendiente: "Pendiente", diligenciado: "Diligenciado", validado: "Validado" } as const;

/** Categorías de impacto que se califican en el BIA (columna → etiqueta). */
export const IMPACTS = [
  { key: "impact_financial", label: "Financiero", hint: "Pérdidas, multas, costos adicionales" },
  { key: "impact_operational", label: "Operacional", hint: "Capacidad de prestar el servicio y procesos dependientes" },
  { key: "impact_legal", label: "Legal y regulatorio", hint: "Incumplimientos legales, contractuales o ante entes de control" },
  { key: "impact_reputational", label: "Reputacional", hint: "Imagen ante clientes, medios y partes interesadas" },
  { key: "impact_customer", label: "Clientes y usuarios", hint: "Afectación directa a clientes, usuarios o ciudadanos" },
] as const;
export type ImpactKey = (typeof IMPACTS)[number]["key"];

export const IMPACT_SCALE = { 1: "Insignificante", 2: "Menor", 3: "Moderado", 4: "Mayor", 5: "Catastrófico" } as const;

/** Opciones de tiempo (horas) para MTPD, RTO y RPO. */
export const HOUR_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "0 (sin pérdida de datos)" },
  { value: 0.5, label: "30 minutos" },
  { value: 1, label: "1 hora" },
  { value: 2, label: "2 horas" },
  { value: 4, label: "4 horas" },
  { value: 8, label: "8 horas" },
  { value: 12, label: "12 horas" },
  { value: 24, label: "1 día" },
  { value: 48, label: "2 días" },
  { value: 72, label: "3 días" },
  { value: 120, label: "5 días" },
  { value: 168, label: "1 semana" },
  { value: 336, label: "2 semanas" },
  { value: 720, label: "1 mes" },
];

/** Horas en texto corto: 0,5 h · 4 h · 2 d · 1 sem. */
export function hoursLabel(h: number | string | null | undefined): string {
  if (h === null || h === undefined || h === "") return "—";
  const n = Number(h);
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  if (n < 24) return `${n.toLocaleString("es-CO")} h`;
  if (n % 168 === 0) return `${n / 168} sem`;
  if (n % 24 === 0) return `${n / 24} d`;
  return `${n.toLocaleString("es-CO")} h`;
}

export const TIER = {
  1: "Nivel 1 · crítico (RTO ≤ 4 h)",
  2: "Nivel 2 · alto (RTO ≤ 24 h)",
  3: "Nivel 3 · medio (RTO ≤ 72 h)",
  4: "Nivel 4 · bajo (RTO > 72 h)",
} as const;
export const TIER_SHORT = { 1: "Nivel 1", 2: "Nivel 2", 3: "Nivel 3", 4: "Nivel 4" } as const;

/** Mismo cálculo que la columna generada tier de bia_processes. */
export function tierOf(rto: number | null | undefined): 1 | 2 | 3 | 4 | null {
  if (rto === null || rto === undefined) return null;
  return rto <= 4 ? 1 : rto <= 24 ? 2 : rto <= 72 ? 3 : 4;
}

export function tierTone(t: number | null | undefined): string {
  return t === 1 ? "crit" : t === 2 ? "warn" : t === 3 ? "" : t === 4 ? "good" : "";
}

export function impactTone(v: number | null | undefined): string {
  return !v ? "" : v >= 5 ? "crit" : v >= 4 ? "warn" : v <= 2 ? "good" : "";
}

/** Errores de coherencia de los tiempos del BIA (los mismos que valida la base). */
export function timeErrors(t: { mtpd: number | null; rto: number | null; rpo: number | null }): string[] {
  const out: string[] = [];
  if (t.rto !== null && t.mtpd !== null && t.rto > t.mtpd) out.push("El RTO no puede ser mayor que el MTPD.");
  if (t.rto !== null && t.rto <= 0) out.push("El RTO debe ser mayor que cero.");
  if (t.mtpd !== null && t.mtpd <= 0) out.push("El MTPD debe ser mayor que cero.");
  if (t.rpo !== null && t.rpo < 0) out.push("El RPO no puede ser negativo.");
  return out;
}

export const DEPENDENCY_KIND = {
  proceso: "Proceso",
  tipo_activo: "Tipo de activo",
  activo: "Activo",
  tercero: "Tercero o proveedor",
  personal: "Personal clave",
  otro: "Otro recurso",
} as const;

export const PLAN_TYPE = {
  bcp: "Plan de continuidad del negocio (BCP)",
  drp: "Plan de recuperación de TI (DRP)",
  crisis: "Gestión de crisis",
  comunicaciones: "Comunicaciones de crisis",
  otro: "Otro",
} as const;
export const PLAN_TYPE_SHORT = { bcp: "BCP", drp: "DRP", crisis: "Crisis", comunicaciones: "Comunicaciones", otro: "Otro" } as const;
export const PLAN_STATUS = BIA_STATUS;

export const PLAN_PHASE = {
  activacion: "1. Activación y escalamiento",
  respuesta: "2. Respuesta inmediata",
  recuperacion: "3. Recuperación",
  restauracion: "4. Restauración",
  retorno: "5. Retorno a la normalidad",
} as const;

export const CONTACT_ROLE = {
  lider: "Líder del plan",
  suplente: "Suplente",
  equipo: "Equipo de respuesta",
  proveedor: "Proveedor",
  autoridad: "Autoridad o ente externo",
  otro: "Otro",
} as const;

export const EXERCISE_TYPE = {
  escritorio: "Ejercicio de escritorio",
  simulacion: "Simulación",
  funcional: "Prueba funcional (parcial)",
  completa: "Prueba completa",
} as const;
export const EXERCISE_STATUS = { planificada: "Planificada", ejecutada: "Ejecutada", cancelada: "Cancelada" } as const;
export const EXERCISE_RESULT = { exitosa: "Exitosa", con_observaciones: "Con observaciones", fallida: "Fallida" } as const;

export function resultTone(r: string | null | undefined): string {
  return r === "exitosa" ? "good" : r === "con_observaciones" ? "warn" : r === "fallida" ? "crit" : "";
}

export function statusTone(s: string | null | undefined): string {
  return s === "aprobado" || s === "validado" ? "good" : s === "obsoleto" ? "" : s === "pendiente" ? "crit" : "warn";
}

export type ContinuitySummary = {
  bia: { id: string; codigo: string; estado: string; aprobado: string | null; proxima_revision: string | null; revision_vencida: boolean | null } | null;
  procesos_bia: number; procesos_pendientes: number; procesos_validados: number; por_nivel: Record<string, number>;
  criticos: number; criticos_sin_plan: number; brechas_dependencias: number; procesos_maestro_criticos_sin_bia: number;
  planes: number; planes_aprobados: number; planes_revision_vencida: number; planes_sin_prueba_12m: number;
  pruebas_anio: number; pruebas_ejecutadas_anio: number; pruebas_atrasadas: number; pruebas_fallidas_12m: number; rto_incumplido_12m: number;
};

/** Parsea horas de un formulario («4», «0,5», «1.5»); null si está vacío o no es válido. */
export function parseHours(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 8760 ? Math.round(n * 10) / 10 : null;
}
