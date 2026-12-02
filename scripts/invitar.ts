/**
 * Primer acceso (la pantalla Perfiles y accesos exige un admin que ya exista): crea la persona y su perfil.
 * Uso: npm run invitar -- correo@bia.hn "Nombre" [plus|estandar] [--admin] [--nube] [--sin-correo]
 *   --nube        usa el proyecto de Supabase en la nube (.env.nube) en vez del local (.env.local). También es la
 *                 confirmación que exige scripts/destino.ts: sin --nube (o CONFIRMAR_NUBE=1) no crea nada si la URL
 *                 cargada no es local (p. ej. un .env.local que apunta a la nube).
 *   --sin-correo  no manda invitación: crea la cuenta confirmada con una clave temporal que se muestra una sola vez en
 *                 esta terminal. Sirve si el correo no está configurado o no le llega a esa persona.
 * Sin --sin-correo manda la invitación con la plantilla en español. En la nube sale por Resend (SMTP de Supabase
 * Auth, se configura con `npm run correo:auth`; ver docs/despliegue.md); en local cae en Mailpit
 * (http://127.0.0.1:54324) y no sale a nadie. El enlace vence en 24 horas y se reenvía desde Perfiles y accesos.
 * En los dos casos la persona configura su 2FA al entrar por primera vez.
 */
import { randomInt } from "node:crypto";
import { config } from "dotenv";
const args = process.argv.slice(2);
config({ path: args.includes("--nube") ? [".env.nube"] : [".env.local", ".env"], quiet: true, override: true });
import { createClient } from "@supabase/supabase-js";
import { confirmarDestino } from "./destino";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

/** 16 caracteres con letras y números (cumple la regla de claves: ≥ 10, letras y números). */
function claveTemporal() {
  const letras = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ", digitos = "23456789", todo = letras + digitos;
  const c = [letras[randomInt(letras.length)], digitos[randomInt(digitos.length)], ...Array.from({ length: 14 }, () => todo[randomInt(todo.length)])];
  return c.sort(() => randomInt(3) - 1).join("");
}

async function main() {
  const esAdmin = args.includes("--admin");
  const sinCorreo = args.includes("--sin-correo");
  const [email, nombre, nivel = "estandar"] = args.filter((a) => !a.startsWith("--"));
  if (!email?.includes("@") || !nombre || !["plus", "estandar"].includes(nivel)) {
    throw new Error('Uso: npm run invitar -- correo@bia.hn "Nombre" [plus|estandar] [--admin] [--nube] [--sin-correo]');
  }
  const correo = email.toLowerCase();
  confirmarDestino(`crear la cuenta y el perfil de ${correo} (${nivel}${esAdmin ? " + admin" : ""})`);
  const clave = sinCorreo ? claveTemporal() : null;
  const { data, error } = clave
    ? await sb.auth.admin.createUser({ email: correo, password: clave, email_confirm: true, user_metadata: { nombre } })
    : await sb.auth.admin.inviteUserByEmail(correo, { data: { nombre } });
  if (error || !data.user) {
    const pista = clave || error?.code === "email_exists" ? ""
      : "\nNo se creó la cuenta. Si el correo de Auth aún no está configurado (npm run correo:auth), puedes darle acceso con --sin-correo.";
    throw new Error(`${clave ? "alta" : "invitación"}: ${error?.message ?? "sin usuario"}${pista}`);
  }
  const { error: e2 } = await sb.from("perfil").insert({ user_id: data.user.id, nombre, nivel, es_admin: esAdmin });
  if (e2) {
    await sb.auth.admin.deleteUser(data.user.id);
    throw new Error(`perfil: ${e2.message}`);
  }
  const donde = args.includes("--nube") ? "en la nube" : "en local";
  if (clave) {
    console.log(`Cuenta creada ${donde} para ${correo} (${nivel}${esAdmin ? " + admin" : ""}).`);
    console.log(`Clave temporal (se muestra una sola vez; compártela por un canal privado): ${clave}`);
    console.log("Al entrar se le pide configurar el 2FA con una app de autenticación.");
  } else {
    console.log(`Invitación enviada ${donde} a ${correo} (${nivel}${esAdmin ? " + admin" : ""}).`);
    console.log(args.includes("--nube") ? "El enlace vence en 24 horas. Si no le llega, que revise spam; se reenvía desde Perfiles y accesos."
      : "En local el correo no sale: ábrelo en Mailpit, http://127.0.0.1:54324.");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
