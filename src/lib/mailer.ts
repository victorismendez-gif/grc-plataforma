// Envío de correo con la API de Brevo (plan gratuito: 300 correos al día).
// Variables: BREVO_API_KEY y MAIL_FROM («Nombre <correo@dominio>» o solo el correo).
export type Mail = { to: string; toName?: string; subject: string; html: string; text: string };

export function mailConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim() && process.env.MAIL_FROM?.trim());
}

export function parseFrom(raw: string): { name?: string; email: string } {
  const m = raw.trim().match(/^(.*)<([^>]+)>$/);
  return m ? { name: m[1].trim().replace(/^"|"$/g, "") || undefined, email: m[2].trim() } : { email: raw.trim() };
}

export async function sendMail(mail: Mail): Promise<void> {
  const key = process.env.BREVO_API_KEY?.trim();
  const from = process.env.MAIL_FROM?.trim();
  if (!key || !from) throw new Error("Correo no configurado (BREVO_API_KEY y MAIL_FROM)");
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      sender: parseFrom(from),
      to: [{ email: mail.to, ...(mail.toName ? { name: mail.toName } : {}) }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
  });
  if (!res.ok) throw new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Resumen diario con las notificaciones pendientes de una persona. */
export function digest(input: {
  orgName: string; name: string; siteUrl: string;
  items: { title: string; body: string | null; link: string | null }[];
}): { subject: string; html: string; text: string } {
  const n = input.items.length;
  const subject = `${input.orgName}: tienes ${n} pendiente${n === 1 ? "" : "s"} en la plataforma GRC`;
  const li = input.items.map((i) => {
    const href = i.link ? `${input.siteUrl}${i.link}` : input.siteUrl;
    return `<li style="margin:0 0 8px"><a href="${esc(href)}">${esc(i.title)}</a>${i.body ? `<br><span style="color:#666">${esc(i.body)}</span>` : ""}</li>`;
  }).join("");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">
<p>Hola, ${esc(input.name || "")}:</p>
<p>Estos son tus pendientes en la plataforma GRC de ${esc(input.orgName)}:</p>
<ul style="padding-left:18px">${li}</ul>
<p><a href="${esc(input.siteUrl)}/notificaciones">Ver todas las notificaciones</a></p>
<p style="color:#888;font-size:12px">Correo automático. Ingresa con tu usuario y doble factor para ver el detalle.</p></div>`;
  const text = [`Hola, ${input.name}:`, "", `Tus pendientes en la plataforma GRC de ${input.orgName}:`, "",
    ...input.items.map((i) => `- ${i.title}${i.body ? ` (${i.body})` : ""}${i.link ? `\n  ${input.siteUrl}${i.link}` : ""}`), "",
    `${input.siteUrl}/notificaciones`].join("\n");
  return { subject, html, text };
}
