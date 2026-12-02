import Link from "next/link";
import { AvisoEnlace } from "@/components/espera";
import { Fragment, Suspense } from "react";
import { AcumuladoKpis, PuenteProductos, RutasAtipicasTabla } from "@/components/dashboard/analisis";
import { CanalChart } from "@/components/dashboard/canal-chart";
import { Filtros } from "@/components/dashboard/filtros";
import { PuenteChart } from "@/components/dashboard/puente-chart";
import { SerieChart, type PuntoSerie } from "@/components/dashboard/serie-chart";
import { Bloque, Cargando, EsqueletoFilas, EsqueletoTarjetas } from "@/components/esqueleto";
import { LimiteSeccion } from "@/components/fallo";
import { KpiCard } from "@/components/kpi-card";
import { Tarjeta as TarjetaMeta } from "@/components/metas/tarjeta";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { avisosPie, mesAnterior, pasosPuente, rangoAcumulado } from "@/lib/dashboard/analisis";
import { advertencias, bloquesVisibles, leerParams, periodoComparado, queryString, type BloqueInicio } from "@/lib/dashboard/params";
import { capital, conteo, fechaLocal, lempirasCompacto, periodoCorto, periodoLargo, precioKg, toneladas } from "@/lib/format";
import {
  textoAlcance, variacionPct, type Acumulado, type Filtros as FiltrosT, type Kpi, type Periodo, type PeriodoMeta, type Puente,
  type RutasAtipicas, type SeriePunto, type VariacionFila, type VersionVigente,
} from "@/lib/semantic/contracts";
import {
  acumuladoAnio, kpiPeriodo, metasCumplimiento, puentePrecioVolumenMezcla, rutasAtipicas, serieMensual, variacionPorDimension, versionVigente,
} from "@/lib/semantic/queries";
import { requerirAcceso } from "@/lib/auth/acceso";
import { metasInicio, type MetasCumplimiento } from "@/lib/metas/cumplimiento";
import { filtroProductos } from "@/lib/dashboard/catalogo";

