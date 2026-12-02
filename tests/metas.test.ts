/** Metas de venta (G13): lectura de la plantilla y cálculo de cumplimiento, sin base. */
import { describe, expect, it } from "vitest";
import { tablaCsv } from "@/lib/cargas/control-bi";
import { armarTramo, estadoMeta, MetasCumplimiento, metasInicio, metasResumen, opcionesMeta, textoCumplimiento, type FilaMetaReal } from "@/lib/metas/cumplimiento";
import { CABECERA_METAS_CSV, filasMetasCsv } from "@/lib/metas/exportar";
import { leerMetas, plantillaCsv, textoNivel } from "@/lib/metas/plantilla";

const CAB = ["Año", "Mes", "Canal", "Marca", "Meta Venta Neta", "Meta Kg"];

describe("plantilla de metas", () => {
  it("lee metas por canal, con el mes en número o en nombre, y salta las filas sin llenar y los totales", () => {
    const l = leerMetas([
      ["Metas 2026"],
      CAB,
      [2026, 9, "Detalle", "", 1500000, ""],
      ["2026", "Septiembre", "Mayoreo", "", "L 2,000,000.50", ""],
      [2026, 10, "Detalle", "", "", ""],
      ["Total", "", "", "", 3500000.5, ""],
    ]);
    expect(l).toEqual({
      nivel: ["canal"], conKg: false, meses: [{ anio: 2026, mes: 9 }],
      filas: [
        { anio: 2026, mes: 9, canal: "Detalle", marca: null, venta_neta: 1500000, kg: null },
        { anio: 2026, mes: 9, canal: "Mayoreo", marca: null, venta_neta: 2000000.5, kg: null },
      ],
    });
  });

  it("acepta una meta total por mes, sin columnas de canal ni marca, y metas de kg", () => {
    const l = leerMetas([["Año", "Mes", "Meta", "Meta Kg"], [2026, 1, 100, 5.5], [2026, 2, 200, null]]);
    expect(l).toMatchObject({ nivel: [], conKg: true, meses: [{ anio: 2026, mes: 1 }, { anio: 2026, mes: 2 }] });
    expect(textoNivel([])).toBe("total por mes");
    expect(textoNivel(["canal", "marca"])).toBe("por canal y marca");
  });

  it("lee la plantilla que la propia pantalla entrega, una vez llenada", () => {
    const csv = plantillaCsv(2026, ["Detalle", "Mayoreo"]);
    const tabla = tablaCsv(csv);
    expect(tabla).toHaveLength(1 + 24);
    expect(leerMetas(tabla)).toEqual({ error: expect.stringMatching(/no trae ninguna meta/) });
    tabla[1][4] = "1000";
    tabla[2][4] = "2000";
    expect(leerMetas(tabla)).toMatchObject({ nivel: ["canal"], filas: [{ mes: 1, canal: "Detalle", venta_neta: 1000 }, { mes: 1, canal: "Mayoreo", venta_neta: 2000 }] });
  });

  it("rechaza con la fila lo que no se entiende, sin corregir nada", () => {
    const error = (...filas: unknown[][]) => leerMetas([CAB, ...filas]);
    expect(error([2026, 9, "Detalle", "", "1.234,56", ""])).toEqual({ error: expect.stringMatching(/^Fila 2: la meta de venta no es un número/) });
    expect(error([2026, 13, "Detalle", "", 1, ""])).toEqual({ error: expect.stringMatching(/^Fila 2: mes inválido/) });
    expect(error([26, 9, "Detalle", "", 1, ""])).toEqual({ error: expect.stringMatching(/^Fila 2: año inválido/) });
    expect(error([2026, 9, "Detalle", "", -5, ""])).toEqual({ error: "Fila 2: las metas no pueden ser negativas." });
    expect(error([2026, 9, "Detalle", "", "", 10])).toEqual({ error: "Fila 2: trae meta de kg pero falta la meta de venta." });
    expect(error([2026, 9, "Detalle", "", 1, ""], [2026, 9, "", "", 2, ""])).toEqual({ error: expect.stringMatching(/^Fila 3: falta el canal/) });
    expect(error([2026, 9, "Detalle", "", 1, ""], [2026, 9, "DETALLE", "", 2, ""])).toEqual({ error: expect.stringMatching(/^Fila 3: .*aparece dos veces/) });
    expect(leerMetas([["Periodo", "Monto"], ["2026-09", 1]])).toEqual({ error: expect.stringMatching(/No se encontraron las columnas/) });
  });
});

