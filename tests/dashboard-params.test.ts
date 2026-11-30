import { describe, it, expect } from "vitest";
import { advertencias, BLOQUES_INICIO, bloquesVisibles, leerBloques, leerParams, periodoComparado, queryString } from "@/lib/dashboard/params";
import type { PeriodoMeta } from "@/lib/semantic/contracts";

const periodos: PeriodoMeta[] = [
  { anio: 2025, mes: 6, dias: 26, ultimo_dia: "2025-06-30", cerrado: true },
  { anio: 2025, mes: 9, dias: 26, ultimo_dia: "2025-09-30", cerrado: true },
  { anio: 2026, mes: 1, dias: 26, ultimo_dia: "2026-01-31", cerrado: true },
  { anio: 2026, mes: 8, dias: 26, ultimo_dia: "2026-08-31", cerrado: true },
  { anio: 2026, mes: 9, dias: 26, ultimo_dia: "2026-09-30", cerrado: true },
  { anio: 2026, mes: 10, dias: 12, ultimo_dia: "2026-10-15", cerrado: false },
];

describe("leerParams", () => {
  it("sin parámetros toma el último mes cerrado (S7) contra el periodo anterior", () => {
    const p = leerParams({}, periodos);
    expect(p.periodo).toEqual({ anio: 2026, mes: 9 });
    expect(p.comparar).toBe("anterior");
    expect(p.filtros).toEqual({});
  });

  it("lee periodo, comparación y filtros; producto va a art_codigo", () => {
    const p = leerParams({ periodo: "2026-10", comparar: "anio", canal: "Mayoreo", ruta: "103 - WALMART ZC", marca: "ORO", producto: "1201" }, periodos);
    expect(p.periodo).toEqual({ anio: 2026, mes: 10 });
    expect(p.comparar).toBe("anio");
    expect(p.filtros).toEqual({ canal: "Mayoreo", ruta: "103 - WALMART ZC", marca: "ORO", art_codigo: "1201" });
  });

  it("ignora un periodo que no está en la versión y valores vacíos o repetidos", () => {
    const p = leerParams({ periodo: "2019-01", comparar: "x", canal: "", marca: ["ORO", "MAYA"] }, periodos);
    expect(p.periodo).toEqual({ anio: 2026, mes: 9 });
    expect(p.comparar).toBe("anterior");
    expect(p.filtros).toEqual({ marca: "ORO" });
  });
});

describe("secciones de Inicio (bloques)", () => {
  it("sin el parámetro se ven todas, en el orden de fábrica, y no se escribe en la URL", () => {
    const p = leerParams({}, periodos);
    expect(p.bloques).toBeUndefined();
    expect(bloquesVisibles(p)).toEqual([...BLOQUES_INICIO]);
    expect(queryString(p)).toBe("periodo=2026-09");
  });

  it("lee las elegidas en su orden; quita repetidas, desconocidas y espacios", () => {
    const p = leerParams({ bloques: " serie,indicadores,serie,inventada,,puente " }, periodos);
    expect(p.bloques).toEqual(["serie", "indicadores", "puente"]);
    expect(queryString({ ...p, filtros: { canal: "Detalle" } })).toBe("periodo=2026-09&canal=Detalle&bloques=serie%2Cindicadores%2Cpuente");
  });

  it("vacío, solo desconocidas o igual al de fábrica es como no ponerlo", () => {
    expect(leerBloques("")).toBeUndefined();
    expect(leerBloques("x,y")).toBeUndefined();
    expect(leerBloques(BLOQUES_INICIO.join(","))).toBeUndefined();
    // Las mismas en otro orden sí cuentan: el orden es parte del arreglo.
    expect(leerBloques([...BLOQUES_INICIO].reverse().join(","))).toEqual([...BLOQUES_INICIO].reverse());
  });

  it("ida y vuelta por la URL conserva el arreglo", () => {
    const e = leerParams({ periodo: "2026-08", comparar: "anio", marca: "ORO", bloques: "atipicas,canal" }, periodos);
    expect(leerParams(Object.fromEntries(new URLSearchParams(queryString(e))), periodos)).toEqual(e);
  });
});

describe("periodoComparado", () => {
  it("mes anterior cruza el año", () => {
    expect(periodoComparado({ anio: 2026, mes: 1 }, "anterior")).toEqual({ anio: 2025, mes: 12 });
  });
  it("año anterior conserva el mes", () => {
    expect(periodoComparado({ anio: 2026, mes: 9 }, "anio")).toEqual({ anio: 2025, mes: 9 });
  });
});

describe("advertencias", () => {
  it("avisa mes parcial y sin certificar (S1) cuando aplica", () => {
    const a = advertencias({ anio: 2026, mes: 10 }, { anio: 2026, mes: 9 }, periodos);
    expect(a).toContain("Octubre 2026 parcial: 12 días con venta, corte 15-oct-2026.");
    expect(a.some((t) => t.includes("sin certificar"))).toBe(false);
    const b = advertencias({ anio: 2026, mes: 9 }, { anio: 2026, mes: 8 }, periodos);
    expect(b.some((t) => t.includes("sin certificar"))).toBe(false); // jul-2025 en adelante cuadra con el resumen de BIA
    const c = advertencias({ anio: 2025, mes: 9 }, { anio: 2025, mes: 6 }, periodos);
    expect(c.some((t) => t.includes("Junio 2025") && t.includes("sin certificar"))).toBe(true);
  });
  it("avisa cuando el periodo comparado no tiene datos", () => {
    const a = advertencias({ anio: 2026, mes: 1 }, { anio: 2025, mes: 12 }, periodos);
    expect(a).toContain("Diciembre 2025 no tiene datos en esta versión: la comparación es contra cero.");
    // Un mes sin datos no se llama además «sin certificar»: ya tiene su aviso.
    const d = advertencias({ anio: 2025, mes: 6 }, { anio: 2025, mes: 5 }, periodos);
    expect(d.filter((t) => t.includes("sin certificar"))).toEqual([expect.stringMatching(/^Junio 2025 sin certificar/)]);
  });
});

describe("queryString", () => {
  it("serializa solo lo que no es default y en orden estable", () => {
    expect(queryString({ periodo: { anio: 2026, mes: 9 }, comparar: "anterior", filtros: { art_codigo: "1201", canal: "Detalle" } }))
      .toBe("periodo=2026-09&canal=Detalle&producto=1201");
    expect(queryString({ periodo: { anio: 2026, mes: 9 }, comparar: "anio", filtros: {} })).toBe("periodo=2026-09&comparar=anio");
  });
});
