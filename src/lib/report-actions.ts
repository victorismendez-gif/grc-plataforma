import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";

export type ActionRow = {
  plan_code: string; plan_title: string; origin: string; plan_id: string; id: string; title: string; owner: string | null;
  priority: string; status: string; start_on: string | null; due_on: string | null; progress: number; completed_on: string | null;
  overdue: boolean;
};

/** Actividades de todos los planes con su plan, origen y responsable. */
export async function loadActionRows(filter: { origen?: string; estado?: string }): Promise<ActionRow[]> {
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("actions")
      .select("id, title, owner_id, owner_text, priority, status, start_on, due_on, progress, completed_on, plan:action_plans(id, code, title, origin)")
      .order("due_on", { ascending: true, nullsFirst: false }).limit(10000),
    getPeople(),
  ]);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const today = new Date().toISOString().slice(0, 10);
  type Raw = {
    id: string; title: string; owner_id: string | null; owner_text: string | null; priority: string; status: string; start_on: string | null;
    due_on: string | null; progress: number; completed_on: string | null; plan: { id: string; code: string; title: string; origin: string } | null;
  };
  return ((data ?? []) as unknown as Raw[])
    .filter((a) => a.plan)
    .map((a) => ({
      plan_code: a.plan!.code, plan_title: a.plan!.title, origin: a.plan!.origin, plan_id: a.plan!.id, id: a.id, title: a.title,
      owner: (a.owner_id ? person.get(a.owner_id) : a.owner_text) ?? null, priority: a.priority, status: a.status,
      start_on: a.start_on, due_on: a.due_on, progress: a.progress, completed_on: a.completed_on,
      overdue: (a.status === "pendiente" || a.status === "en_curso") && a.due_on !== null && a.due_on < today,
    }))
    .filter((a) => (!filter.origen || a.origin === filter.origen)
      && (!filter.estado || (filter.estado === "abiertas" ? a.status === "pendiente" || a.status === "en_curso"
        : filter.estado === "vencidas" ? a.overdue : a.status === filter.estado)));
}