export default async function Inicio(props: PageProps<"/">) {
  const usuario = await requerirAcceso(); // el layout no se vuelve a ejecutar en cada navegación
  const version = await versionVigente();
  if (!version) return <SinVersion />;

  const meta = version.metadatos;
  const estado = leerParams(await props.searchParams, meta.periodos);
  const { periodo, filtros } = estado;
  const cmp = periodoComparado(periodo, estado.comparar);
  const otra = periodoComparado(periodo, estado.comparar === "anio" ? "anterior" : "anio");
  const v = version.version;

  // Sin datos del mes comparado no hay variación que explicar: un solo aviso arriba en vez de barras contra L 0.
  // Sale de los metadatos de la versión, no de una consulta, así que se sabe antes de pedir las cifras.
  const hayDatos = (p: { anio: number; mes: number }) => meta.periodos.some((m) => m.anio === p.anio && m.mes === p.mes);
  const sinBase = !hayDatos(cmp);
  const alternativa = sinBase && hayDatos(otra) ? otra : null;

  // Todas las cifras salen de las funciones SQL de la versión publicada; aquí solo se presentan.
  // Cada consulta arranca una sola vez, aquí, en paralelo; cada sección espera solo las suyas y aparece en cuanto
  // llegan (las que comparten cifras, como los KPI y el pie, reciben la misma promesa).
  // Una sección que la persona ocultó tampoco se pide. Los indicadores del periodo se piden siempre: de ahí sale la
  // cobertura de rutas del pie. El acumulado (la consulta más pesada de Inicio) solo si su sección se ve: sus avisos
  // hablan del acumulado y van al pie solo junto con ella (avisosPie en analisis.ts).
  const visibles = bloquesVisibles(estado);
  const ve = (b: BloqueInicio) => visibles.includes(b);
  const anterior = mesAnterior(periodo);
  const kpi = kpiPeriodo({ version: v, periodo, comparar: cmp, filtros });
  const kpiOtra = ve("indicadores") ? kpiPeriodo({ version: v, periodo, comparar: otra, filtros }) : null;
  const serie = ve("serie") ? serieMensual({ version: v, anio: periodo.anio, filtros }) : null;
  const serieAnt = ve("serie") ? serieMensual({ version: v, anio: periodo.anio - 1, filtros }) : null;
  // G13: metas de venta del mes y del acumulado (0048_metas.sql). Sin metas cargadas la sección no aparece.
  const metas = ve("metas") ? metasCumplimiento({ version: v, periodo }) : null;
  // G9: análisis comercial (0014_analisis.sql).
  const acumulado = ve("acumulado") ? acumuladoAnio({ version: v, periodo, filtros }) : null;
  const atipicas = ve("atipicas") ? rutasAtipicas({ version: v, periodo, filtros, limite: 10 }) : null;
  // Sin base estas tres secciones no se muestran: no se piden (una promesa que nadie espera ocultaría su error).
  const canales = sinBase || !ve("canal") ? null : variacionPorDimension({ version: v, dimension: "canal", periodo, comparar: cmp, filtros });
  // Por ruta completa (todas sus ventas, en cualquier canal): la misma cifra que «Rutas fuera de lo normal» y el resumen del mes.
  const rutas = sinBase || !ve("rutas") ? null : variacionPorDimension({ version: v, dimension: "ruta", periodo, comparar: cmp, filtros });
  const puente = sinBase || !ve("puente") ? null : puentePrecioVolumenMezcla({ version: v, periodo, comparar: cmp, filtros, limite: 5 });

  // Los enlaces al asistente y a la exportación llevan periodo y filtros, no el arreglo de secciones de esta pantalla.
  const qs = queryString({ ...estado, bloques: undefined });
  const contra = periodoLargo(cmp);
  const contraOtra = periodoLargo(otra);
  const avisosBase = advertencias(periodo, cmp, meta.periodos);

  // Cada sección, lista para dibujarse. null: la persona la ocultó, o no hay contra qué comparar. Las de medio ancho
  // se acomodan de dos en dos cuando quedan seguidas.
  const secciones: Record<BloqueInicio, { medio?: boolean; nodo: React.ReactNode } | null> = {
    indicadores: kpiOtra && {
      nodo: (
        <LimiteSeccion titulo="Indicadores del periodo">
          <Suspense fallback={<Cargando etiqueta="Cargando indicadores…"><EsqueletoTarjetas /></Cargando>}>
            <Kpis kpi={kpi} kpiOtra={kpiOtra} contra={contra} contraOtra={contraOtra} />
          </Suspense>
        </LimiteSeccion>
      ),
    },
    metas: metas && {
      nodo: (
        // Sin esqueleto: mientras BIA no cargue metas la sección no existe, y no debe asomar para luego desaparecer.
        <LimiteSeccion titulo="Metas del mes">
          <Suspense fallback={null}>
            <MetasSeccion metas={metas} periodo={periodo} filtros={filtros} parcial={meta.periodos.some((p) => p.anio === periodo.anio && p.mes === periodo.mes && !p.cerrado)} />
          </Suspense>
        </LimiteSeccion>
      ),
    },
    acumulado: acumulado && {
      nodo: (
        <Seccion titulo={`Acumulado del año · ${rangoAcumulado(periodo.anio, periodo.mes)}`}
          detalle={`Enero a ${periodoLargo(periodo)} contra el mismo tramo de ${periodo.anio - 1}`}
          accion={<Preguntar qs={qs} sobre="acumulado" />}>
          <LimiteSeccion>
            <Suspense fallback={<Cargando etiqueta="Cargando acumulado del año…"><EsqueletoTarjetas /></Cargando>}>
              <AcumuladoSeccion acumulado={acumulado} />
            </Suspense>
          </LimiteSeccion>
        </Seccion>
      ),
    },
    serie: serie && serieAnt && {
      medio: true,
      nodo: (
        <Seccion titulo={`Venta neta mensual ${periodo.anio}`} detalle={`L millones · línea punteada: ${periodo.anio - 1}`}
          accion={<Preguntar qs={qs} sobre="serie" />}>
          <LimiteSeccion>
            <Suspense fallback={<Cargando etiqueta="Cargando venta mensual…"><Bloque className="h-64 w-full" /></Cargando>}>
              <SerieSeccion serie={serie} serieAnt={serieAnt} periodo={periodo} periodos={meta.periodos} />
            </Suspense>
          </LimiteSeccion>
        </Seccion>
      ),
    },
    canal: canales && {
      medio: true,
      nodo: (
        <LimiteSeccion titulo={`Variación por canal vs. ${contra}`}>
          <Suspense fallback={
            <Seccion titulo={`Variación por canal vs. ${contra}`} accion={<Preguntar qs={qs} sobre="canal" />}>
              <Cargando etiqueta="Cargando variación por canal…"><Bloque className="h-48 w-full" /></Cargando>
            </Seccion>
          }>
            <CanalSeccion canales={canales} contra={contra} qs={qs} />
          </Suspense>
        </LimiteSeccion>
      ),
    },
    rutas: rutas && {
      nodo: (
        <Seccion titulo="Rutas que más contribuyen a la variación" detalle="Cada ruta completa, con todas sus ventas en cualquier canal · las 10 que más cambiaron"
          accion={<div className="flex flex-wrap justify-end gap-x-4 gap-y-1"><Preguntar qs={qs} sobre="rutas" /><Link href={`/desglose?${qs}&por=ruta&orden=variacion`} className="shrink-0 text-xs text-neutral-600 underline">Ver todas</Link><a href={`/api/exportar/rutas?${qs}`} className="shrink-0 text-xs text-neutral-600 underline">Exportar ruta × canal</a></div>}>
          <LimiteSeccion>
            <Suspense fallback={<Cargando etiqueta="Cargando rutas…"><EsqueletoFilas filas={10} /></Cargando>}>
              <RutasSeccion rutas={rutas} periodo={periodo} cmp={cmp} contra={contra} />
            </Suspense>
          </LimiteSeccion>
        </Seccion>
      ),
    },
    puente: puente && {
      nodo: (
        <LimiteSeccion titulo={`Precio, volumen y mezcla vs. ${contra}`}>
          <Suspense fallback={
            <Seccion titulo={`Precio, volumen y mezcla vs. ${contra}`} accion={<Preguntar qs={qs} sobre="precio" />}>
              <Cargando etiqueta="Cargando precio, volumen y mezcla…">
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-2"><Bloque className="h-48 w-full" /><EsqueletoFilas filas={5} /></div>
              </Cargando>
            </Seccion>
          }>
            <PuenteSeccion puente={puente} periodo={periodo} cmp={cmp} contra={contra} qs={qs} />
          </Suspense>
        </LimiteSeccion>
      ),
    },
    atipicas: atipicas && {
      nodo: (
        <Seccion titulo="Rutas fuera de lo normal"
          detalle={`Cambio de ${periodoLargo(periodo)} contra ${periodoLargo(anterior)}, comparado con lo que cada ruta suele moverse en los 12 meses anteriores`}
          accion={<Preguntar qs={qs} sobre="atipicas" />}>
          <LimiteSeccion>
            <Suspense fallback={<Cargando etiqueta="Cargando rutas fuera de lo normal…"><EsqueletoFilas filas={5} /></Cargando>}>
              <AtipicasSeccion atipicas={atipicas} periodo={periodo} anterior={anterior} />
            </Suspense>
          </LimiteSeccion>
        </Seccion>
      ),
    },
  };
  const filas: { clave: string; nodos: { id: BloqueInicio; nodo: React.ReactNode }[]; medio: boolean }[] = [];
  for (const id of visibles) {
    const sec = secciones[id];
    if (!sec) continue;
    const ultima = filas.at(-1);
    if (sec.medio && ultima?.medio && ultima.nodos.length < 2) ultima.nodos.push({ id, nodo: sec.nodo });
    else filas.push({ clave: id, nodos: [{ id, nodo: sec.nodo }], medio: !!sec.medio });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Desempeño comercial</h1>
        <p className="text-sm text-neutral-500">{subtitulo(periodo, cmp, filtros, meta.producto, !!version.alcance?.canal?.length)}</p>
        {textoAlcance(version.alcance) && (
          <p role="note" className="max-w-prose text-sm text-amber-900">
            Tu acceso cubre solo {textoAlcance(version.alcance)}: todas las cifras, totales y comparaciones de esta pantalla son de ese ámbito, no de toda BIA.
          </p>
        )}
      </div>

      {/* Solo lo que usan los filtros: el catálogo de productos se carga una vez en el navegador. */}
      <Filtros estado={estado} periodos={meta.periodos} opciones={{ canal: meta.canal, ruta: meta.ruta, marca: meta.marca }}
        productos={filtroProductos(version, usuario.id, filtros)} />

      {sinBase && (
        <section role="note" aria-labelledby="sin-base" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <h2 id="sin-base" className="font-medium">No hay contra qué comparar</h2>
          <p className="mt-1 max-w-prose">
            {capital(periodoLargo(cmp))} no tiene datos en esta versión (la historia empieza en {periodoLargo(meta.periodos[0])}), así que no se muestran la variación
            por canal, las rutas que más contribuyen ni el puente de precio, volumen y mezcla.
            {alternativa && <> <Link href={`/?${queryString({ ...estado, comparar: estado.comparar === "anio" ? "anterior" : "anio" })}`} className="font-medium underline underline-offset-2">Comparar con {periodoLargo(alternativa)}<AvisoEnlace /></Link>.</>}
          </p>
        </section>
      )}

      {filas.map((fila) => fila.nodos.length === 2
        ? <div key={fila.clave} className="grid grid-cols-1 gap-4 xl:grid-cols-2">{fila.nodos.map((n) => <Fragment key={n.id}>{n.nodo}</Fragment>)}</div>
        : <Fragment key={fila.clave}>{fila.nodos[0].nodo}</Fragment>)}

      <LimiteSeccion alcance="pie">
        <Suspense fallback={<Cargando etiqueta="Cargando fuente de las cifras…"><Bloque className="h-3 w-full max-w-2xl" /></Cargando>}>
          <Pie version={version} kpi={kpi} acumulado={acumulado} avisosBase={avisosBase} sinBase={sinBase} cmp={cmp} />
        </Suspense>
      </LimiteSeccion>
    </div>
  );
}

