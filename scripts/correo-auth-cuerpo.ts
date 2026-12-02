/**
 * Parte pura de scripts/correo-auth.ts: arma lo que se le manda a la API de administración de Supabase para que el
 * correo de Auth (invitación y recuperación) salga por Resend con las plantillas en español. Sin red ni archivos,
 * para poder probarla (tests/correo-auth.test.ts).
 */

/** Los mismos valores que [auth.email.smtp] de supabase/config.toml. La clave SMTP de Resend es la llave de API. */
export const SMTP_RESEND = { host: "smtp.resend.com", puerto: "465", usuario: "resend" } as const;

/** Correos de Auth por hora. Supabase deja 30 al activar un SMTP propio; 100 alcanza para invitar a un equipo
 * de decenas en una tanda y coincide con el tope diario del plan gratis de Resend. */
export const CORREOS_POR_HORA = 100;

/** «abcd1234» de «https://abcd1234.supabase.co». null si no es un proyecto alojado (p. ej. el Supabase local). */
export function refDeProyecto(url: string | undefined): string | null {
  return url?.trim().match(/^https:\/\/([a-z0-9]{16,})\.supabase\.co\/?$/)?.[1] ?? null;
}

/** «BIA Foresight <acceso@ejemplo.com>» → nombre y correo; un correo solo usa el nombre por defecto. */
export function leerRemitente(de: string | undefined): { nombre: string; correo: string } | null {
  const v = de?.trim() ?? "";
  const m = v.match(/^"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+\.[^<>\s]+)>$/);
  if (m) return { nombre: m[1].trim() || "BIA Foresight", correo: m[2].toLowerCase() };
  return /^[^<>\s]+@[^<>\s]+\.[^<>\s]+$/.test(v) ? { nombre: "BIA Foresight", correo: v.toLowerCase() } : null;
}

/** Asunto de una plantilla en supabase/config.toml ([auth.email.template.<tipo>] subject = "…"). */
export function asuntoDeConfig(toml: string, tipo: "invite" | "recovery"): string | null {
  const seccion = toml.split(/^\[/m).find((s) => s.startsWith(`auth.email.template.${tipo}]`));
  return seccion?.match(/^subject\s*=\s*"(.*)"\s*$/m)?.[1] ?? null;
}

export type EntradaCorreoAuth = {
  llaveResend: string;
  remitente: { nombre: string; correo: string };
  invitacion: { asunto: string; html: string };
  recuperacion: { asunto: string; html: string };
};

/** Cuerpo del PATCH /v1/projects/{ref}/config/auth. Solo toca SMTP, las dos plantillas y el límite de correos. */
export function cuerpoCorreoAuth(e: EntradaCorreoAuth) {
  return {
    smtp_host: SMTP_RESEND.host,
    smtp_port: SMTP_RESEND.puerto,
    smtp_user: SMTP_RESEND.usuario,
    smtp_pass: e.llaveResend,
    smtp_admin_email: e.remitente.correo,
    smtp_sender_name: e.remitente.nombre,
    rate_limit_email_sent: CORREOS_POR_HORA,
    mailer_subjects_invite: e.invitacion.asunto,
    mailer_templates_invite_content: e.invitacion.html,
    mailer_subjects_recovery: e.recuperacion.asunto,
    mailer_templates_recovery_content: e.recuperacion.html,
  };
}

/** Lo mismo, sin la llave ni el HTML completo: lo que se puede mostrar en la terminal. */
export function resumenCorreoAuth(cuerpo: ReturnType<typeof cuerpoCorreoAuth>): Record<string, string | number> {
  return Object.fromEntries(Object.entries(cuerpo).map(([k, v]) => [
    k,
    k === "smtp_pass" ? "(llave de Resend, oculta)" : k.endsWith("_content") ? `(plantilla, ${String(v).length} caracteres)` : v,
  ]));
}
