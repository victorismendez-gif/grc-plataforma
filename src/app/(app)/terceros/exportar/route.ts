import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { buildTpWorkbook, missingClauses, requiredClauses, type TpSheetRow } from "@/lib/third-party";
import { buildXlsx } from "@/lib/xlsx-writer";

type Row = {
  code: string; name: string; tax_id: string | null; kind: string; service: string | null; category: string | null;
  criticality: number | null; data_access: string; access_type: string; status: string; owner_id: string | null; owner_text: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; country: string | null;
  risk_level: string | null; compliance: number | null; next_review_on: string | null;
  process: { name: string } | null;
  third_party_contracts: { number: string | null; object: string; start_on: string | null; end_on: string | null; clauses: Record<string, unknown>; active: boolean }[];
};

/** GET /terceros/exportar → registro de terceros (también sirve de plantilla de carga). */
export async function GET() {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("third_parties.read")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("third_parties")
      .select("code, name, tax_id, kind, service, category, criticality, data_access, access_type, status, owner_id, owner_text, contact_name, contact_email, contact_phone, country, risk_level, compliance, next_review_on, process:processes(name), third_party_contracts(number, object, start_on, end_on, clauses, active)")
      .order("code").limit(5000),
    getPeople(),
  ]);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const rows: TpSheetRow[] = [];
  for (const p of (data ?? []) as unknown as Row[]) {
    const required = requiredClauses(p.data_access, p.criticality);
    const base = {
      code: p.code, name: p.name, tax_id: p.tax_id, kind: p.kind, service: p.service, category: p.category, criticality: p.criticality,
      data_access: p.data_access, access_type: p.access_type, status: p.status,
      owner: p.owner_id ? person.get(p.owner_id) ?? null : p.owner_text, process: p.process?.name ?? null,
      contact_name: p.contact_name, contact_email: p.contact_email, contact_phone: p.contact_phone, country: p.country,
      risk_level: p.risk_level, compliance: p.compliance === null ? null : Number(p.compliance), next_review_on: p.next_review_on,
    };
    const contracts = p.third_party_contracts.filter((c) => c.active);
    if (!contracts.length) rows.push({ ...base, contract_number: null, contract_object: null, start_on: null, end_on: null, missing: [] });
    for (const c of contracts) {
      rows.push({ ...base, contract_number: c.number, contract_object: c.object, start_on: c.start_on, end_on: c.end_on, missing: missingClauses(c.clauses, required) });
    }
  }
  await supabase.rpc("log_event", { p_action: "EXPORT", p_detail: { objeto: "terceros", filas: rows.length } });
  const bytes = buildXlsx(buildTpWorkbook({
    orgName: state.ctx.organization.name, brandColor: state.ctx.organization.brand_color ?? undefined, rows,
  }));
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="registro-terceros-${date}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
