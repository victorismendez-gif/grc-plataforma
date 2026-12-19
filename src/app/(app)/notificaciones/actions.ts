"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { safeNext } from "@/lib/env";

export async function markAllRead() {
  await requireContext();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("notifications_mark_read", { p_ids: null });
  if (error) fail("/notificaciones", dbMessage(error, "No se pudieron marcar."));
  revalidatePath("/", "layout");
  done("/notificaciones", `${data ?? 0} marcada(s) como leídas.`);
}

/** Marca una como leída y abre su enlace. */
export async function openNotification(formData: FormData) {
  await requireContext();
  const id = str(formData, "id");
  const link = safeNext(str(formData, "link"), "/notificaciones");
  if (/^[0-9a-f-]{36}$/.test(id)) {
    const supabase = await createClient();
    await supabase.rpc("notifications_mark_read", { p_ids: [id] });
  }
  revalidatePath("/", "layout");
  redirect(link);
}