// Secciones que esperan sus cifras. Un rechazo no se atrapa aquí: sube al <LimiteSeccion> que envuelve cada una, que
// pone «No se pudo cargar esta sección» en su lugar (nunca una cifra en cero) y deja en pie el resto de Inicio. Una
// promesa compartida (el KPI de los indicadores y del pie) falla en cada lugar que la espera.

async function Kpis({ kpi: kpiP, kpiOtra: kpiOtraP, contra, contraOtra }: { kpi: Promise<Kpi>; kpiOtra: Promise<Kpi>; contra: string; contraOtra: string }) {
  const [kpi, kpiOtra] = await Promise.all([kpiP, kpiOtraP]);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard titulo="Venta neta" valor={lempirasCompacto(kpi.venta_neta)} variaciones={vars(kpi, kpiOtra, "venta_neta", contra, contraOtra)} />
      <KpiCard titulo="Volumen" valor={toneladas(kpi.kg)} sufijo="t" variaciones={vars(kpi, kpiOtra, "kg", contra, contraOtra)} />
      <KpiCard titulo="Precio promedio" valor={precioKg(kpi.precio_kg)} sufijo="/kg" variaciones={vars(kpi, kpiOtra, "precio_kg", contra, contraOtra)} />
      <KpiCard titulo="Clientes con compra" valor={conteo(kpi.clientes_con_compra)} variaciones={vars(kpi, kpiOtra, "clientes_con_compra", contra, contraOtra)} />
    </div>
  );
}

