import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label } from "@/lib/labels";
import { BIA_STATUS, statusTone } from "@/lib/continuity";
import { TextArea } from "@/components/fields";
import Flash from "@/components/flash";
import ContinuitySubnav from "../subnav";
import { saveBia } from "../actions";

export const metadata: Metadata = { title: "Análisis de impacto (BIA)" };

export default async function BiaListPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const ctx = await requirePermission("continuity.read");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("bia_analyses").select("id, code, title, status, approved_at, next_review_on, created_at, bia_processes(status)").order("created_at", { ascending: false });
  const list = (data ?? []) as unknown as { id: string; code: string; title: string; status: string; approved_at: string | null; next_review_on: string | null; bia_processes: { status: string }[] }[];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="head">
        <h1>Análisis de impacto en el negocio (BIA)</h1>
        <p className="lead">
          Para cada proceso: actividades críticas, impacto de una interrupción (financiero, operacional, legal, reputacional y en clientes),
          tiempo máximo tolerable (MTPD), objetivos de recuperación (RTO y RPO), nivel mínimo de servicio y dependencias.
          Solo hay un BIA vigente (aprobado); al aprobar uno nuevo, el anterior queda obsoleto.
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/bia" />
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        <div className="tablewrap">
          <table>
            <thead><tr><th>BIA</th><th>Estado</th><th>Procesos</th><th>Aprobado</th><th>Próxima revisión</th></tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td><Link href={`/continuidad/bia/${b.id}`}>{b.title}</Link> <span className="mono muted small">{b.code}</span></td>
                  <td><span className={`tag ${statusTone(b.status)}`}>{label(BIA_STATUS, b.status)}</span></td>
                  <td className="small">{b.bia_processes.filter((p) => p.status === "validado").length} validados de {b.bia_processes.length}</td>
                  <td className="small">{b.approved_at?.slice(0, 10) ?? "—"}</td>
                  <td className="small">{b.next_review_on ?? "—"}{b.status === "aprobado" && b.next_review_on && b.next_review_on < today && <span className="tag crit">Vencida</span>}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5} className="muted">Aún no hay BIA.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {ctx.can("continuity.write") && (
        <section className="panel">
          <h2>Nuevo BIA</h2>
          <form action={saveBia} className="stack">
            <label>Nombre<input name="title" required maxLength={200} defaultValue={`Análisis de impacto en el negocio ${today.slice(0, 4)}`} /></label>
            <div className="row">
              <TextArea name="scope" label="Alcance (procesos, sedes, servicios)" rows={2} />
              <TextArea name="notes" label="Criterios y supuestos (escenario de interrupción, periodo pico)" rows={2} />
            </div>
            <div><button type="submit">Crear BIA</button></div>
          </form>
          <p className="small muted">Si ya existe un BIA, es mejor usar «Nueva versión» desde su ficha para conservar lo diligenciado.</p>
        </section>
      )}
    </>
  );
}
