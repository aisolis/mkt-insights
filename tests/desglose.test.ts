import { describe, expect, it } from "vitest";
import { armarDesglose, DESGLOSES, INFO_DESGLOSE, leerDesglose, leerOrden, textoConcentracion, textoPct } from "@/lib/dashboard/desglose";
import { Dimension, type VariacionFila } from "@/lib/semantic/contracts";

const fila = (valor: string, actual: number, anterior: number): VariacionFila => ({ valor, actual, anterior, variacion: actual - anterior });
const filas = [fila("B", 300, 100), fila("A", 500, 600), fila("C", 150, 150), fila("D", 50, 0), fila("E", 0, 40)];

describe("desglose de ventas", () => {
  it("lee ?por y ?orden con valores por defecto", () => {
    expect(leerDesglose("producto")).toBe("producto");
    expect(leerDesglose(["zona", "marca"])).toBe("zona");
    expect(leerDesglose("clientes")).toBe("marca");
    expect(leerDesglose(undefined)).toBe("marca");
    expect(leerOrden("variacion")).toBe("variacion");
    expect(leerOrden("otro")).toBe("venta");
  });

  it("cada desglose usa una dimensión del contrato y no se repiten", () => {
    const dims = DESGLOSES.map((d) => INFO_DESGLOSE[d].dimension);
    for (const d of dims) expect(Dimension.options).toContain(d);
    expect(new Set(dims).size).toBe(Dimension.options.length);
  });

  it("ordena por venta con participación y acumulado, y cuadra el total", () => {
    const r = armarDesglose(filas, "venta");
    expect(r.filas.map((f) => f.valor)).toEqual(["A", "B", "C", "D", "E"]);
    expect(r.total).toEqual({ actual: 1000, anterior: 890, variacion: 110, pct: (110 / 890) * 100 });
    expect(r.filas.map((f) => f.participacion)).toEqual([0.5, 0.3, 0.15, 0.05, 0]);
    expect(r.filas.map((f) => f.acumulado)).toEqual([0.5, 0.8, 0.95, 1, 1]);
    expect(r.concentracion).toBe(2);
    expect(r.conVenta).toBe(4);
    expect(textoConcentracion(r, "marca")).toBe("2 de 4 marcas con venta hacen el 80 % de la venta del periodo.");
  });

  it("por variación ordena por tamaño del cambio y cada renglón conserva su acumulado", () => {
    const r = armarDesglose(filas, "variacion");
    expect(r.filas.map((f) => f.valor)).toEqual(["B", "A", "D", "E", "C"]);
    expect(r.filas.find((f) => f.valor === "B")!.acumulado).toBe(0.8);
  });

  it("el % distingue lo nuevo de lo que no vendió", () => {
    const r = armarDesglose(filas, "venta");
    const de = (v: string) => textoPct(r.filas.find((f) => f.valor === v)!);
    expect(de("A")).toBe("−16.7 %");
    expect(de("B")).toBe("+200.0 %");
    expect(de("D")).toBe("nuevo");
    expect(de("E")).toBe("−100.0 %");
    expect(textoPct({ pct: null, actual: 0 })).toBe("—");
  });

  it("sin venta positiva no hay participación ni concentración", () => {
    const r = armarDesglose([fila("A", -20, 10), fila("B", 0, 5)], "venta");
    expect(r.filas.every((f) => f.participacion === null && f.acumulado === null)).toBe(true);
    expect(r.concentracion).toBeNull();
    expect(textoConcentracion(r, "ruta")).toBeNull();
    expect(armarDesglose([], "venta")).toMatchObject({ filas: [], concentracion: null, conVenta: 0 });
    // Dos zonas parejas: hacen falta las dos para el 80 %, no hay nada que resaltar.
    expect(textoConcentracion(armarDesglose([fila("ZC", 51, 50), fila("ZN", 49, 50)], "venta"), "zona")).toBeNull();
  });

  it("usa la etiqueta del catálogo en productos y marca los valores vacíos", () => {
    const r = armarDesglose([fila("1201", 10, 0), fila(" ", 5, 0)], "venta", new Map([["1201", "Harina 1 kg · 1201"]]));
    expect(r.filas.map((f) => f.etiqueta)).toEqual(["Harina 1 kg · 1201", "(sin dato)"]);
  });
});