/** Metas del mes y del acumulado con los filtros de Inicio (G13). Sin metas, nada; con un filtro que las metas no traen, se dice. */
async function MetasSeccion({ metas, periodo, filtros, parcial }: { metas: Promise<MetasCumplimiento>; periodo: Periodo; filtros: FiltrosT; parcial: boolean }) {
  const m = metasInicio(await metas, filtros);
  if (m.tipo === "oculto") return null;
  const q = new URLSearchParams({ periodo: `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}` });
  if (m.tipo === "ok" && m.filtro.canal) q.set("canal", m.filtro.canal);
  if (m.tipo === "ok" && m.filtro.marca) q.set("marca", m.filtro.marca);
  const detalle = <Link href={`/metas?${q}`} className="shrink-0 text-xs text-neutral-600 underline">Ver detalle</Link>;
  if (m.tipo === "sin_comparar") {
    return <Seccion titulo="Metas del mes" accion={detalle}><p className="max-w-prose text-sm text-neutral-600">{m.motivo}</p></Seccion>;
  }
  const meses = m.mesesAcumulado;
  const seleccion = [m.filtro.canal, m.filtro.marca].filter(Boolean).join(" · ");
  return (
    <Seccion titulo={`Metas del mes${seleccion ? ` · ${seleccion}` : ""}`}
      detalle={`Venta neta facturada contra la meta${parcial ? ` · ${periodoLargo(periodo)} aún no cierra y la meta es del mes completo` : ""}`}
      accion={detalle}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TarjetaMeta titulo={capital(periodoLargo(periodo))} sub="Meta del mes" t={m.mes} />
        <TarjetaMeta titulo={`Acumulado ${meses.length ? rangoAcumulado(periodo.anio, meses.at(-1)!) : periodo.anio}`}
          sub={`Meta de ${meses.length === 1 ? "1 mes" : `${meses.length} meses`}${meses.length && meses.length < meses.at(-1)! ? " (solo los que tienen meta)" : ""}`} t={m.acumulado} />
      </div>
    </Seccion>
  );
}

