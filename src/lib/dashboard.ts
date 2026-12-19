// Tablero: tipos del resumen que entrega dashboard_summary() y cálculos de presentación.
export type Summary = {
  riesgos?: { total: number; valorados: number; fuera_tolerancia: number; sin_tratamiento: number; aceptados: number; zonas_residual: Record<string, number> };
  controles?: { total: number; implementados: number; en_implementacion: number; planeados: number; sin_evaluar: number };
  gap?: { codigo: string; nombre: string; estado: string; cumplimiento: number | null; sin_calificar: number } | null;
  acciones?: { abiertas: number; vencidas: number; por_vencer: number; terminadas: number; avance: number | null; por_origen: Record<string, number> };
  documentos?: { vigentes: number; revision_vencida: number; en_flujo: number; politicas_por_aceptar: number };
  terceros?: { activos: number; criticos: number; evaluacion_vencida: number; riesgo_alto: number; contratos_por_vencer: number };
  auditorias?: { anio: number; programadas: number; cerradas: number; en_curso: number; atrasadas: number };
  hallazgos?: { nc_mayor: number; nc_menor: number; otros_abiertos: number; por_verificar: number; vencidos: number; cerrados_eficaces: number; no_eficaces: number };
  activos?: { total: number; criticos: number };
};

export type Pending = {
  acciones?: { id: string; plan_id: string; titulo: string; vence: string | null; estado: string; avance: number }[];
  hallazgos?: { id: string; codigo: string; titulo: string; estado: string; vence: string | null }[];
  por_verificar?: { id: string; codigo: string; titulo: string }[];
  politicas?: { id: string; documento_id: string; codigo: string; titulo: string }[];
  documentos?: { id: string; codigo: string; titulo: string; estado: string }[];
};

/** Porcentaje entero seguro (null si no hay base). */
export function pct(part: number | null | undefined, total: number | null | undefined): number | null {
  if (!total || part === null || part === undefined) return null;
  return Math.round((100 * part) / total);
}

/** Semáforo de un porcentaje de cumplimiento: ≥85 verde, ≥60 amarillo, menos rojo. */
export function complianceTone(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return v >= 85 ? "good" : v >= 60 ? "warn" : "crit";
}

export function pendingCount(p: Pending): number {
  return (p.acciones?.length ?? 0) + (p.hallazgos?.length ?? 0) + (p.por_verificar?.length ?? 0)
    + (p.politicas?.length ?? 0) + (p.documentos?.length ?? 0);
}

export function daysLeft(date: string | null | undefined, today = new Date()): number | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
}
