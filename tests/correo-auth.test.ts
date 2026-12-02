import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asuntoDeConfig, cuerpoCorreoAuth, leerRemitente, refDeProyecto, resumenCorreoAuth } from "../scripts/correo-auth-cuerpo";

const toml = readFileSync("supabase/config.toml", "utf8");

describe("correo de Auth por Resend", () => {
  it("saca el proyecto de la URL de la nube y rechaza la local", () => {
    expect(refDeProyecto("https://abcdefghijklmnopqrst.supabase.co")).toBe("abcdefghijklmnopqrst");
    expect(refDeProyecto("https://abcdefghijklmnopqrst.supabase.co/ ")).toBe("abcdefghijklmnopqrst");
    expect(refDeProyecto("http://127.0.0.1:54321")).toBeNull();
    expect(refDeProyecto("https://abcdefghijklmnopqrst.supabase.co.ejemplo.com")).toBeNull();
    expect(refDeProyecto(undefined)).toBeNull();
  });

  it("lee el remitente con o sin nombre", () => {
    expect(leerRemitente("BIA Foresight <Acceso@correo.ejemplo.com>")).toEqual({ nombre: "BIA Foresight", correo: "acceso@correo.ejemplo.com" });
    expect(leerRemitente('"Avisos BIA" <avisos@ejemplo.com>')).toEqual({ nombre: "Avisos BIA", correo: "avisos@ejemplo.com" });
    expect(leerRemitente("acceso@ejemplo.com")).toEqual({ nombre: "BIA Foresight", correo: "acceso@ejemplo.com" });
    expect(leerRemitente("BIA Foresight")).toBeNull();
    expect(leerRemitente(undefined)).toBeNull();
  });

  it("toma los asuntos de supabase/config.toml", () => {
    expect(asuntoDeConfig(toml, "invite")).toBe("Te invitaron a BIA Foresight");
    expect(asuntoDeConfig(toml, "recovery")).toBe("Restablecer tu clave de BIA Foresight");
  });

  it("el SMTP local de config.toml es el mismo que se manda a la nube y lee la llave del entorno", () => {
    const smtp = toml.split(/^\[/m).find((s) => s.startsWith("auth.email.smtp]"))!;
    const cuerpo = cuerpoCorreoAuth({
      llaveResend: "re_prueba", remitente: { nombre: "BIA Foresight", correo: "acceso@ejemplo.com" },
      invitacion: { asunto: "A", html: "<p>invitación</p>" }, recuperacion: { asunto: "B", html: "<p>recuperación</p>" },
    });
    expect(smtp).toContain(`host = "${cuerpo.smtp_host}"`);
    expect(smtp).toContain(`port = ${cuerpo.smtp_port}`);
    expect(smtp).toContain(`user = "${cuerpo.smtp_user}"`);
    expect(smtp).toContain('pass = "env(RESEND_API_KEY)"');
    // Apagado en el repo: en local los correos se quedan en Mailpit.
    expect(smtp).toMatch(/^enabled = false$/m);
    expect(cuerpo).toMatchObject({ smtp_pass: "re_prueba", smtp_admin_email: "acceso@ejemplo.com", mailer_subjects_invite: "A", mailer_templates_recovery_content: "<p>recuperación</p>" });
  });

  it("el resumen para la terminal no lleva la llave ni el HTML", () => {
    const resumen = JSON.stringify(resumenCorreoAuth(cuerpoCorreoAuth({
      llaveResend: "re_secreta", remitente: { nombre: "BIA Foresight", correo: "acceso@ejemplo.com" },
      invitacion: { asunto: "A", html: "<p>invitación</p>" }, recuperacion: { asunto: "B", html: "<p>recuperación</p>" },
    })));
    expect(resumen).not.toContain("re_secreta");
    expect(resumen).not.toContain("<p>");
    expect(resumen).toContain("acceso@ejemplo.com");
  });

  it("las plantillas llevan el enlace que confirma en la app", () => {
    for (const [archivo, tipo] of [["invitacion.html", "invite"], ["recuperacion.html", "recovery"]]) {
      expect(readFileSync(`supabase/templates/${archivo}`, "utf8")).toContain(`{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=${tipo}`);
    }
  });
});