async function AcumuladoSeccion({ acumulado }: { acumulado: Promise<Acumulado> }) {
  return <AcumuladoKpis a={await acumulado} />;
}

async function SerieSeccion({ serie: serieP, serieAnt: serieAntP, periodo, periodos }: {
  serie: Promise<SeriePunto[]>; serieAnt: Promise<SeriePunto[]>; periodo: Periodo; periodos: PeriodoMeta[];
}) {
  const [serie, serieAnt] = await Promise.all([serieP, serieAntP]);
  const puntos: PuntoSerie[] = Array.from({ length: 12 }, (_, i) => i + 1)
    .map((mes) => ({
      mes,
      actual: serie.find((p) => p.mes === mes)?.venta_neta ?? null,
      anterior: serieAnt.find((p) => p.mes === mes)?.venta_neta ?? null,
      parcial: periodos.some((p) => p.anio === periodo.anio && p.mes === mes && !p.cerrado),
    }))
    .filter((p) => p.actual !== null || p.anterior !== null);
  return <SerieChart datos={puntos} anio={periodo.anio} mesSeleccionado={periodo.mes} />;
}

async function CanalSeccion({ canales: canalesP, contra, qs }: { canales: Promise<VariacionFila[]>; contra: string; qs: string }) {
  const canales = await canalesP;
  const totalCanal = canales.reduce((s, f) => s + f.variacion, 0);
  return (
    <Seccion titulo={`Variación por canal vs. ${contra}`} detalle={`Total: ${lempirasCompacto(totalCanal)}`}
      accion={<Preguntar qs={qs} sobre="canal" />}>
      <CanalChart filas={canales} />
    </Seccion>
  );
}

