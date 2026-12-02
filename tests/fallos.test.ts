import { describe, expect, it } from "vitest";
import { digestDe, textoFallo, type AlcanceFallo } from "@/components/fallo-texto";

/** Qué ve la persona cuando algo falla. No toca la base. */

describe("digestDe", () => {
  it("toma el código de un error del servidor", () => {
    const e = Object.assign(new Error("An error occurred in the Server Components render."), { digest: "1234567890" });
    expect(digestDe(e)).toBe("1234567890");
  });

  it("no inventa código cuando no lo hay o no es texto", () => {
    expect(digestDe(new Error("x"))).toBeUndefined();
    expect(digestDe(Object.assign(new Error("x"), { digest: "  " }))).toBeUndefined();
    expect(digestDe(Object.assign(new Error("x"), { digest: 42 }))).toBeUndefined();
    expect(digestDe("texto lanzado")).toBeUndefined();
    expect(digestDe(null)).toBeUndefined();
    expect(digestDe(undefined)).toBeUndefined();
  });

  it("acepta un objeto lanzado desde el cliente que trae digest", () => {
    expect(digestDe({ digest: "abc" })).toBe("abc");
  });
});

describe("textoFallo", () => {
  const alcances: AlcanceFallo[] = ["pagina", "marco", "acceso", "global", "seccion", "pie"];

  it.each(alcances)("%s: dice qué pasó y no parece una cifra ni un resultado vacío", (a) => {
    const { titulo, detalle } = textoFallo(a);
    expect(titulo).toMatch(/^No se pudo|no pudo/);
    const todo = `${titulo} ${detalle}`;
    expect(todo).not.toMatch(/\d/); // ninguna cifra: un fallo no es un «0»
    expect(todo.toLowerCase()).not.toMatch(/sin datos|sin ventas|no hay datos/);
    expect(todo).not.toMatch(/error|exception|digest|timeout/i); // sin tecnicismos
  });

  it("la sección avisa que el resto de la pantalla sí cargó; el pie, que falta la cobertura", () => {
    expect(textoFallo("seccion").detalle).toMatch(/resto de la pantalla/);
    expect(textoFallo("pie").titulo).toMatch(/cobertura/);
  });
});