describe("cumplimiento de metas", () => {
  const f = (canal: string, meta: number | null, real: number, meta_kg: number | null = null, real_kg = 0): FilaMetaReal => ({ canal, marca: null, meta, meta_kg, real, real_kg });

  it("estado según el cumplimiento", () => {
    expect([estadoMeta(100), estadoMeta(99.9), estadoMeta(90), estadoMeta(89.9), estadoMeta(null)]).toEqual(["cumplida", "cerca", "cerca", "abajo", "sin_meta"]);
    expect([textoCumplimiento(92.44), textoCumplimiento(null)]).toEqual(["92.4 %", "—"]);
  });

  it("el total compara solo lo que tiene meta e informa aparte lo vendido sin meta", () => {
    const t = armarTramo([f("Detalle", 100, 120), f("Mayoreo", 200, 150), f("Moderno", 50, 0), f("Gobierno", null, 30)], false);
    expect(t.total).toEqual({ meta: 350, real: 270, pct: (270 / 350) * 100, diferencia: -80, estado: "abajo" });
    expect(t.realSinMeta).toBe(30);
    expect(t.metasSinVenta).toBe(1);
    expect(t.totalKg).toBeNull();
    expect(t.filas.map((x) => x.estado)).toEqual(["cumplida", "abajo", "abajo", "sin_meta"]);
    expect(t.filas[3]).toMatchObject({ meta: null, pct: null, diferencia: null });
  });

  it("filtra por canal, calcula kg solo donde hay meta de kg y no divide entre una meta de cero", () => {
    const filas = [f("Detalle", 100, 95, 10, 12), f("Mayoreo", 0, 40, null, 7)];
    const t = armarTramo(filas, true);
    expect(t.totalKg).toMatchObject({ meta: 10, real: 12, estado: "cumplida" });
    expect(t.filas[1]).toMatchObject({ pct: null, diferencia: 40, estado: "sin_meta", kg: null });
    expect(armarTramo(filas, true, { canal: "Detalle" }).total).toMatchObject({ meta: 100, real: 95, estado: "cerca" });
    expect(armarTramo([], false).total).toMatchObject({ meta: null, pct: null, estado: "sin_meta" });
    expect(opcionesMeta([...filas, f("Gobierno", null, 1)], "canal")).toEqual(["Detalle", "Mayoreo"]);
  });

  it("el contrato distingue «sin metas» de «con metas»", () => {
    expect(MetasCumplimiento.parse({ disponible: false, motivo: "ambito", meses_meta: [1, 2] })).toMatchObject({ disponible: false });
    expect(() => MetasCumplimiento.parse({ disponible: true, nivel: ["zona"] })).toThrow();
  });
});

describe("metas en Inicio", () => {
  const fila = (canal: string, meta: number | null, real: number): FilaMetaReal => ({ canal, marca: null, meta, meta_kg: null, real, real_kg: 0 });
  const base = {
    disponible: true as const, nivel: ["canal" as const], con_kg: false, carga: { id: 1, nombre_archivo: "m.csv", creado_en: "2026-12-01T00:00:00Z" },
    mes: [fila("Detalle", 100, 90), fila("Mayoreo", 200, 250)], acumulado: [fila("Detalle", 300, 330), fila("Mayoreo", 600, 500)],
    meses_meta: [1, 2, 3], meses_acumulado: [1, 2, 3], meses_sin_venta: [],
  };

  it("sin metas o con un ámbito que no las admite, la sección no aparece", () => {
    expect(metasInicio({ disponible: false, motivo: "sin_meta", meses_meta: [] }, {})).toEqual({ tipo: "oculto" });
    expect(metasInicio({ disponible: false, motivo: "ambito", meses_meta: [1] }, {})).toEqual({ tipo: "oculto" });
  });

  it("sin filtros da el total; con un canal, solo ese (sin importar tildes ni mayúsculas)", () => {
    const todo = metasInicio(base, {});
    expect(todo).toMatchObject({ tipo: "ok", mes: { total: { meta: 300, real: 340 } }, acumulado: { total: { meta: 900, real: 830 } }, mesesAcumulado: [1, 2, 3] });
    expect(metasInicio(base, { canal: "DETALLE" })).toMatchObject({ tipo: "ok", filtro: { canal: "Detalle" }, mes: { total: { meta: 100, real: 90, estado: "cerca" } } });
    expect(metasInicio(base, { canal: "Gobierno" })).toMatchObject({ tipo: "ok", mes: { total: { meta: null } } });
  });

  it("un filtro que las metas no traen se dice, en vez de comparar el total con una venta filtrada", () => {
    expect(metasInicio(base, { ruta: "R-01" })).toEqual({ tipo: "sin_comparar", motivo: "Las metas están cargadas por canal: con el filtro de ruta no hay una meta comparable." });
    expect(metasInicio(base, { canal: "Detalle", marca: "X", art_codigo: "1" })).toMatchObject({ tipo: "sin_comparar", motivo: expect.stringMatching(/filtro de producto y marca/) });
    expect(metasInicio({ ...base, nivel: [] }, { canal: "Detalle" })).toMatchObject({ tipo: "sin_comparar", motivo: expect.stringMatching(/en un total por mes: con el filtro de canal/) });
  });
});

