/**
 * Configura el correo de Supabase Auth en la nube: SMTP de Resend, plantillas en español de supabase/templates
 * (invitación y recuperación) y el límite de correos por hora. En local no hace falta: lo lee supabase/config.toml.
 * Uso: npm run correo:auth -- --nube             muestra lo que hay hoy y lo que cambiaría; no escribe nada
 *      npm run correo:auth -- --nube --aplicar   lo aplica y lo vuelve a leer para confirmarlo
 * Variables (en .env.nube): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_ACCESS_TOKEN (token personal de quien administra el
 * proyecto: supabase.com/dashboard/account/tokens), RESEND_API_KEY y RESEND_FROM («BIA Foresight <acceso@dominio>»,
 * con el dominio ya verificado en Resend). Nunca imprime la llave ni el token. Pasos completos: docs/despliegue.md.
 */
import { readFileSync } from "node:fs";
import { config } from "dotenv";
const args = process.argv.slice(2);
config({ path: args.includes("--nube") ? [".env.nube"] : [".env.local", ".env"], quiet: true, override: true });
import { asuntoDeConfig, cuerpoCorreoAuth, leerRemitente, refDeProyecto, resumenCorreoAuth } from "./correo-auth-cuerpo";
import { confirmarDestino } from "./destino";

async function main() {
  const aplicar = args.includes("--aplicar");
  const ref = refDeProyecto(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!ref) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL no es un proyecto de Supabase en la nube. En local el correo se configura en supabase/config.toml; para la nube usa --nube.");
  }
  const token = process.env.SUPABASE_ACCESS_TOKEN, llaveResend = process.env.RESEND_API_KEY;
  const remitente = leerRemitente(process.env.RESEND_FROM);
  const faltan = [!token && "SUPABASE_ACCESS_TOKEN", !llaveResend && "RESEND_API_KEY", !remitente && "RESEND_FROM (p. ej. BIA Foresight <acceso@dominio>)"].filter(Boolean);
  if (!token || !llaveResend || !remitente) throw new Error(`Falta en las variables: ${faltan.join(", ")}.`);

  const toml = readFileSync("supabase/config.toml", "utf8");
  const plantilla = (tipo: "invite" | "recovery", archivo: string) => {
    const asunto = asuntoDeConfig(toml, tipo);
    if (!asunto) throw new Error(`No se encontró el asunto de [auth.email.template.${tipo}] en supabase/config.toml.`);
    return { asunto, html: readFileSync(`supabase/templates/${archivo}`, "utf8").replace(/\r\n/g, "\n") };
  };
  const cuerpo = cuerpoCorreoAuth({ llaveResend, remitente, invitacion: plantilla("invite", "invitacion.html"), recuperacion: plantilla("recovery", "recuperacion.html") });

  confirmarDestino("configurar el correo de Auth: SMTP de Resend, plantillas de invitación y recuperación y límite por hora", { soloLee: !aplicar });
  const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const pedir = async (metodo: "GET" | "PATCH", datos?: unknown) => {
    const r = await fetch(api, {
      method: metodo,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: datos ? JSON.stringify(datos) : undefined,
    });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status} al ${metodo === "GET" ? "leer" : "guardar"} la configuración: ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as Record<string, unknown>;
  };
  const mostrar = (titulo: string, c: Record<string, unknown>) => {
    console.log(titulo);
    console.log(`  SMTP: ${c.smtp_host ? `${c.smtp_host}:${c.smtp_port}, remitente ${c.smtp_sender_name} <${c.smtp_admin_email}>` : "el de Supabase (solo llega a miembros de la organización, 2 por hora)"}`);
    console.log(`  Correos de Auth por hora: ${c.rate_limit_email_sent}`);
    console.log(`  Asuntos: «${c.mailer_subjects_invite}» · «${c.mailer_subjects_recovery}»`);
    console.log(`  Dirección del sitio en los enlaces (Site URL): ${c.site_url}`);
    if (/localhost|127\.0\.0\.1/.test(String(c.site_url))) console.log("  ATENCIÓN: el Site URL apunta a localhost; los enlaces de los correos no abrirán la app. Cámbialo en Authentication → URL Configuration.");
  };

  mostrar("Configuración actual:", await pedir("GET"));
  console.log("Cambios:");
  for (const [k, v] of Object.entries(resumenCorreoAuth(cuerpo))) console.log(`  ${k} = ${v}`);
  if (!aplicar) {
    console.log("No se cambió nada. Para aplicarlo: npm run correo:auth -- --nube --aplicar");
    return;
  }
  await pedir("PATCH", cuerpo);
  const despues = await pedir("GET");
  mostrar("Aplicado. Configuración nueva:", despues);
  const iguales = despues.smtp_host === cuerpo.smtp_host && despues.mailer_templates_invite_content === cuerpo.mailer_templates_invite_content
    && despues.mailer_templates_recovery_content === cuerpo.mailer_templates_recovery_content;
  if (!iguales) throw new Error("Supabase aceptó el cambio pero al releer no coincide. Revisa Authentication → Emails en el panel.");
  console.log("Prueba: invita una cuenta tuya (npm run invitar -- tu@correo \"Nombre\" estandar --nube) y revisa que llegue.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
