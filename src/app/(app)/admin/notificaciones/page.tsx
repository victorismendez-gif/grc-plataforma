import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { mailConfigured } from "@/lib/mailer";
import { NOTIFICATION_KINDS } from "@/lib/notification-kinds";
import Flash from "@/components/flash";
import { runNow, saveSettings } from "./actions";

export const metadata: Metadata = { title: "Notificaciones" };

export default async function NotificationSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requirePermission("notifications.configure");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: s } = await supabase.from("notification_settings").select("enabled, email_enabled, days_before, kinds").maybeSingle();
  const settings = s ?? { enabled: true, email_enabled: false, days_before: 7, kinds: Object.keys(NOTIFICATION_KINDS) };
  const kinds = new Set(settings.kinds as string[]);
  const mail = mailConfigured();
  return (
    <>
      <div className="head">
        <h1>Notificaciones</h1>
        <p className="lead">
          Cada día a las 6:05 a. m. (hora de Colombia) la plataforma revisa vencimientos y tareas pendientes y deja un aviso en la
          bandeja de cada persona (campana arriba a la derecha). Cada aviso se genera una sola vez.
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        <form action={saveSettings} className="stack">
          <label className="check"><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Generar notificaciones</label>
          <label style={{ maxWidth: 280 }}>Avisar con anticipación de (días)
            <input type="number" name="days_before" min={1} max={60} defaultValue={settings.days_before} />
          </label>
          <fieldset className="checks">
            <legend>Qué se notifica</legend>
            {Object.entries(NOTIFICATION_KINDS).map(([k, v]) => (
              <label key={k} className="check"><input type="checkbox" name="kinds" value={k} defaultChecked={kinds.has(k)} /> {v}</label>
            ))}
          </fieldset>
          <label className="check"><input type="checkbox" name="email_enabled" defaultChecked={settings.email_enabled} /> Enviar además un resumen diario por correo</label>
          <p className={`small ${mail ? "" : "muted"}`}>
            {mail
              ? "El correo está configurado (Brevo). El resumen sale cada mañana con la tarea programada."
              : "El correo aún no está configurado: los avisos quedan solo en la bandeja. Para activarlo se necesitan, en Netlify, BREVO_API_KEY, MAIL_FROM y CRON_SECRET, y en GitHub el secreto CRON_SECRET."}
          </p>
          <div><button type="submit">Guardar</button></div>
        </form>
      </section>
      <section className="panel row">
        <form action={runNow}><button type="submit" className="ghost">Revisar ahora</button></form>
        <span className="small muted">Genera ya los avisos pendientes sin esperar a la tarea diaria.</span>
      </section>
    </>
  );
}
