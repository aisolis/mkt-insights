import { describe, expect, it } from "vitest";
import { decidirDestino, esLocal } from "../scripts/destino";

describe("esLocal", () => {
  it("acepta el Supabase local y la ausencia de URL", () => {
    expect(esLocal("http://127.0.0.1:54321")).toBe(true);
    expect(esLocal("http://localhost:54321/")).toBe(true);
    expect(esLocal("http://[::1]:54321")).toBe(true);
    expect(esLocal(undefined)).toBe(true);
    expect(esLocal("  ")).toBe(true);
  });

  it("no se deja engañar por hosts que solo empiezan como uno local", () => {
    expect(esLocal("https://ejemplo.supabase.co")).toBe(false);
    expect(esLocal("http://127.0.0.1.ejemplo.com")).toBe(false);
    expect(esLocal("http://localhost.ejemplo.com:54321")).toBe(false);
  });
});

describe("decidirDestino", () => {
  const nube = "https://ejemplo.supabase.co";

  it("local: no pide nada", () => {
    expect(decidirDestino("http://127.0.0.1:54321", [], {})).toEqual({ local: true });
  });

  it("nube sin confirmar: devuelve solo el host", () => {
    expect(decidirDestino(nube, ["archivo.xlsx"], {})).toEqual({ local: false, host: "ejemplo.supabase.co", confirmado: false });
    expect(decidirDestino(nube, [], { CONFIRMAR_NUBE: "0" })).toMatchObject({ confirmado: false });
  });

  it("nube confirmada con --nube o CONFIRMAR_NUBE=1", () => {
    expect(decidirDestino(nube, ["archivo.xlsx", "--nube"], {})).toMatchObject({ local: false, confirmado: true });
    expect(decidirDestino(nube, [], { CONFIRMAR_NUBE: "1" })).toMatchObject({ local: false, confirmado: true });
  });
});
