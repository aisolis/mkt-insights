/**
 * G13: metas contra lo vendido, en la base y con sesiones reales del Supabase local. Las metas se recortan al ámbito de
 * quien consulta (por canal) o no se muestran (otro ámbito); solo el servidor las guarda; un año no mezcla niveles.
 * Sube metas de enero y febrero de 2025 y las borra al terminar, igual que el usuario @bia.test que crea.
 */
import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MetasCumplimiento } from "@/lib/metas/cumplimiento";
import { codigoTotp } from "./totp";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

describe.skipIf(!url || !anon || !service)("metas de venta en la base", () => {
  let svc: SupabaseClient, sb: SupabaseClient, userId = "", version = 0, canal = "", otro = "", ruta = "";
  const cargas: number[] = [];
  const ANIO = 2025;
  const cumplimiento = async (c: SupabaseClient, mes = 1) => {
    const r = await c.schema("ventas").rpc("metas_cumplimiento", { p_version: version, p_anio: ANIO, p_mes: mes });
    if (r.error) throw r.error;
    return MetasCumplimiento.parse(r.data);
  };
  const guardar = async (nivel: string[], filas: Record<string, unknown>[]) => {
    const r = await svc.schema("ventas").rpc("guardar_metas", { p_meta: { nombre_archivo: "prueba.csv", sha256: "x", nivel, con_kg: false, nota: null }, p_filas: filas, p_usuario: null });
    if (!r.error) cargas.push(r.data as number);
    return r;
  };

  beforeAll(async () => {
    svc = createClient(url!, service!, opciones);
    const v = await svc.schema("ventas").rpc("version_vigente");
    version = v.data.version;
    [canal, otro] = (v.data.metadatos.canal as string[]).filter((c) => !["Sin canal", "PENDIENTE"].includes(c));
    ruta = v.data.metadatos.ruta[0];
    const email = `prueba-metas-${Date.now()}@bia.test`, password = randomBytes(12).toString("hex") + "a1";
    const { data } = await svc.auth.admin.createUser({ email, password, email_confirm: true });
    userId = data.user!.id;
    await svc.from("perfil").insert({ user_id: userId, nombre: "metas", nivel: "estandar", alcance: { canal: [canal] } });
    sb = createClient(url!, anon!, opciones);
    await sb.auth.signInWithPassword({ email, password });
    const alta = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "prueba" });
    await sb.auth.mfa.challengeAndVerify({ factorId: alta.data!.id, code: codigoTotp(alta.data!.totp.secret) });
    // El nombre del canal va en mayúsculas a propósito: el cruce no distingue mayúsculas ni tildes.
    const g = await guardar(["canal"], [
      { anio: ANIO, mes: 1, canal: canal.toUpperCase(), marca: null, venta_neta: 1000, kg: null },
      { anio: ANIO, mes: 1, canal: otro, marca: null, venta_neta: 2000, kg: null },
    ]);
    if (g.error) throw g.error;
  });

  afterAll(async () => {
    if (cargas.length) await svc.schema("ventas").from("meta_carga").delete().in("id", cargas);
    if (userId) await svc.auth.admin.deleteUser(userId);
  });

  it("sin ámbito: cada canal con su meta y su venta, y lo vendido sin meta aparte", async () => {
    const m = await cumplimiento(svc);
    if (!m.disponible) throw new Error("sin metas");
    expect(m).toMatchObject({ nivel: ["canal"], meses_meta: [1], meses_acumulado: [1], meses_sin_venta: [] });
    expect(m.mes.filter((f) => f.meta !== null).map((f) => [f.canal, f.meta]).sort()).toEqual([[canal, 1000], [otro, 2000]].sort());
    expect(m.mes.some((f) => f.meta === null && f.real > 0)).toBe(true);
    const kpi = await svc.schema("ventas").rpc("kpi_periodo", { p_version: version, p_anio: ANIO, p_mes: 1, p_anio_cmp: ANIO, p_mes_cmp: 2, p_filtros: { canal } });
    expect(m.mes.find((f) => f.canal === canal)!.real).toBeCloseTo(Number(kpi.data.venta_neta), 2);
    expect(m.acumulado).toEqual(m.mes);
  });

  it("con ámbito de un canal: solo esa meta y esa venta", async () => {
    const m = await cumplimiento(sb);
    if (!m.disponible) throw new Error("sin metas");
    expect(m.mes).toHaveLength(1);
    expect(m.mes[0]).toMatchObject({ canal, meta: 1000 });
    const todo = await cumplimiento(svc);
    expect(m.mes[0].real).toBe(todo.disponible ? todo.mes.find((f) => f.canal === canal)!.real : NaN);
  });

  it("un mes sin metas lo dice y lista los que sí tienen", async () => {
    expect(await cumplimiento(sb, 3)).toEqual({ disponible: false, motivo: "sin_meta", meses_meta: [1] });
  });

  it("con ámbito por ruta no hay meta comparable: no se muestra ninguna", async () => {
    await svc.from("perfil").update({ alcance: { ruta: [ruta] } }).eq("user_id", userId);
    expect(await cumplimiento(sb)).toEqual({ disponible: false, motivo: "ambito", meses_meta: [1] });
  });

  it("solo el servidor guarda metas, y las tablas no se leen directo", async () => {
    const r = await sb.schema("ventas").rpc("guardar_metas", { p_meta: { nivel: [] }, p_filas: [{ anio: ANIO, mes: 5, venta_neta: 1 }], p_usuario: userId });
    expect(r.error?.message).toMatch(/permission denied/);
    const directo = await sb.schema("ventas").from("meta").select("venta_neta").limit(1);
    expect(directo.data ?? []).toEqual([]);
  });

  it("un año no mezcla niveles; subir otra vez un mes reemplaza su meta", async () => {
    const choque = await guardar([], [{ anio: ANIO, mes: 2, canal: null, marca: null, venta_neta: 5000, kg: null }]);
    expect(choque.error?.message).toMatch(/ya están cargadas a otro nivel \(canal\)/);
    expect((await cumplimiento(svc, 2)).disponible).toBe(false); // la subida rechazada no dejó nada
    const corrige = await guardar(["canal"], [{ anio: ANIO, mes: 1, canal, marca: null, venta_neta: 1500, kg: null }]);
    expect(corrige.error).toBeNull();
    const m = await cumplimiento(svc);
    if (!m.disponible) throw new Error("sin metas");
    expect(m.mes.filter((f) => f.meta !== null).map((f) => [f.canal, f.meta])).toEqual([[canal, 1500]]);
  });
});
