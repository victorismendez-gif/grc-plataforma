import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";

export const metadata: Metadata = { title: "Reportes" };

const REPORTS = [
  {
    href: "/reportes/direccion", title: "Informe para la revisión por la dirección",
    text: "Entradas de la cláusula 9.3 de ISO/IEC 27001: acciones de revisiones anteriores, no conformidades y acciones correctivas, resultados de auditoría, riesgos y su tratamiento, terceros, documentos y cumplimiento. Para imprimir o guardar en PDF.",
  },
  {
    href: "/reportes/aplicabilidad", title: "Declaración de aplicabilidad",
    text: "Cada control del anexo de la norma con su decisión (aplica o no), justificación, controles de la organización que lo implementan, estado y resultado del GAP. PDF y Excel.",
  },
  {
    href: "/reportes/acciones", title: "Estado de los planes de acción",
    text: "Todas las actividades por plan y origen (GAP, riesgos, terceros, auditoría), con responsable, fechas, avance y vencimientos. PDF y Excel.",
  },
];

export default async function ReportsPage() {
  await requirePermission("reports.read");
  return (
    <>
      <div className="head">
        <h1>Reportes</h1>
        <p className="lead">Se generan en tu navegador con los datos al momento. Para PDF, usa «Imprimir o guardar en PDF» y elige «Guardar como PDF».</p>
      </div>
      <div className="grid2">
        {REPORTS.map((r) => (
          <section key={r.href} className="panel">
            <h2><Link href={r.href}>{r.title}</Link></h2>
            <p className="small">{r.text}</p>
          </section>
        ))}
      </div>
      <p className="small muted">Otros reportes en Excel: <a href="/riesgos/exportar">registro de riesgos</a> · <a href="/terceros/exportar">terceros</a> · <a href="/hallazgos/exportar">hallazgos</a> · informe de cada auditoría desde su ficha · BIA en PDF y Excel, y cada plan de continuidad imprimible, desde <a href="/continuidad">Continuidad</a>.</p>
    </>
  );
}
