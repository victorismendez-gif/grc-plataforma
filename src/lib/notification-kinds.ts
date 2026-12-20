// Tipos de notificación que genera la base (app.notifications_generate).
export const NOTIFICATION_KINDS = {
  accion: "Actividades asignadas por vencer o vencidas",
  hallazgo: "Hallazgos asignados, por vencer o vencidos",
  verificacion: "Hallazgos listos para verificar la eficacia",
  documento: "Documentos por revisar, aprobar o publicar",
  revision_documento: "Revisión periódica de documentos (responsable)",
  politica: "Políticas publicadas por leer y aceptar",
  tercero: "Evaluaciones de terceros próximas o vencidas",
  contrato: "Contratos de terceros por vencer o vencidos",
  auditoria: "Auditorías próximas (equipo auditor)",
  continuidad: "Continuidad: BIA por diligenciar o revisar, revisión de planes y pruebas próximas",
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
