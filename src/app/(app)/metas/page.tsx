import Form from "next/form";
import Link from "next/link";
import { BotonEnviar } from "@/components/espera";
import { requerirAcceso } from "@/lib/auth/acceso";
import { gestionaCargas } from "@/lib/auth/reglas";
import { leerParams } from "@/lib/dashboard/params";
import { capital, conteo, fechaCorta, fechaHoraLocal, fechaLocal, lempiras, lempirasCompacto, mesCorto, mesNombre, periodoCorto, periodoLargo } from "@/lib/format";
import { armarTramo, opcionesMeta, TEXTO_ESTADO, textoCumplimiento, UMBRAL_CERCA, type Cumplimiento, type EstadoMeta, type Tramo } from "@/lib/metas/cumplimiento";
import { textoNivel } from "@/lib/metas/plantilla";
import { subidasDeMetas } from "@/lib/metas/servidor";
import { metasCumplimiento, versionVigente } from "@/lib/semantic/queries";
import { FormMetas } from "./formulario";

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const clave = (p: { anio: number; mes: number }) => `${p.anio}-${String(p.mes).padStart(2, "0")}`;
const kilos = (v: number) => `${conteo(Math.round(v))} kg`;

/**
 * Metas vs. real (G13): lo vendido contra la meta que BIA cargó, del mes y de enero al mes. Cualquiera con acceso, con
 * su ámbito de datos; las metas las sube quien administra las cargas. No es pronóstico.
 * ?periodo=YYYY-MM (por defecto el último mes cerrado) · ?canal= · ?marca= · ?tramo=acumulado
 */
