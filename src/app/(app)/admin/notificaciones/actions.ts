"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail } from "@/lib/forms";
import { optInt } from "@/lib/forms-parse";
import { NOTIFICATION_KINDS } from "@/lib/notification-kinds";

const PATH = "/admin/notificaciones";

export async function saveSettings(formData: FormData) {
  const ctx = await requirePermission("notifications.configure");
  const kinds = formData.getAll("kinds").map(String).filter((k) => k in NOTIFICATION_KINDS);
  const supabase = await createClient();
  const { error } = await supabase.from("notification_settings").upsert({
    organization_id: ctx.organization.id,
    enabled: formData.get("enabled") === "on",
    email_enabled: formData.get("email_enabled") === "on",
    days_before: optInt(formData, "days_before", 1, 60) ?? 7,
    kinds,
  }, { onConflict: "organization_id" });
  if (error) fail(PATH, dbMessage(error, "No se pudo guardar la configuración."));
  done(PATH, "Configuración guardada.");
}

export async function runNow() {
  await requirePermission("notifications.configure");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("notifications_run");
  if (error) fail(PATH, dbMessage(error, "No se pudieron generar las notificaciones."));
  revalidatePath("/", "layout");
  done(PATH, Number(data) ? `${data} notificación(es) nuevas.` : "No hay notificaciones nuevas.");
}