describe("metas en el resumen del mes", () => {
  const fila = (canal: string, meta: number | null, real: number): FilaMetaReal => ({ canal, marca: null, meta, meta_kg: null, real, real_kg: 0 });
  const base = {
    disponible: true as const, nivel: ["canal" as const], con_kg: false, carga: { id: 1, nombre_archivo: "m.csv", creado_en: "2026-12-01T00:00:00Z" },
    mes: [fila("Detalle", 100, 30), fila("Mayoreo", 200, 250), fila("Moderno", 100, 95), fila("Gobierno", null, 40)],
    acumulado: [fila("Detalle", 300, 330), fila("Mayoreo", 600, 500)],
    meses_meta: [1, 2, 3], meses_acumulado: [1, 2, 3], meses_sin_venta: [],
  };
  const dinero = (v: number) => `L ${v}`;

  it("da los dos totales, cuántas metas se cumplieron y las más lejanas, de peor a mejor", () => {
    const r = metasResumen(base, "marzo 2026", dinero)!;
    expect(r.mes).toMatchObject({ meta: 400, real: 375, estado: "cerca" });
    expect(r.acumulado).toMatchObject({ meta: 900, real: 830 });
    expect(r).toMatchObject({ nivel: "canal", conMeta: 3, cumplidas: 1, realSinMeta: 40, mesesAcumulado: [1, 2, 3] });
    expect(r.rezagadas).toEqual([{ nombre: "Detalle", pct: 30 }, { nombre: "Moderno", pct: 95 }]);
    expect(r.frase).toBe("Meta de marzo 2026: 93.8 % de cumplimiento (L 375 de L 400; faltan L 25).");
  });

  it("con meta total no lista renglones; sin metas del mes no hay bloque", () => {
    const total = metasResumen({ ...base, nivel: [], mes: [{ canal: null, marca: null, meta: 300, meta_kg: null, real: 330, real_kg: 0 }] }, "marzo 2026", dinero)!;
    expect(total).toMatchObject({ nivel: null, conMeta: 0, cumplidas: 0, rezagadas: [] });
    expect(total.frase).toBe("Meta de marzo 2026: 110.0 % de cumplimiento (L 330 de L 300; L 30 por encima).");
    expect(metasResumen({ disponible: false, motivo: "sin_meta", meses_meta: [] }, "marzo 2026", dinero)).toBeNull();
    expect(metasResumen({ ...base, mes: [fila("Gobierno", null, 40)] }, "marzo 2026", dinero)).toBeNull();
  });
});

describe("exportación de metas a CSV", () => {
  const m = {
    disponible: true as const, nivel: ["canal" as const], con_kg: true, carga: { id: 1, nombre_archivo: "metas-2026.csv", creado_en: "2026-12-01T00:00:00Z" },
    mes: [{ canal: "Detalle", marca: null, meta: 100, meta_kg: 10, real: 90.5, real_kg: 12 }, { canal: "Gobierno", marca: null, meta: null, meta_kg: null, real: 40, real_kg: 3 }],
    acumulado: [{ canal: "Detalle", marca: null, meta: 300, meta_kg: 30, real: 330, real_kg: 33 }],
    meses_meta: [1, 2, 3], meses_acumulado: [1, 2, 3], meses_sin_venta: [],
  };
  const origen = { periodo: { anio: 2026, mes: 3 }, version: 7, fecha_corte: "2026-04-05", conciliada_bi: false };

  it("una fila por renglón y tramo, con cifras exactas y de dónde salieron", () => {
    const filas = filasMetasCsv(m, origen);
    expect(filas.every((f) => f.length === CABECERA_METAS_CSV.length)).toBe(true);
    expect(filas).toEqual([
      ["mes", "2026-03", "3", "Detalle", "", "100.00", "90.50", "90.50", "-9.50", "Cerca", "10.00", "12.00", "120.00", "v7", "2026-04-05", "no", "metas-2026.csv"],
      ["mes", "2026-03", "3", "Gobierno", "", "", "40.00", "", "", "Sin meta", "", "", "", "v7", "2026-04-05", "no", "metas-2026.csv"],
      ["acumulado", "2026-03", "1 2 3", "Detalle", "", "300.00", "330.00", "110.00", "30.00", "Cumplida", "30.00", "33.00", "110.00", "v7", "2026-04-05", "no", "metas-2026.csv"],
    ]);
  });

  it("respeta el filtro de la pantalla", () => {
    expect(filasMetasCsv(m, origen, { canal: "Gobierno" }).map((f) => [f[0], f[3]])).toEqual([["mes", "Gobierno"]]);
  });
});
