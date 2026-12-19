import type { Metadata } from "next";
import Link from "next/link";
import { requireContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import Flash from "@/components/flash";
import { markAllRead, openNotification } from "./actions";

export const metadata: Metadata = { title: "Notificaciones" };

type N = { id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; ver?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from("notifications").select("id, kind, title, body, link, created_at, read_at").order("created_at", { ascending: false }).limit(200);
  if (sp.ver !== "todas") q = q.is("read_at", null);
  const { data } = await q;
  const list = (data ?? []) as N[];
  return (
    <>
      <div className="head">
        <h1>Notificaciones</h1>
        <p className="lead">
          Avisos de tus actividades, hallazgos, documentos, políticas, terceros y auditorías. Se revisan cada día a las 6 a. m.
          {ctx.can("notifications.configure") && <> · <Link href="/admin/notificaciones">Configurar</Link></>}
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        <div className="row" style={{ marginBottom: 10 }}>
          <Link href="/notificaciones" className={sp.ver !== "todas" ? "btn" : "btn ghost"}>Sin leer</Link>
          <Link href="/notificaciones?ver=todas" className={sp.ver === "todas" ? "btn" : "btn ghost"}>Todas</Link>
          {list.some((n) => !n.read_at) && <form action={markAllRead}><button type="submit" className="ghost">Marcar todas como leídas</button></form>}
        </div>
        {list.length === 0 ? <p className="muted">{sp.ver === "todas" ? "No tienes notificaciones." : "No tienes notificaciones sin leer."}</p> : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {list.map((n) => (
              <li key={n.id} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
                <form action={openNotification} className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="link" value={n.link ?? "/notificaciones"} />
                  <div>
                    <button type="submit" className="link" style={{ fontWeight: n.read_at ? 400 : 600, textAlign: "left" }}>{n.title}</button>
                    {n.body && <div className="small muted">{n.body}</div>}
                  </div>
                  <span className="small muted">{n.created_at.slice(0, 10)}</span>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