async function RutasSeccion({ rutas: rutasP, periodo, cmp, contra }: { rutas: Promise<VariacionFila[]>; periodo: Periodo; cmp: Periodo; contra: string }) {
  const rutas = await rutasP;
  const principales = [...rutas].sort((a, b) => Math.abs(b.variacion) - Math.abs(a.variacion) || a.valor.localeCompare(b.valor)).slice(0, 10);
  return (
    <Table className="tabular-nums">
      <TableHeader>
        <TableRow>
          <TableHead>Ruta</TableHead>
          <TableHead className="text-right">{capital(periodoCorto(periodo))}</TableHead>
          <TableHead className="text-right">{capital(periodoCorto(cmp))}</TableHead>
          <TableHead className="text-right">Variación</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {principales.length === 0 && (
          <TableRow><TableCell colSpan={4} className="py-6 text-center text-neutral-400">Sin ventas en {periodoLargo(periodo)} ni en {contra} con estos filtros.</TableCell></TableRow>
        )}
        {principales.map((r) => (
          <TableRow key={r.valor}>
            <TableCell className="max-w-80 truncate" title={r.valor}>{r.valor}</TableCell>
            <TableCell className="text-right">{lempirasCompacto(r.actual)}</TableCell>
            <TableCell className="text-right">{lempirasCompacto(r.anterior)}</TableCell>
            <TableCell className={`text-right ${r.variacion < 0 ? "text-red-700" : "text-emerald-700"}`}>{lempirasCompacto(r.variacion)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

async function PuenteSeccion({ puente: puenteP, periodo, cmp, contra, qs }: { puente: Promise<Puente>; periodo: Periodo; cmp: Periodo; contra: string; qs: string }) {
  const puente = await puenteP;
  return (
    <Seccion titulo={`Precio, volumen y mezcla vs. ${contra}`}
      detalle={`${lempirasCompacto(puente.venta_neta_cmp)} → ${lempirasCompacto(puente.venta_neta)} · cada renglón explica una parte de la variación`}
      accion={<Preguntar qs={qs} sobre="precio" />}>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PuenteChart pasos={pasosPuente(puente, periodo, cmp)} total={puente.variacion} />
        <PuenteProductos p={puente} periodo={periodo} comparado={cmp} />
      </div>
    </Seccion>
  );
}

async function AtipicasSeccion({ atipicas: atipicasP, periodo, anterior }: { atipicas: Promise<RutasAtipicas>; periodo: Periodo; anterior: Periodo }) {
  const atipicas = await atipicasP;
  return (
    <>
      <RutasAtipicasTabla r={atipicas} periodo={periodo} anterior={anterior} />
      {atipicas.rutas_pequenas + atipicas.rutas_sin_historia > 0 && (
        <p className="mt-2 text-xs text-neutral-500 tabular-nums">
          Se evaluaron {atipicas.rutas_evaluadas} rutas. Quedan fuera {atipicas.rutas_pequenas} rutas chicas (promedio menor a {lempirasCompacto(atipicas.umbral_promedio)} al mes)
          y {atipicas.rutas_sin_historia} sin historia suficiente o sin venta el mes anterior.
        </p>
      )}
    </>
  );
}

function vars(kpi: Kpi, otra: Kpi, campo: "venta_neta" | "kg" | "precio_kg" | "clientes_con_compra", contra: string, contraOtra: string) {
  const pct = (k: Kpi) => {
    const actual = k[campo], base = k[`${campo}_cmp`];
    return actual === null || base === null ? null : variacionPct(actual, base);
  };
  return [{ pct: pct(kpi), contra }, { pct: pct(otra), contra: contraOtra }];
}

function subtitulo(periodo: { anio: number; mes: number }, cmp: { anio: number; mes: number }, f: FiltrosT, productos: VersionVigente["metadatos"]["producto"], conAlcance = false) {
  const partes = [`${capital(periodoLargo(periodo))} vs. ${periodoLargo(cmp)}`, "Honduras", f.canal ?? (conAlcance ? "los canales de tu acceso" : "todos los canales")];
  if (f.ruta) partes.push(`ruta ${f.ruta}`);
  if (f.marca) partes.push(`marca ${f.marca}`);
  if (f.art_codigo) partes.push(productos.find((p) => p.codigo === f.art_codigo)?.descripcion ?? `producto ${f.art_codigo}`);
  return partes.join(" · ");
}

function Seccion({ titulo, detalle, accion, children }: { titulo: string; detalle?: string; accion?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-medium">{titulo}</h2>
          {detalle && <p className="text-xs text-neutral-500 tabular-nums">{detalle}</p>}
        </div>
        {accion}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Abre el asistente con los mismos filtros (G4 los hereda de la URL). */
function Preguntar({ qs, sobre }: { qs: string; sobre: string }) {
  return <Link href={`/asistente?${qs}&sobre=${sobre}`} className="shrink-0 text-xs text-neutral-600 underline">Preguntar al asistente</Link>;
}

/**
 * Pie con la fuente: espera los KPI (cobertura de rutas) y, si su sección se ve, el acumulado (sus avisos se suman
 * a los del periodo). Con el acumulado oculto (null) no lo espera ni muestra sus avisos.
 */
async function Pie({ version, kpi: kpiP, acumulado: acumuladoP, avisosBase, sinBase, cmp }: {
  version: VersionVigente; kpi: Promise<Kpi>; acumulado: Promise<Acumulado> | null; avisosBase: string[]; sinBase: boolean; cmp: Periodo;
}) {
  const [kpi, acumulado] = await Promise.all([kpiP, acumuladoP]);
  const avisos = avisosPie(avisosBase, acumulado, version.metadatos.periodos, sinBase, cmp);
  return (
    <footer className="space-y-1 text-xs text-neutral-500">
      <p className="tabular-nums">
        Fuente: cubo de ventas BIA · {version.archivo} · versión v{version.version} publicada {fechaLocal(version.publicado_en)} · cobertura {kpi.rutas_con_venta}/{kpi.rutas_total} rutas con venta en el periodo
      </p>
      {!version.conciliada_bi && <p className="text-amber-700">Cifras verificadas contra el Excel exportado, todavía no conciliadas con el reporte de BI.</p>}
      {avisos.map((a, i) => <p key={`${i}-${a}`} className="text-amber-700">{a}</p>)}
    </footer>
  );
}

function SinVersion() {
  return (
    <div className="rounded-lg border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">
      Todavía no hay una versión publicada. Carga el Excel (<code>npm run ingest</code>) y publícalo (<code>npm run publicar</code>).
    </div>
  );
}
