import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import { SITE_URL } from "@/lib/env";
import { digest, mailConfigured, sendMail } from "@/lib/mailer";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || secret.length < 24 || !got) return false;
  const a = Buffer.from(got), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/cron/notificaciones — la llama la tarea diaria de GitHub Actions.
 * Envía un resumen por persona con sus notificaciones pendientes de correo.
 * Las notificaciones de la bandeja las genera la base (pg_cron).
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (!mailConfigured()) return NextResponse.json({ ok: true, enviados: 0, nota: "Correo no configurado" });
  const db = createAdminClient();
  const { data, error } = await db.from("notifications")
    .select("id, user_id, title, body, link, organization:organizations(name), profile:profiles(full_name, email, active)")
    .eq("email_status", "pendiente").order("created_at").limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  type Row = { id: string; user_id: string; title: string; body: string | null; link: string | null;
    organization: { name: string } | null; profile: { full_name: string; email: string; active: boolean } | null };
  const byUser = new Map<string, Row[]>();
  for (const r of (data ?? []) as unknown as Row[]) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  let sent = 0, failed = 0;
  for (const rows of byUser.values()) {
    const p = rows[0].profile;
    const ids = rows.map((r) => r.id);
    if (!p?.active || !p.email) {
      await db.from("notifications").update({ email_status: "no" }).in("id", ids);
      continue;
    }
    const mail = digest({ orgName: rows[0].organization?.name ?? "", name: p.full_name, siteUrl: SITE_URL, items: rows.slice(0, 40) });
    try {
      await sendMail({ to: p.email, toName: p.full_name, ...mail });
      await db.from("notifications").update({ email_status: "enviado", emailed_at: new Date().toISOString() }).in("id", ids);
      sent++;
    } catch {
      await db.from("notifications").update({ email_status: "error" }).in("id", ids);
      failed++;
    }
  }
  return NextResponse.json({ ok: true, enviados: sent, fallidos: failed });
}
