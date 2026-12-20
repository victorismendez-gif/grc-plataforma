import Link from "next/link";
import { requireContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMethodology } from "@/lib/risk-data";
import { label, PLAN_ORIGIN } from "@/lib/labels";
import { complianceTone, daysLeft, pct, pendingCount, type Pending, type Summary } from "@/lib/dashboard";
import HeatMap from "@/components/heat-map";
import type { ContinuitySummary } from "@/lib/continuity";

function Kpi({ href, value, text, tone }: { href?: string; value: string | number; text: string; tone?: string }) {
  const body = <><b>{value}</b><small>{text}</small></>;
  return href
    ? <Link href={href} className={`kpi ${tone ?? ""}`} style={{ textDecoration: "none", color: "inherit" }}>{body}</Link>
    : <div className={`kpi ${tone ?? ""}`}>{body}</div>;
}

function Due({ date }: { date: string | null }) {
  const d = daysLeft(date);
  if (d === null) return null;
  return <span className={`tag ${d < 0 ? "crit" : d <= 7 ? "warn" : ""}`}>{d < 0 ? `vencida hace ${-d} d` : d === 0 ? "vence hoy" : `${d} d`}</span>;
}

export default async function HomePage() {
  const ctx = await requireContext();
  const supabase = await createClient();
  const [{ data: s }, { data: p }, risks, { data: cs }] = await Promise.all([
    supabase.rpc("dashboard_summary"),
    supabase.rpc("my_pending"),
    ctx.can("risks.read")
      ? Promise.all([getMethodology(), supabase.from("risk_entries").select("residual_probability, residual_impact").eq("active", true).limit(5000)])
      : Promise.resolve(null),
    ctx.can("continuity.read") ? supabase.rpc("continuity_summary") : Promise.resolve({ data: null }),
  ]);
  const cont = cs as ContinuitySummary | null;
  const sum = (s ?? {}) as Summary;
  const mine = (p ?? {}) as Pending;
  const total = pendingCount(mine);
  const r = sum.riesgos, c = sum.controles, a = sum.acciones, d = sum.documentos, t = sum.terceros, au = sum.auditorias, h = sum.hallazgos;
  const execPct = au ? pct(au.cerradas, au.programadas) : null;
  const ctrlPct = c ? pct(c.implementados, c.total) : null;

  return (
    <>
      <div className="head">
        <h1>Hola, {ctx.fullName}</h1>
        <p className="lead">Estado del sistema de gestión de {ctx.organization.name} y lo que tienes por hacer.</p>
      </div>

      <section className="panel">
        <h2>Mis pendientes {total > 0 && <span className="tag warn">{total}</span>}</h2>
        {total === 0 ? <p className="muted small">No tienes pendientes. ¡Al día!</p> : (
          <div className="grid2">
            {!!mine.acciones?.length && (
              <div>
                <h3>Actividades asignadas</h3>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {mine.acciones.map((x) => (
                    <li key={x.id}><Link href={`/plan/${x.plan_id}`}>{x.titulo}</Link> <Due date={x.vence} /> <span className="muted">{x.avance} %</span></li>
                  ))}
                </ul>
              </div>
            )}
            {!!mine.hallazgos?.length && (
              <div>
                <h3>Hallazgos a tu cargo</h3>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {mine.hallazgos.map((x) => <li key={x.id}><Link href={`/hallazgos/${x.id}`}>{x.codigo}</Link> {x.titulo} <Due date={x.vence} /></li>)}
                </ul>
              </div>
            )}
            {!!mine.por_verificar?.length && (
              <div>
                <h3>Eficacia por verificar</h3>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {mine.por_verificar.map((x) => <li key={x.id}><Link href={`/hallazgos/${x.id}#cierre`}>{x.codigo}</Link> {x.titulo}</li>)}
                </ul>
              </div>
            )}
            {!!mine.documentos?.length && (
              <div>
                <h3>Documentos por revisar o aprobar</h3>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {mine.documentos.map((x, k) => <li key={`${x.id}-${k}`}><Link href={`/documentos/${x.id}`}>{x.codigo}</Link> {x.titulo} <span className="tag">{x.estado.replace("_", " ")}</span></li>)}
                </ul>
              </div>
            )}
            {!!mine.politicas?.length && (
              <div>
                <h3>Políticas por leer y aceptar</h3>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {mine.politicas.map((x) => <li key={x.id}><Link href="/politicas">{x.codigo}</Link> {x.titulo}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {(h || au) && (
        <section className="panel">
          <h2>Auditoría y mejora</h2>
          <div className="kpis">
            {au && <Kpi href="/auditorias" value={execPct === null ? "—" : `${execPct} %`} text={`programa ${au.anio}: ${au.cerradas} de ${au.programadas} auditorías`} tone={au.atrasadas ? "warn" : undefined} />}
            {h && <Kpi href="/hallazgos?tipo=nc_mayor" value={h.nc_mayor} text="NC mayores abiertas" tone={h.nc_mayor ? "warn" : undefined} />}
            {h && <Kpi href="/hallazgos?tipo=nc_menor" value={h.nc_menor} text="NC menores abiertas" />}
            {h && <Kpi href="/hallazgos?estado=por_verificar" value={h.por_verificar} text="por verificar eficacia" />}
            {h && <Kpi href="/hallazgos?ver=vencidos" value={h.vencidos} text="hallazgos vencidos" tone={h.vencidos ? "warn" : undefined} />}
          </div>
        </section>
      )}

      {(r || c) && (
        <div className="grid2">
          {r && risks && (
            <section className="panel">
              <h2>Riesgo residual</h2>
              <HeatMap m={risks[0]} points={(risks[1].data ?? []).map((e) => ({ p: e.residual_probability as number | null, i: e.residual_impact as number | null }))}
                hrefFor={(pp, ii) => `/riesgos?p=${pp}&i=${ii}#registro`} />
              <div className="kpis" style={{ marginTop: 10 }}>
                <Kpi href="/riesgos" value={r.valorados} text={`escenarios valorados de ${r.total}`} />
                <Kpi href="/riesgos?estado=fuera#registro" value={r.fuera_tolerancia} text="fuera de tolerancia" tone={r.fuera_tolerancia ? "warn" : undefined} />
                <Kpi href="/riesgos?estado=sin_tratamiento#registro" value={r.sin_tratamiento} text="fuera de tolerancia sin tratamiento" tone={r.sin_tratamiento ? "warn" : undefined} />
              </div>
            </section>
          )}
          <section className="panel">
            <h2>Cumplimiento</h2>
            <div className="kpis">
              {sum.gap && <Kpi href="/gap" value={sum.gap.cumplimiento === null ? "—" : `${sum.gap.cumplimiento} %`} text={`cumplimiento GAP ${sum.gap.codigo}${sum.gap.sin_calificar ? ` · ${sum.gap.sin_calificar} sin calificar` : ""}`} tone={complianceTone(sum.gap.cumplimiento)} />}
              {c && <Kpi href="/controles" value={ctrlPct === null ? "—" : `${ctrlPct} %`} text={`controles implementados (${c.implementados} de ${c.total})`} tone={complianceTone(ctrlPct)} />}
              {c && c.sin_evaluar > 0 && <Kpi href="/controles" value={c.sin_evaluar} text="controles implementados sin evaluar eficacia" />}
              {d && <Kpi href="/documentos" value={d.revision_vencida} text={`documentos con revisión vencida (de ${d.vigentes})`} tone={d.revision_vencida ? "warn" : undefined} />}
              {d && <Kpi href="/documentos" value={d.en_flujo} text="versiones en revisión o aprobación" />}
            </div>
          </section>
        </div>
      )}

      {(a || t) && (
        <div className="grid2">
          {a && (
            <section className="panel">
              <h2>Planes de acción</h2>
              <div className="kpis">
                <Kpi href="/plan" value={a.abiertas} text="actividades abiertas" />
                <Kpi href="/plan" value={a.vencidas} text="vencidas" tone={a.vencidas ? "warn" : undefined} />
                <Kpi href="/plan" value={a.por_vencer} text="vencen en 30 días" />
                <Kpi value={a.avance === null ? "—" : `${a.avance} %`} text="avance promedio" />
              </div>
              {Object.keys(a.por_origen).length > 0 && (
                <p className="small muted">Abiertas por origen: {Object.entries(a.por_origen).map(([k, v]) => `${label(PLAN_ORIGIN, k)} ${v}`).join(" · ")}</p>
              )}
            </section>
          )}
          {t && (
            <section className="panel">
              <h2>Terceros</h2>
              <div className="kpis">
                <Kpi href="/terceros" value={t.activos} text={`terceros activos (${t.criticos} críticos)`} />
                <Kpi href="/terceros?ver=vencidas" value={t.evaluacion_vencida} text="evaluación vencida o pendiente" tone={t.evaluacion_vencida ? "warn" : undefined} />
                <Kpi href="/terceros?riesgo=alto" value={t.riesgo_alto} text="riesgo alto o crítico" tone={t.riesgo_alto ? "warn" : undefined} />
                <Kpi href="/terceros?ver=contratos" value={t.contratos_por_vencer} text="contratos vencen en 60 días" />
              </div>
            </section>
          )}
        </div>
      )}

      {cont && (
        <section className="panel">
          <h2>Continuidad del negocio</h2>
          <div className="kpis">
            {cont.bia
              ? <Kpi href={`/continuidad/bia/${cont.bia.id}`} value={`${cont.procesos_validados}/${cont.procesos_bia}`}
                  text={`procesos del BIA validados (${cont.bia.codigo}${cont.bia.estado === "aprobado" ? ", vigente" : ", en borrador"})`}
                  tone={cont.bia.estado !== "aprobado" || cont.bia.revision_vencida ? "warn" : undefined} />
              : <Kpi href="/continuidad/bia" value="—" text="sin BIA: define los procesos críticos" tone="warn" />}
            <Kpi href="/continuidad" value={cont.criticos_sin_plan} text={`de ${cont.criticos} procesos críticos sin plan aprobado`} tone={cont.criticos_sin_plan ? "warn" : undefined} />
            <Kpi href="/continuidad/planes" value={`${cont.planes_aprobados}/${cont.planes}`} text="planes de continuidad aprobados" tone={cont.planes_revision_vencida ? "warn" : undefined} />
            <Kpi href="/continuidad/pruebas" value={`${cont.pruebas_ejecutadas_anio}/${cont.pruebas_anio}`} text="pruebas ejecutadas este año" tone={cont.pruebas_atrasadas ? "warn" : undefined} />
            <Kpi href="/continuidad/planes" value={cont.planes_sin_prueba_12m} text="planes sin probar en 12 meses" tone={cont.planes_sin_prueba_12m ? "warn" : undefined} />
            {cont.brechas_dependencias > 0 && <Kpi href="/continuidad" value={cont.brechas_dependencias} text="brechas en dependencias del BIA" tone="warn" />}
            {(cont.pruebas_fallidas_12m + cont.rto_incumplido_12m) > 0 && <Kpi href="/continuidad/pruebas" value={cont.pruebas_fallidas_12m + cont.rto_incumplido_12m} text="pruebas fallidas o con RTO incumplido" tone="warn" />}
          </div>
        </section>
      )}

      {ctx.can("reports.read") && (
        <section className="panel row">
          <Link className="btn ghost" href="/reportes">Reportes</Link>
          <span className="small muted">Revisión por la dirección, declaración de aplicabilidad y estado de las acciones, en PDF y Excel.</span>
        </section>
      )}
      {ctx.can("assets.self") && !ctx.can("assets.write") && (
        <section className="panel">
          <h2>Mis equipos</h2>
          <p className="small">Revisa los equipos que tienes asignados y mantén sus datos al día. <a href="/mis-equipos">Ir a Mis equipos →</a></p>
        </section>
      )}
    </>
  );
}