export default async function Metas(props: PageProps<"/metas">) {
  const usuario = await requerirAcceso(); // el layout no se vuelve a ejecutar en cada navegación
  const gestor = gestionaCargas(usuario);
  const [sp, version] = await Promise.all([props.searchParams, versionVigente()]);
  if (!version) {
    return (
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">Metas vs. real</h1>
        <p className="text-sm text-neutral-500">Todavía no hay una versión de ventas publicada con la cual comparar las metas.</p>
      </div>
    );
  }
  const periodos = version.metadatos.periodos;
  const periodo = leerParams({ periodo: uno(sp.periodo) }, periodos).periodo;
  const meta = periodos.find((p) => p.anio === periodo.anio && p.mes === periodo.mes);
  const [m, subidas] = await Promise.all([
    metasCumplimiento({ version: version.version, periodo }),
    gestor ? subidasDeMetas() : Promise.resolve([]),
  ]);

  const canales = m.disponible ? opcionesMeta(m.acumulado.concat(m.mes), "canal") : [];
  const marcas = m.disponible ? opcionesMeta(m.acumulado.concat(m.mes), "marca") : [];
  const canal = canales.find((c) => c === uno(sp.canal));
  const marca = marcas.find((x) => x === uno(sp.marca));
  const acumulado = uno(sp.tramo) === "acumulado";
  const enlace = (o: { periodo?: string; tramo?: "mes" | "acumulado" }) => {
    const q = new URLSearchParams({ periodo: o.periodo ?? clave(periodo) });
    if (!o.periodo && canal) q.set("canal", canal);
    if (!o.periodo && marca) q.set("marca", marca);
    if ((o.tramo ?? (acumulado ? "acumulado" : "mes")) === "acumulado") q.set("tramo", "acumulado");
    return `/metas?${q}` as const;
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Metas vs. real</h1>
        <p className="text-sm text-neutral-600">
          Lo vendido contra la meta de venta neta · {capital(periodoLargo(periodo))} · versión v{version.version}, corte {fechaCorta(version.fecha_corte)}
        </p>
      </div>

      <Form action="/metas" className="flex flex-wrap items-end gap-3 border border-neutral-200 bg-white p-3 text-sm">
        <label className="space-y-1">
          <span className="block text-xs text-neutral-500">Mes</span>
          <select name="periodo" defaultValue={clave(periodo)} className="block h-9 border border-input bg-background px-2 text-sm">
            {[...periodos].reverse().map((p) => (
              <option key={clave(p)} value={clave(p)}>
                {periodoCorto(p)}{p.cerrado ? "" : " (parcial)"}{p.anio === periodo.anio && !m.meses_meta.includes(p.mes) ? " · sin meta" : ""}
              </option>
            ))}
          </select>
        </label>
        {canales.length > 1 && <Selector nombre="canal" etiqueta="Canal" todos="Todos los canales" opciones={canales} valor={canal} />}
        {marcas.length > 1 && <Selector nombre="marca" etiqueta="Marca" todos="Todas las marcas" opciones={marcas} valor={marca} />}
        {acumulado && <input type="hidden" name="tramo" value="acumulado" />}
        <BotonEnviar pendiente="Cargando…" className="h-9 border border-neutral-300 px-3 text-sm hover:bg-neutral-50">Ver</BotonEnviar>
      </Form>

      {!m.disponible && m.motivo === "sin_meta" && (
        <section className="space-y-2 border border-neutral-200 bg-white p-4 text-sm">
          <h2 className="font-semibold">{capital(periodoLargo(periodo))} no tiene metas cargadas</h2>
          {m.meses_meta.length > 0 ? (
            <p className="text-neutral-600">
              En {periodo.anio} hay metas para:{" "}
              {m.meses_meta.map((mes, i) => {
                const hay = periodos.some((p) => p.anio === periodo.anio && p.mes === mes);
                const txt = mesNombre(mes);
                return (
                  <span key={mes}>
                    {i > 0 && ", "}
                    {hay ? <Link href={enlace({ periodo: clave({ anio: periodo.anio, mes }) })} className="underline underline-offset-2">{txt}</Link> : `${txt} (aún sin ventas publicadas)`}
                  </span>
                );
              })}.
            </p>
          ) : (
            <p className="text-neutral-600">
              {gestor ? "Baja la plantilla, llénala y súbela aquí abajo." : "Las sube quien administra las cargas de BIA Foresight. Cuando estén, aquí verás el cumplimiento."}
            </p>
          )}
        </section>
      )}

      {!m.disponible && m.motivo === "ambito" && (
        <section className="space-y-1 border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <h2 className="font-semibold">Las metas no se pueden comparar con tu ámbito de datos</h2>
          <p>
            Tu acceso está limitado a una parte de la venta (empresa, ruta o canal) y las metas cargadas no vienen separadas así, de modo que
            compararlas daría un cumplimiento equivocado. Si necesitas verlas, pide metas por canal o que revisen tu ámbito.
          </p>
        </section>
      )}

      {m.disponible && (() => {
        const filtro = { canal, marca };
        const tMes = armarTramo(m.mes, m.con_kg, filtro);
        const tAcum = armarTramo(m.acumulado, m.con_kg, filtro);
        const t = acumulado ? tAcum : tMes;
        const mesesAcum = m.meses_acumulado;
        const rangoAcum = mesesAcum.length ? `${capital(mesCorto(mesesAcum[0]))}–${mesCorto(mesesAcum.at(-1)!)} ${periodo.anio}` : `${periodo.anio}`;
        const avisos = [
          meta && !meta.cerrado && `${capital(mesNombre(periodo.mes))} todavía no cierra (hay ventas hasta el ${fechaCorta(meta.ultimo_dia)}) y la meta es del mes completo: el cumplimiento va a subir.`,
          m.meses_sin_venta.length > 0 && `El acumulado no cuenta ${m.meses_sin_venta.map(mesNombre).join(", ")}: ${m.meses_sin_venta.length === 1 ? "tiene meta pero la versión no trae sus ventas" : "tienen meta pero la versión no trae sus ventas"}.`,
          mesesAcum.length > 0 && mesesAcum.length < periodo.mes && m.meses_sin_venta.length === 0 && `El acumulado suma solo los meses con meta (${mesesAcum.map(mesCorto).join(", ")}), no todo el año.`,
          t.realSinMeta > 0 && `Hay ${lempirasCompacto(t.realSinMeta)} vendidos donde no hay meta; no entran en el cumplimiento y aparecen abajo como «Sin meta».`,
          !version.conciliada_bi && "La versión de ventas aún no está conciliada con BI.",
        ].filter((a): a is string => !!a);
        const dims = m.nivel.filter((d) => !(d === "canal" && canal) && !(d === "marca" && marca));
        return (
          <>
            {avisos.length > 0 && (
              <section className="space-y-1 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <h2 className="font-semibold">Ten en cuenta</h2>
                <ul className="list-disc space-y-0.5 pl-5">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>
              </section>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Tarjeta titulo={capital(periodoLargo(periodo))} sub="Meta del mes" t={tMes} />
              <Tarjeta titulo={`Acumulado ${rangoAcum}`} sub={`Meta de ${mesesAcum.length === 1 ? "1 mes" : `${mesesAcum.length} meses`}`} t={tAcum} />
            </div>

            {m.nivel.length > 0 && (
              <section className="border border-neutral-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 p-3">
                  <h2 className="text-sm font-semibold">
                    Cumplimiento {textoNivel(dims.length ? dims : m.nivel)}{canal ? ` · ${canal}` : ""}{marca ? ` · ${marca}` : ""}
                  </h2>
                  <div className="flex text-sm" role="group" aria-label="Tramo">
                    {(["mes", "acumulado"] as const).map((x) => {
                      const activo = (x === "acumulado") === acumulado;
                      return (
                        <Link key={x} href={enlace({ tramo: x })} aria-current={activo ? "true" : undefined}
                          className={`border border-neutral-300 px-3 py-1 first:border-r-0 ${activo ? "bg-neutral-900 text-white" : "hover:bg-neutral-50"}`}>
                          {x === "mes" ? capital(mesNombre(periodo.mes)) : `Acumulado ${rangoAcum}`}
                        </Link>
                      );
                    })}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead className="text-xs text-neutral-500">
                      <tr className="border-b border-neutral-200">
                        {m.nivel.map((d) => <th key={d} className="p-3 text-left font-medium">{capital(d)}</th>)}
                        <th className="p-3 text-right font-medium">Meta</th>
                        <th className="p-3 text-right font-medium">Vendido</th>
                        <th className="p-3 text-left font-medium">Cumplimiento</th>
                        <th className="p-3 text-right font-medium">Diferencia</th>
                        {m.con_kg && <th className="p-3 text-right font-medium">Kg: cumplimiento</th>}
                        <th className="p-3 text-left font-medium">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.filas.map((f) => (
                        <tr key={`${f.canal}|${f.marca}`} className="border-b border-neutral-100 last:border-0">
                          {m.nivel.map((d) => <td key={d} className="p-3">{f[d] ?? "—"}</td>)}
                          <td className="p-3 text-right whitespace-nowrap">{f.meta === null ? "—" : lempiras(f.meta)}</td>
                          <td className="p-3 text-right whitespace-nowrap">{lempiras(f.real)}</td>
                          <td className="p-3"><Barra c={f} /></td>
                          <td className={`p-3 text-right whitespace-nowrap ${f.diferencia === null ? "text-neutral-500" : f.diferencia >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                            {f.diferencia === null ? "—" : `${f.diferencia > 0 ? "+" : ""}${lempiras(f.diferencia)}`}
                          </td>
                          {m.con_kg && <td className="p-3 text-right">{f.kg ? `${textoCumplimiento(f.kg.pct)} · ${kilos(f.kg.real)} de ${kilos(f.kg.meta ?? 0)}` : "—"}</td>}
                          <td className="p-3"><Etiqueta estado={f.estado} /></td>
                        </tr>
                      ))}
                      {t.filas.length === 0 && <tr><td colSpan={8} className="p-3 text-neutral-500">Sin metas ni ventas para esta selección.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <p className="text-xs text-neutral-500">
              Cumplimiento = venta neta facturada / meta. «Cumplida»: 100 % o más; «Cerca»: desde {UMBRAL_CERCA} %; «Por debajo»: menos de {UMBRAL_CERCA} %.
              Metas {textoNivel(m.nivel)}, del archivo {m.carga.nombre_archivo} (subido el {fechaLocal(m.carga.creado_en)}). Compara metas dadas por BIA con
              venta ya facturada; no es un pronóstico.
            </p>
          </>
        );
      })()}

      {gestor && (
        <section className="space-y-4 border border-neutral-200 bg-white p-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">Cargar metas</h2>
            <p className="max-w-prose text-sm text-neutral-600">
              Baja la plantilla, llena la meta de cada mes y súbela. Puedes dejar la meta por canal, agregar la marca, o borrar el canal para dar una sola
              meta por mes; todos los meses de un año deben ir al mismo nivel. Para corregir un mes, vuelve a subirlo: vale la última subida.
            </p>
            <p className="text-sm">
              Plantilla:{" "}
              {[periodos.at(-1)?.anio ?? periodo.anio, (periodos.at(-1)?.anio ?? periodo.anio) + 1].map((a, i) => (
                <span key={a}>{i > 0 && " · "}<a href={`/api/metas/plantilla?anio=${a}`} download className="underline underline-offset-2">{a} (.csv)</a></span>
              ))}
            </p>
          </div>
          <FormMetas />
          {subidas.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-xs font-medium text-neutral-500">Últimas subidas</h3>
              <ul className="space-y-1 text-sm">
                {subidas.map((s) => (
                  <li key={s.id}>
                    {fechaHoraLocal(s.creado_en)} · {s.nombre_archivo} · {conteo(s.filas)} {s.filas === 1 ? "meta" : "metas"} {textoNivel(s.nivel)}
                    {s.con_kg ? ", con kg" : ""}{s.quien ? ` · ${s.quien}` : ""}{s.nota ? ` · «${s.nota}»` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Selector({ nombre, etiqueta, todos, opciones, valor }: { nombre: string; etiqueta: string; todos: string; opciones: string[]; valor: string | undefined }) {
  return (
    <label className="space-y-1">
      <span className="block text-xs text-neutral-500">{etiqueta}</span>
      <select name={nombre} defaultValue={valor ?? ""} className="block h-9 max-w-56 border border-input bg-background px-2 text-sm">
        <option value="">{todos}</option>
        {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

const TONO: Record<EstadoMeta, { barra: string; texto: string; etiqueta: string }> = {
  cumplida: { barra: "bg-emerald-600", texto: "text-emerald-700", etiqueta: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  cerca: { barra: "bg-amber-500", texto: "text-amber-700", etiqueta: "border-amber-300 bg-amber-50 text-amber-900" },
  abajo: { barra: "bg-red-600", texto: "text-red-700", etiqueta: "border-red-300 bg-red-50 text-red-800" },
  sin_meta: { barra: "bg-neutral-300", texto: "text-neutral-500", etiqueta: "border-neutral-300 bg-neutral-50 text-neutral-600" },
};

const Etiqueta = ({ estado }: { estado: EstadoMeta }) => (
  <span className={`inline-block border px-2 py-0.5 text-xs whitespace-nowrap ${TONO[estado].etiqueta}`}>{TEXTO_ESTADO[estado]}</span>
);

/** Barra de 0 a 100 % de la meta, con el porcentaje al lado (el texto lleva el dato; la barra es decorativa). */
function Barra({ c, grande = false }: { c: Cumplimiento; grande?: boolean }) {
  return (
    <div className="flex min-w-36 items-center gap-2">
      <div aria-hidden className={`flex-1 bg-neutral-100 ${grande ? "h-3" : "h-2"}`}>
        <div className={`h-full ${TONO[c.estado].barra}`} style={{ width: `${Math.max(0, Math.min(100, c.pct ?? 0))}%` }} />
      </div>
      {!grande && <span className="w-16 text-right">{textoCumplimiento(c.pct)}</span>}
    </div>
  );
}

function Tarjeta({ titulo, sub, t }: { titulo: string; sub: string; t: Tramo }) {
  const c = t.total;
  return (
    <section className="space-y-3 border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{titulo}</h2>
          <div className="text-xs text-neutral-500">{sub}</div>
        </div>
        <Etiqueta estado={c.estado} />
      </div>
      {c.meta === null ? (
        <p className="text-sm text-neutral-500">Sin meta para esta selección.</p>
      ) : (
        <>
          <div className={`text-3xl font-semibold tabular-nums ${TONO[c.estado].texto}`}>{textoCumplimiento(c.pct)}</div>
          <Barra c={c} grande />
          <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
            <div><dt className="text-xs text-neutral-500">Vendido</dt><dd className="font-medium">{lempirasCompacto(c.real)}</dd></div>
            <div><dt className="text-xs text-neutral-500">Meta</dt><dd className="font-medium">{lempirasCompacto(c.meta)}</dd></div>
            <div>
              <dt className="text-xs text-neutral-500">{(c.diferencia ?? 0) >= 0 ? "Por encima" : "Falta"}</dt>
              <dd className={`font-medium ${(c.diferencia ?? 0) >= 0 ? "text-emerald-700" : "text-red-700"}`}>{lempirasCompacto(Math.abs(c.diferencia ?? 0))}</dd>
            </div>
          </dl>
          {t.totalKg && (
            <p className="text-xs text-neutral-600">
              Kg: {textoCumplimiento(t.totalKg.pct)} · {kilos(t.totalKg.real)} de una meta de {kilos(t.totalKg.meta ?? 0)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
