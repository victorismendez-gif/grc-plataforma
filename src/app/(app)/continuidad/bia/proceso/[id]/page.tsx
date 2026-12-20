import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCatalog, getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import {
  BIA_ENTRY_STATUS, BIA_STATUS, DEPENDENCY_KIND, HOUR_OPTIONS, hoursLabel, IMPACT_SCALE, IMPACTS, statusTone, TIER, tierOf, tierTone,
} from "@/lib/continuity";
import ComboField from "@/components/combo-field";
import Flash from "@/components/flash";
import ContinuitySubnav from "../../../subnav";
import { addDependency, removeDependency, saveBiaProcess, validateBiaProcess } from "../../../actions";

export const metadata: Metadata = { title: "BIA del proceso" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Dep = {
  id: string; kind: string; name: string | null; required_rto_hours: number | null; notes: string | null;
  process: { name: string } | null; asset_type: { label: string } | null; asset: { code: string; name: string } | null;
  third_party: { id: string; name: string } | null;
};

function HoursSelect({ name, value, label: text, allowZero }: { name: string; value: number | null; label: string; allowZero?: boolean }) {
  const opts = HOUR_OPTIONS.filter((o) => allowZero || o.value > 0);
  const known = value === null || opts.some((o) => o.value === Number(value));
  return (
    <label>{text}
      <select name={name} defaultValue={value === null ? "" : String(Number(value))}>
        <option value="">Sin definir</option>
        {!known && <option value={String(Number(value))}>{hoursLabel(value)}</option>}
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export default async function BiaProcessPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("continuity.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: e } = await supabase.from("bia_processes")
    .select("*, process:processes(id, name, code, criticality), analysis:bia_analyses(id, code, title, status)").eq("id", id).maybeSingle();
  if (!e) notFound();
  const analysis = e.analysis as { id: string; code: string; title: string; status: string };
  const process = e.process as { id: string; name: string; code: string | null; criticality: number | null };
  const [{ data: depsData }, { data: gaps }, { data: procs }, { data: tps }, { data: assets }, types, people, { data: plans }] = await Promise.all([
    supabase.from("bia_dependencies")
      .select("id, kind, name, required_rto_hours, notes, process:processes(name), asset_type:catalog_items(label), asset:assets(code, name), third_party:third_parties(id, name)")
      .eq("entry_id", id).order("created_at"),
    supabase.from("bia_dependency_gaps").select("dependency_id, gap, dependency_rto_hours").eq("entry_id", id),
    supabase.from("processes").select("id, name").eq("active", true).neq("id", process.id).order("name").limit(2000),
    ctx.can("third_parties.read") ? supabase.from("third_parties").select("id, name").neq("status", "terminado").order("name").limit(2000) : Promise.resolve({ data: [] }),
    ctx.can("assets.read") ? supabase.from("assets").select("id, code, name").order("code").limit(3000) : Promise.resolve({ data: [] }),
    getCatalog("asset_type"),
    getPeople(),
    supabase.from("continuity_plan_processes").select("plan:continuity_plans(id, code, title, status)").eq("process_id", process.id),
  ]);
  const deps = (depsData ?? []) as unknown as Dep[];
  const gapBy = new Map(((gaps ?? []) as { dependency_id: string; gap: string | null; dependency_rto_hours: number | null }[]).map((g) => [g.dependency_id, g]));
  const canWrite = ctx.can("continuity.write") && analysis.status !== "obsoleto";
  const owner = e.owner_id ? people.find((p) => p.id === e.owner_id)?.label ?? "" : e.owner_text ?? "";
  const tier = tierOf(e.rto_hours === null ? null : Number(e.rto_hours));
  const planList = ((plans ?? []) as unknown as { plan: { id: string; code: string; title: string; status: string } | null }[]).map((x) => x.plan).filter(Boolean) as { id: string; code: string; title: string; status: string }[];
  const depName = (d: Dep) => d.process?.name ?? d.asset_type?.label ?? (d.asset ? `${d.asset.code} · ${d.asset.name}` : null) ?? d.third_party?.name ?? d.name ?? "—";

  return (
    <>
      <div className="head">
        <p className="small"><Link href={`/continuidad/bia/${analysis.id}`}>← {analysis.code} · {analysis.title}</Link> <span className={`tag ${statusTone(analysis.status)}`}>{label(BIA_STATUS, analysis.status)}</span></p>
        <h1>{process.name}</h1>
        <p className="lead">
          <span className={`tag ${statusTone(e.status)}`}>{label(BIA_ENTRY_STATUS, e.status)}</span>{" "}
          {tier && <span className={`tag ${tierTone(tier)}`}>{label(TIER, tier)}</span>}{" "}
          {process.criticality && <>· criticidad del proceso {process.criticality} </>}
          · <Link href={`/procesos/${process.id}`}>ficha del proceso</Link>
          {planList.length > 0 && <> · planes: {planList.map((p) => <Link key={p.id} href={`/continuidad/planes/${p.id}`} style={{ marginRight: 6 }}>{p.code}</Link>)}</>}
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/bia" />
      <Flash error={sp.error} ok={sp.ok} />

      <form action={saveBiaProcess} className="stack">
        <input type="hidden" name="id" value={e.id} />
        <fieldset disabled={!canWrite} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
          <section className="panel stack">
            <h2>Actividades críticas</h2>
            <label>Qué actividades del proceso no pueden detenerse y qué productos o servicios entregan
              <textarea name="critical_activities" defaultValue={e.critical_activities ?? ""} rows={3} maxLength={4000} />
            </label>
            <div className="row">
              <ComboField name="owner" label="Responsable de diligenciar" options={people} value={owner} placeholder="Dueño del proceso" />
              <label>Periodos pico<input name="peak_periods" defaultValue={e.peak_periods ?? ""} maxLength={1000} placeholder="Cierre de mes, temporada…" /></label>
              <label>Personal mínimo<input type="number" name="min_staff" min={0} defaultValue={e.min_staff ?? ""} style={{ width: 110 }} /></label>
            </div>
          </section>

          <section className="panel stack">
            <h2>Impacto de la interrupción</h2>
            <p className="small muted">Califica el peor impacto si el proceso se detiene hasta el tiempo máximo tolerable (MTPD).</p>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Categoría</th>{Object.entries(IMPACT_SCALE).map(([k, v]) => <th key={k} className="small" style={{ textAlign: "center" }}>{k} · {v}</th>)}</tr></thead>
                <tbody>
                  {IMPACTS.map((i) => (
                    <tr key={i.key}>
                      <td><b>{i.label}</b><div className="small muted">{i.hint}</div></td>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <td key={n} style={{ textAlign: "center" }}>
                          <input type="radio" name={i.key} value={n} defaultChecked={Number(e[i.key]) === n} aria-label={`${i.label} ${n}`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label>Descripción de los impactos (cifras, obligaciones, clientes afectados)
              <textarea name="impact_notes" defaultValue={e.impact_notes ?? ""} rows={2} maxLength={4000} />
            </label>
          </section>

          <section className="panel stack">
            <h2>Tiempos de recuperación</h2>
            <div className="row">
              <HoursSelect name="mtpd_hours" label="MTPD · tiempo máximo tolerable" value={e.mtpd_hours} />
              <HoursSelect name="rto_hours" label="RTO · objetivo de recuperación" value={e.rto_hours} />
              <HoursSelect name="rpo_hours" label="RPO · pérdida de datos aceptable" value={e.rpo_hours} allowZero />
            </div>
            <p className="small muted">El RTO debe ser menor o igual al MTPD. El RPO indica cada cuánto deben respaldarse los datos del proceso.</p>
            <label>Nivel mínimo de servicio (MBCO) durante la contingencia
              <textarea name="mbco" defaultValue={e.mbco ?? ""} rows={2} maxLength={2000} placeholder="Ej.: atender el 60 % de las transacciones; solo pagos urgentes" />
            </label>
            <label>Alternativa manual o provisional
              <textarea name="workaround" defaultValue={e.workaround ?? ""} rows={2} maxLength={4000} />
            </label>
          </section>
          {canWrite && <div><button type="submit">Guardar análisis</button></div>}
        </fieldset>
      </form>

      {ctx.can("continuity.approve") && e.status === "diligenciado" && (
        <section className="panel row">
          <form action={validateBiaProcess}><input type="hidden" name="id" value={e.id} /><button type="submit">Validar este análisis</button></form>
          <span className="small muted">Confirma que los impactos y tiempos son coherentes. Cualquier cambio posterior quita la validación.</span>
        </section>
      )}
      {e.validated_at && <p className="small muted">Validado el {String(e.validated_at).slice(0, 10)} por {people.find((p) => p.id === e.validated_by)?.label ?? "—"}.</p>}

      <section className="panel" id="dependencias">
        <h2>Dependencias</h2>
        <p className="small muted">Procesos, sistemas, activos, proveedores y personas sin los cuales el proceso no se recupera. Se comparan con el RTO del proceso.</p>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Tipo</th><th>Depende de</th><th>RTO requerido</th><th>Verificación</th><th>Notas</th>{canWrite && <th />}</tr></thead>
            <tbody>
              {deps.map((d) => {
                const g = gapBy.get(d.id);
                return (
                  <tr key={d.id}>
                    <td className="small">{label(DEPENDENCY_KIND, d.kind)}</td>
                    <td className="small">{d.third_party ? <Link href={`/terceros/${d.third_party.id}`}>{depName(d)}</Link> : depName(d)}</td>
                    <td className="small">{hoursLabel(d.required_rto_hours ?? e.rto_hours)}</td>
                    <td className="small">
                      {g?.gap ? <span className="tag warn">{g.gap}{g.dependency_rto_hours ? ` (${hoursLabel(g.dependency_rto_hours)})` : ""}</span>
                        : d.kind === "proceso" || d.kind === "tercero" ? <span className="tag good">Sin brecha</span> : <span className="muted">—</span>}
                    </td>
                    <td className="small">{d.notes ?? ""}</td>
                    {canWrite && (
                      <td>
                        <form action={removeDependency}>
                          <input type="hidden" name="entry_id" value={e.id} />
                          <input type="hidden" name="id" value={d.id} />
                          <button type="submit" className="link small">✕</button>
                        </form>
                      </td>
                    )}
                  </tr>
                );
              })}
              {deps.length === 0 && <tr><td colSpan={6} className="muted">Sin dependencias registradas.</td></tr>}
            </tbody>
          </table>
        </div>
        {canWrite && (
          <details style={{ marginTop: 10 }}>
            <summary>Agregar dependencia</summary>
            <form action={addDependency} className="stack" style={{ marginTop: 8 }}>
              <input type="hidden" name="entry_id" value={e.id} />
              <div className="row">
                <label>Tipo
                  <select name="kind" defaultValue="proceso">
                    {Object.entries(DEPENDENCY_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label>Proceso
                  <select name="ref_proceso" defaultValue="" style={{ maxWidth: 260 }}>
                    <option value="">—</option>
                    {((procs ?? []) as { id: string; name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label>Tipo de activo
                  <select name="ref_tipo_activo" defaultValue="">
                    <option value="">—</option>
                    {types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                {((assets ?? []) as unknown[]).length > 0 && (
                  <label>Activo
                    <select name="ref_activo" defaultValue="" style={{ maxWidth: 240 }}>
                      <option value="">—</option>
                      {((assets ?? []) as { id: string; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                    </select>
                  </label>
                )}
                {((tps ?? []) as unknown[]).length > 0 && (
                  <label>Tercero
                    <select name="ref_tercero" defaultValue="" style={{ maxWidth: 240 }}>
                      <option value="">—</option>
                      {((tps ?? []) as { id: string; name: string }[]).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="row">
                <label>Nombre (personal clave u otro recurso)<input name="name" maxLength={200} /></label>
                <label>RTO requerido (horas; vacío = RTO del proceso)<input name="required_rto_hours" inputMode="decimal" style={{ width: 120 }} /></label>
                <label style={{ flex: 1 }}>Notas<input name="notes" maxLength={1000} /></label>
              </div>
              <p className="small muted">Usa solo el campo que corresponde al tipo elegido.</p>
              <div><button type="submit" className="ghost">Agregar</button></div>
            </form>
          </details>
        )}
      </section>
    </>
  );
}
