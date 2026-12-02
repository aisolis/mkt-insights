/** Indicador de «contexto usado» del asistente: qué parte del contexto del modelo ocupó la pregunta. */
import { describe, expect, it } from "vitest";
import { sumarUso, usoVacio } from "@/lib/asistente/modelo";
import { detalleContexto, nivelContexto, pctContexto, tokensTexto, usoContexto } from "@/lib/asistente/uso-contexto";

describe("contexto usado", () => {
  it("toma la llamada más grande de la pregunta, no la suma de todas las rondas", () => {
    const uso = usoVacio();
    sumarUso(uso, { prompt_tokens: 3000, completion_tokens: 100 });
    sumarUso(uso, { prompt_tokens: 9000, completion_tokens: 200 });
    sumarUso(uso, { prompt_tokens: 7000, completion_tokens: 50 });
    sumarUso(uso, null);
    expect(uso.tokensEntrada).toBe(19_000);
    expect(uso.contextoTokens).toBe(9000);
  });

  it("calcula el porcentaje frente al tamaño de contexto del modelo", () => {
    expect(usoContexto(16_000, 128_000)).toEqual({ tokens: 16_000, limite: 128_000, pct: 12.5 });
    expect(usoContexto(300_000, 128_000)?.pct).toBe(100);
  });

  it("no inventa un dato si falta la llamada o el tamaño del modelo", () => {
    expect(usoContexto(0, 128_000)).toBeNull();
    expect(usoContexto(5000, 0)).toBeNull();
    expect(usoContexto(5000, null)).toBeNull();
    expect(usoContexto(5000, undefined)).toBeNull();
  });

  it("lo escribe en palabras", () => {
    expect(pctContexto(0.4)).toBe("<1 %");
    expect(pctContexto(12.5)).toBe("13 %");
    expect(tokensTexto(850)).toBe("850");
    expect(tokensTexto(12_400)).toBe("12,4 mil");
    expect(tokensTexto(128_000)).toBe("128 mil");
    expect(tokensTexto(1_000_000)).toBe("1 M");
    expect(tokensTexto(1_500_000)).toBe("1,5 M");
    expect(detalleContexto({ tokens: 12_400, limite: 128_000, pct: 9.7 })).toBe("12,4 mil de 128 mil tokens");
  });

  it("avisa cuando se acerca al tope", () => {
    expect(nivelContexto(10)).toBe("bajo");
    expect(nivelContexto(55)).toBe("medio");
    expect(nivelContexto(70)).toBe("alto");
  });
});
