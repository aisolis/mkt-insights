/**
 * Qué se le dice a la persona cuando algo no se pudo cargar. Sin tecnicismos y sin el mensaje real del error: en
 * producción Next no lo manda al navegador (llega uno genérico más un `digest`, que identifica el error en el log del
 * servidor). Ningún texto de aquí lleva cifras ni dice «sin datos»: un fallo nunca debe leerse como un resultado.
 */

export type AlcanceFallo = "pagina" | "marco" | "acceso" | "global" | "seccion" | "pie";

/** El código para soporte, si el error lo trae. Los errores del servidor llegan como `Error` con `digest`. */
export function digestDe(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("digest" in error)) return undefined;
  const d = (error as { digest?: unknown }).digest;
  return typeof d === "string" && d.trim() ? d.trim() : undefined;
}

export function textoFallo(alcance: AlcanceFallo): { titulo: string; detalle: string } {
  switch (alcance) {
    case "pagina":
      return {
        titulo: "No se pudo cargar esta pantalla.",
        detalle: "Puede ser un corte momentáneo con la base de datos. Pulsa Reintentar o elige otra pantalla en el menú.",
      };
    case "marco":
      return {
        titulo: "No se pudo abrir BIA Foresight.",
        detalle: "Puede ser un corte momentáneo con la base de datos o con el servicio de acceso. Pulsa Reintentar en unos segundos.",
      };
    case "acceso":
      return {
        titulo: "No se pudo completar este paso.",
        detalle: "Puede ser un corte momentáneo con el servicio de acceso. Pulsa Reintentar o vuelve a la entrada.",
      };
    case "global":
      return {
        titulo: "BIA Foresight no pudo cargar.",
        detalle: "Puede ser un corte momentáneo. Pulsa Reintentar; si sigue igual, vuelve a intentarlo en unos minutos.",
      };
    case "seccion":
      return {
        titulo: "No se pudo cargar esta sección.",
        detalle: "Puede ser un corte momentáneo; el resto de la pantalla sí cargó.",
      };
    case "pie":
      return {
        titulo: "No se pudo calcular la fuente y la cobertura de estas cifras.",
        detalle: "Revisa la cobertura antes de usar las cifras de arriba, o reintenta.",
      };
  }
}
