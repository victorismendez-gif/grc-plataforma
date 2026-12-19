import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { GAP_STATUS, gapTone, IMPLEMENTATION, label } from "@/lib/labels";
import { loadSoa } from "@/lib/soa";
import { SOA_IMPLEMENTATION } from "@/lib/soa-rules";
import Flash from "@/components/flash";
import PrintButton from "@/components/print-button";
import { saveSoa } from "../actions";

export const metadata: Metadata = { title: "Declaración de aplicabilidad" };

type SP = { norma?: string; error?: string; ok?: string; editar?: string };

const implTone = (s: string) => (s === "implementado" ? "good" : s === "en_implementacion" ? "warn" : s === "sin_control" ? "crit" : "");

export default async function SoaPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("reports.read");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: fws } = await supabase.from("frameworks").select("id, code, name, version").eq("active", true).order("code");
  const frameworks = (fws ?? []) as { id: string; code: string; name: string; version: string }[];
  const fw = frameworks.find((f) => f.id === sp.norma) ?? frameworks.find((f) => /27001/.test(f.code)) ?? frameworks[0];
  if (!fw) {
    return <><div className="head"><h1>Declaración de aplicabilidad</h1></div><p className="muted">Primero carga una norma en Normas.</p></>;
  }
  const { rows, gapCode } = await loadSoa(fw.id);
  const editing = sp.editar === "1" && ctx.can("controls.write");
  const count = (k: string) => rows.filter((r) => r.implementation === k).length;
  const applicable = rows.filter((r) => r.applicable);
  const groups = [...new Set(rows.map((r) => r.group))];

  return (
    <div className="report stack">
      <div className="row no-print">
        <Link href="/reportes">← Reportes</Link>
        {frameworks.length > 1 && (
          <form method="get" className="row">
            <select name="norma" defaultValue={fw.id}>{frameworks.map((f) => <option key={f.id} value={f.id}>{f.code} · {f.name}</option>)}</select>
            <button type="submit" className="ghost">Ver</button>
          </form>
        )}
        <PrintButton />
        {ctx.can("reports.export") && <a className="btn ghost" href={`/reportes/aplicabilidad/exportar?norma=${fw.id}`}>Descargar Excel</a>}
        {ctx.can("controls.write") && !editing && <Link className="btn ghost" href={`/reportes/aplicabilidad?norma=${fw.id}&editar=1`}>Editar decisiones</Link>}
      </div>
      <div className="no-print"><Flash error={sp.error} ok={sp.ok} /></div>

      <section className="panel">
        <p className="small muted" style={{ margin: 0 }}>{ctx.organization.name} · {new Date().toISOString().slice(0, 10)}</p>
        <h1 style={{ margin: "4px 0" }}>Declaración de aplicabilidad</h1>
        <p className="small">
          {fw.code}{fw.version ? `:${fw.version}` : ""} · {fw.name}. {rows.length} controles: {applicable.length} aplican y {rows.length - applicable.length} excluidos.
          Implementados {count("implementado")} · en implementación {count("en_implementacion")} · planeados {count("planeado")} · sin control asociado {count("sin_control")}.
          {gapCode && <> Resultado GAP tomado de {gapCode}.</>}
        </p>
        <p className="small muted no-print">
          La implementación se calcula con los controles de la organización asociados a cada requisito (sección Controles). Todos los controles
          aplican hasta que se registre una exclusión con su justificación.
        </p>
      </section>

      <form action={saveSoa}>
        <input type="hidden" name="framework_id" value={fw.id} />
        {groups.map((g) => (
          <section className="panel" key={g || "sin-grupo"}>
            {g && <h2>{g}</h2>}
            <table>
              <thead><tr><th style={{ width: 70 }}>Control</th><th>Nombre</th><th>¿Aplica?</th><th>Justificación</th><th>Controles de la organización</th><th>Implementación</th><th>GAP</th></tr></thead>
              <tbody>
                {rows.filter((r) => r.group === g).map((r) => (
                  <tr key={r.requirement_id}>
                    <td className="mono small">{r.clause}</td>
                    <td className="small">{r.title}</td>
                    <td className="small">
                      {editing ? (
                        <>
                          <input type="hidden" name="req" value={r.requirement_id} />
                          <input type="hidden" name={`prev_${r.requirement_id}`} value={`${r.applicable ? "si" : "no"}|${r.justification ?? ""}`} />
                          <select name={`ap_${r.requirement_id}`} defaultValue={r.applicable ? "si" : "no"}><option value="si">Sí</option><option value="no">No</option></select>
                        </>
                      ) : r.applicable ? "Sí" : <b>No</b>}
                    </td>
                    <td className="small">
                      {editing
                        ? <input name={`j_${r.requirement_id}`} defaultValue={r.justification ?? ""} maxLength={2000} style={{ width: "100%" }} />
                        : r.justification ?? (r.applicable ? <span className="muted">Riesgos identificados / requisito de la norma</span> : "—")}
                    </td>
                    <td className="small">{r.controls.map((c) => `${c.code} (${label(IMPLEMENTATION, c.status)})`).join("; ") || "—"}</td>
                    <td><span className={`tag ${implTone(r.implementation)}`}>{label(SOA_IMPLEMENTATION, r.implementation)}</span></td>
                    <td>{r.gap ? <span className={`tag ${gapTone(r.gap)}`}>{label(GAP_STATUS, r.gap)}</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        {editing && (
          <div className="row no-print">
            <button type="submit">Guardar decisiones</button>
            <Link href={`/reportes/aplicabilidad?norma=${fw.id}`} className="small">Cancelar</Link>
          </div>
        )}
      </form>
    </div>
  );
}
