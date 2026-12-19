// Declaración de aplicabilidad: reglas sin acceso a datos (se prueban aparte).
export type Implementation = "implementado" | "en_implementacion" | "planeado" | "sin_control" | "no_aplica";

export const SOA_IMPLEMENTATION = {
  implementado: "Implementado",
  en_implementacion: "En implementación",
  planeado: "Planeado",
  sin_control: "Sin control asociado",
  no_aplica: "No aplica",
} as const;

/** Estado de implementación del requisito según sus controles (el mejor gana). */
export function implementationOf(applicable: boolean, statuses: string[]): Implementation {
  if (!applicable) return "no_aplica";
  const live = statuses.filter((s) => s !== "no_aplica");
  if (live.includes("implementado")) return "implementado";
  if (live.includes("en_implementacion")) return "en_implementacion";
  if (live.includes("planeado")) return "planeado";
  return "sin_control";
}

