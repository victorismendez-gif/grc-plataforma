import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { ASSET_CRITICALITY, label, level5Tone } from "@/lib/labels";
import { normalize } from "@/lib/text";
import {
  daysUntil, missingClauses, requiredClauses, riskTone, TP_DATA_ACCESS, TP_KIND, TP_RISK, TP_STATUS,
} from "@/lib/third-party";
import Flash from "@/components/flash";
import PartyForm from "./party-form";
import PartyImport from "./party-import";

export const metadata: Metadata = { title: "Terceros" };

type SP = { error?: string; ok?: string; q?: string; tipo?: string; criticidad?: string; riesgo?: string; estado?: string; ver?: string };
type Contract = { id: string; end_on: string | null; clauses: Record<string, unknown>; active: boolean };
type Party = {
  id: string; code: string; name: string; tax_id: string | null; kind: string; service: string | null; criticality: number | null;
  data_access: string; status: string; owner_id: string | null; owner_text: string | null; risk_level: string | null;
  compliance: number | null; last_assessed_on: string | null; next_review_on: string | null;
  third_party_contracts: Contract[]; third_party_assessments: { status: string }[];
};

export default async function ThirdPartiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("third_parties.read");
  const sp = await searchParams;
  const canWrite = ctx.can("third_parties.write");
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("third_parties")
      .select("id, code, name, tax_id, kind, service, criticality, data_access, status, owner_id, owner_text, risk_level, compliance, last_assessed_on, next_review_on, third_party_contracts(id, end_on, clauses, active), third_party_assessments(status)")
      .order("code").limit(5000),
    getPeople(),
  ]);
  const all = (data ?? []) as unknown as Party[];
  const person = new Map(people.map((p) => [p.id, p.label]));

  // Señales por tercero
  const info = new Map(all.map((p) => {
    const active = p.third_party_contracts.filter((c) => c.active);
    const required = requiredClauses(p.data_access, p.criticality);
    const missing = new Set(active.flatMap((c) => missingClauses(c.clauses, required)));
    const ends = active.map((c) => daysUntil(c.end_on)).filter((d): d is number => d !== null);
    const nextEnd = ends.length ? Math.min(...ends.filter((d) => d >= 0), Infinity) : null;
    const review = daysUntil(p.next_review_on);
    const live = p.status === "activo";
    return [p.id, {
      noContract: live && active.length === 0,
      missing: [...missing],
      expiring: live && nextEnd !== null && Number.isFinite(nextEnd) && nextEnd <= 60 ? nextEnd : null,
      expired: live && ends.length > 0 && ends.every((d) => d < 0),
      overdue: live && ((review !== null && review < 0) || (p.last_assessed_on === null && (p.criticality ?? 0) >= 3)),
      inProgress: p.third_party_assessments.some((a) => a.status === "en_curso"),
    }];
  }));

  const estado = sp.estado ?? "activo";
  const term = normalize(sp.q);
  const visible = all.filter((p) => {
    const i = info.get(p.id)!;
    if (estado !== "todos" && p.status !== estado) return false;
    if (term && !normalize(`${p.code} ${p.name} ${p.tax_id ?? ""} ${p.service ?? ""}`).includes(term)) return false;
    if (sp.tipo && p.kind !== sp.tipo) return false;
    if (sp.criticidad === "sin" ? p.criticality !== null : sp.criticidad && String(p.criticality) !== sp.criticidad) return false;
    if (sp.riesgo === "sin" ? p.risk_level !== null : sp.riesgo && p.risk_level !== sp.riesgo) return false;
    if (sp.ver === "vencidas" && !i.overdue) return false;
    if (sp.ver === "contratos" && i.expiring === null && !i.expired) return false;
    if (sp.ver === "clausulas" && !i.missing.length && !i.noContract) return false;
    if (sp.ver === "criticos" && (p.criticality ?? 0) < 4) return false;
    return true;
  });
  const filtered = Boolean(term || sp.tipo || sp.criticidad || sp.riesgo || sp.ver || estado !== "activo");

  const live = all.filter((p) => p.status === "activo");
  const n = (f: (p: Party) => boolean) => live.filter(f).length;
  const k = {
    activos: live.length,
    criticos: n((p) => (p.criticality ?? 0) >= 4),
    vencidas: n((p) => info.get(p.id)!.overdue),
    contratos: n((p) => info.get(p.id)!.expiring !== null || info.get(p.id)!.expired),
    clausulas: n((p) => info.get(p.id)!.missing.length > 0 || info.get(p.id)!.noContract),
    altos: n((p) => p.risk_level === "alto" || p.risk_level === "critico"),
  };
  const kpi = (key: string, value: number, text: string, warn = false) => (
    <Link href={`/terceros?ver=${key}`} className={`kpi ${warn && value ? "warn" : ""}`} style={{ textDecoration: "none", color: "inherit" }}>
      <b>{value}</b><small>{text}</small>
    </Link>
  );

  return (
    <>
      <div className="head">
        <h1>Terceros</h1>
        <p className="lead">
          Proveedores, aliados y contratistas con acceso a la información: su criticidad, los contratos y sus cláusulas de seguridad,
          las evaluaciones de debida diligencia y el seguimiento de las brechas (ISO/IEC 27001:2022, controles 5.19 a 5.22).
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <div className="kpis">
        <Link href="/terceros" className="kpi" style={{ textDecoration: "none", color: "inherit" }}><b>{k.activos}</b><small>terceros activos</small></Link>
        {kpi("criticos", k.criticos, "de criticidad alta o muy alta")}
        {kpi("vencidas", k.vencidas, "con evaluación vencida o pendiente", true)}
        {kpi("contratos", k.contratos, "con contrato vencido o por vencer (60 días)", true)}
        {kpi("clausulas", k.clausulas, "sin contrato o sin cláusulas requeridas", true)}
        <Link href="/terceros?riesgo=alto" className={`kpi ${k.altos ? "warn" : ""}`} style={{ textDecoration: "none", color: "inherit" }}><b>{k.altos}</b><small>con riesgo alto o crítico</small></Link>
      </div>

      <section className="panel">
        <form method="get" className="row">
          {sp.ver && <input type="hidden" name="ver" value={sp.ver} />}
          <label style={{ flex: 1, minWidth: 200 }}>Buscar<input name="q" defaultValue={sp.q ?? ""} placeholder="Nombre, NIT, código o servicio" /></label>
          <label>Tipo
            <select name="tipo" defaultValue={sp.tipo ?? ""}>
              <option value="">Todos</option>
              {Object.entries(TP_KIND).map(([key, v]) => <option key={key} value={key}>{v}</option>)}
            </select>
          </label>
          <label>Criticidad
            <select name="criticidad" defaultValue={sp.criticidad ?? ""}>
              <option value="">Todas</option>
              {Object.entries(ASSET_CRITICALITY).map(([key, v]) => <option key={key} value={key}>{v}</option>)}
              <option value="sin">Sin calificar</option>
            </select>
          </label>
          <label>Riesgo
            <select name="riesgo" defaultValue={sp.riesgo ?? ""}>
              <option value="">Todos</option>
              {Object.entries(TP_RISK).map(([key, v]) => <option key={key} value={key}>{v}</option>)}
              <option value="sin">Sin evaluar</option>
            </select>
          </label>
          <label>Estado
            <select name="estado" defaultValue={estado}>
              {Object.entries(TP_STATUS).map(([key, v]) => <option key={key} value={key}>{v}</option>)}
              <option value="todos">Todos</option>
            </select>
          </label>
          <button type="submit">Filtrar</button>
          {filtered && <Link href="/terceros" className="small">Quitar filtros</Link>}
        </form>
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>Tercero</th><th>Tipo</th><th>Criticidad</th><th>Información</th><th>Riesgo</th><th>Cumplimiento</th><th>Próxima evaluación</th><th>Alertas</th><th>Responsable</th></tr>
            </thead>
            <tbody>
              {visible.slice(0, 1000).map((p) => {
                const i = info.get(p.id)!;
                const review = daysUntil(p.next_review_on);
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/terceros/${p.id}`}>{p.name}</Link>{" "}
                      <span className="mono muted small">{p.code}</span>
                      {p.tax_id && <div className="small muted">NIT {p.tax_id}</div>}
                    </td>
                    <td className="small">{label(TP_KIND, p.kind)}</td>
                    <td>{p.criticality ? <span className={`tag ${level5Tone(p.criticality)}`}>{label(ASSET_CRITICALITY, p.criticality)}</span> : <span className="small muted">—</span>}</td>
                    <td className="small">{label(TP_DATA_ACCESS, p.data_access)}</td>
                    <td>{p.risk_level ? <span className={`tag ${riskTone(p.risk_level)}`}>{label(TP_RISK, p.risk_level)}</span> : <span className="small muted">Sin evaluar</span>}</td>
                    <td>{p.compliance !== null ? `${Number(p.compliance).toLocaleString("es-CO")} %` : "—"}</td>
                    <td className="small">
                      {p.next_review_on ?? "—"}{review !== null && review < 0 && <span className="tag crit">Vencida</span>}
                    </td>
                    <td className="small">
                      {i.inProgress && <span className="tag">Evaluación en curso</span>}
                      {i.noContract && <span className="tag warn">Sin contrato</span>}
                      {i.expired && <span className="tag crit">Contrato vencido</span>}
                      {i.expiring !== null && <span className="tag warn">Vence en {i.expiring} d</span>}
                      {i.missing.length > 0 && <span className="tag warn">{i.missing.length} cláusula(s)</span>}
                    </td>
                    <td className="small">{(p.owner_id ? person.get(p.owner_id) : p.owner_text) || "—"}</td>
                  </tr>
                );
              })}
              {visible.length === 0 && <tr><td colSpan={9} className="muted">{all.length ? "Ningún tercero coincide con los filtros." : "Aún no hay terceros. Créalos uno a uno o cárgalos desde Excel."}</td></tr>}
            </tbody>
          </table>
          {visible.length > 1000 && <p className="small muted">Se muestran 1.000 de {visible.length}. Usa los filtros para acotar.</p>}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <a className="btn ghost" href="/terceros/exportar">Descargar Excel</a>
          <Link className="btn ghost" href="/terceros/preguntas">Banco de preguntas</Link>
        </div>
      </section>

      {canWrite && (
        <section className="panel">
          <details>
            <summary>Nuevo tercero</summary>
            <div style={{ marginTop: 10 }}><PartyForm /></div>
          </details>
        </section>
      )}
      {canWrite && (
        <section className="panel">
          <h2>Cargar desde Excel</h2>
          <PartyImport />
        </section>
      )}
    </>
  );
}
