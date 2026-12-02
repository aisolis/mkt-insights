import Link from "next/link";
import { FiltrosPagina } from "@/components/dashboard/filtros-pagina";
import { AvisoEnlace } from "@/components/espera";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requerirAcceso } from "@/lib/auth/acceso";
import { filtroProductos } from "@/lib/dashboard/catalogo";
import {
  armarDesglose, DESGLOSES, INFO_DESGLOSE, leerDesglose, leerOrden, textoConcentracion, textoPct, type Desglose, type Orden,
} from "@/lib/dashboard/desglose";
import { advertencias, leerParams, periodoComparado, queryString } from "@/lib/dashboard/params";
import { capital, conteo, fechaLocal, lempirasCompacto, periodoCorto, periodoLargo } from "@/lib/format";
import { textoAlcance } from "@/lib/semantic/contracts";
import { variacionPorDimension, versionVigente } from "@/lib/semantic/queries";

/** Renglones que se muestran de entrada; «Ver todos» los trae completos hasta MAXIMO (el resto, en la exportación). */
const INICIAL = 50;
const MAXIMO = 1000;

const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)} %`);

/**
 * Desglose de ventas: la venta neta del periodo por marca, categoría, producto, canal, ruta, zona, sucursal o
 * empresa, contra el periodo comparado, con participación y acumulado. Mismos filtros y misma URL que Inicio.
 * Solo agregados (sin clientes): lo ven Estándar y Plus; el ámbito de cada persona lo recorta la base.
 */
export default async function PaginaDesglose(props: PageProps<"/desglose">) {
  const usuario = await requerirAcceso();
  const [version, sp] = await Promise.all([versionVigente(), props.searchParams]);
  if (!version) {
    return <div className="rounded-lg border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">Todavía no hay una versión publicada.</div>;
  }

  const meta = version.metadatos;
  const estado = { ...leerParams(sp, meta.periodos), bloques: undefined }; // las secciones de Inicio no aplican aquí
  const { periodo, filtros } = estado;
  const cmp = periodoComparado(periodo, estado.comparar);
  const por = leerDesglose(sp.por);
  const orden = leerOrden(sp.orden);
  const todo = (Array.isArray(sp.todo) ? sp.todo[0] : sp.todo) === "1";
  const info = INFO_DESGLOSE[por];

  const crudas = await variacionPorDimension({ version: version.version, dimension: info.dimension, periodo, comparar: cmp, filtros });
  const etiquetas = por === "producto" ? new Map(meta.producto.map((p) => [p.codigo, `${p.descripcion} · ${p.codigo}`])) : undefined;
  const r = armarDesglose(crudas, orden, etiquetas);
  const visibles = r.filas.slice(0, todo ? MAXIMO : INICIAL);
  const sinBase = !meta.periodos.some((m) => m.anio === cmp.anio && m.mes === cmp.mes);

  const qs = queryString(estado);
  const enlace = (c: { por?: Desglose; orden?: Orden; todo?: boolean }) => {
    const o = c.orden ?? orden;
    return `/desglose?${qs}&por=${c.por ?? por}${o === "venta" ? "" : `&orden=${o}`}${c.todo ? "&todo=1" : ""}`;
  };
  // Clic en un renglón: Inicio con ese valor como filtro (solo las dimensiones que Inicio sabe filtrar).
  const aInicio = (valor: string) => info.filtro && `/?${queryString({ ...estado, filtros: { ...filtros, [info.filtro]: valor } })}`;
  const concentracion = textoConcentracion(r, por);
  const avisos = advertencias(periodo, cmp, meta.periodos);
  const p = capital(periodoCorto(periodo)), c = capital(periodoCorto(cmp));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Desglose de ventas</h1>
        <p className="text-sm text-neutral-500">
          {capital(periodoLargo(periodo))} vs. {periodoLargo(cmp)} · venta neta por {info.nombre.toLowerCase()} y cuánto pesa en el total
        </p>
        {textoAlcance(version.alcance) && (
          <p role="note" className="max-w-prose text-sm text-amber-900">
            Tu acceso cubre solo {textoAlcance(version.alcance)}: los totales y las participaciones de esta pantalla son de ese ámbito, no de toda BIA.
          </p>
        )}
      </div>

      <FiltrosPagina ruta="/desglose" extra={`por=${por}${orden === "venta" ? "" : `&orden=${orden}`}`} estado={estado} periodos={meta.periodos}
        opciones={{ canal: meta.canal, ruta: meta.ruta, marca: meta.marca }} productos={filtroProductos(version, usuario.id, filtros)} />

      <nav aria-label="Desglosar por" className="flex flex-wrap gap-2 text-sm">
        {DESGLOSES.map((d) => (
          <Link key={d} href={enlace({ por: d })} scroll={false} aria-current={d === por ? "page" : undefined}
            className={`rounded-md border px-3 py-1.5 ${d === por ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 bg-white hover:bg-neutral-100"}`}>
            {INFO_DESGLOSE[d].nombre}<AvisoEnlace />
          </Link>
        ))}
      </nav>

      <section className="rounded-lg border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div>
            <h2 className="font-medium">Venta neta por {info.nombre.toLowerCase()}</h2>
            <p className="text-xs text-neutral-500 tabular-nums">
              Total {lempirasCompacto(r.total.actual)} · {lempirasCompacto(r.total.variacion)} ({textoPct({ pct: r.total.pct, actual: r.total.actual })}) contra {periodoLargo(cmp)}
              {" · "}{conteo(r.filas.length)} {info.plural}
            </p>
            {concentracion && <p className="mt-1 text-sm text-neutral-700">{concentracion}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600">
            <span>
              Ordenar por{" "}
              {orden === "venta" ? <strong className="font-medium text-neutral-900">venta</strong> : <Link href={enlace({ orden: "venta", todo })} scroll={false} className="underline">venta</Link>}
              {" · "}
              {orden === "variacion" ? <strong className="font-medium text-neutral-900">variación</strong> : <Link href={enlace({ orden: "variacion", todo })} scroll={false} className="underline">variación</Link>}
            </span>
            <a href={`/api/exportar/desglose?${qs}&por=${por}`} className="underline">Exportar CSV</a>
            <Link href={`/asistente?${qs}`} className="underline">Preguntar al asistente</Link>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-right">#</TableHead>
                <TableHead>{info.nombre}</TableHead>
                <TableHead className="text-right">{p}</TableHead>
                <TableHead className="text-right">{c}</TableHead>
                <TableHead className="text-right">Variación</TableHead>
                <TableHead className="text-right">%</TableHead>
                <TableHead className="min-w-36">Parte del total</TableHead>
                {orden === "venta" && <TableHead className="text-right">Acumulado</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibles.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-6 text-center text-neutral-400">Sin ventas en {periodoLargo(periodo)} ni en {periodoLargo(cmp)} con estos filtros.</TableCell></TableRow>
              )}
              {visibles.map((f, i) => {
                const destino = aInicio(f.valor);
                const color = f.variacion < 0 ? "text-red-700" : f.variacion > 0 ? "text-emerald-700" : "text-neutral-500";
                return (
                  <TableRow key={f.valor}>
                    <TableCell className="text-right text-neutral-400">{i + 1}</TableCell>
                    <TableCell className="max-w-80 truncate" title={f.etiqueta}>
                      {destino ? <Link href={destino} className="underline decoration-neutral-300 underline-offset-2 hover:decoration-neutral-900" title={`Ver ${f.etiqueta} en Inicio`}>{f.etiqueta}<AvisoEnlace /></Link> : f.etiqueta}
                    </TableCell>
                    <TableCell className="text-right">{lempirasCompacto(f.actual)}</TableCell>
                    <TableCell className="text-right">{lempirasCompacto(f.anterior)}</TableCell>
                    <TableCell className={`text-right ${color}`}>{lempirasCompacto(f.variacion)}</TableCell>
                    <TableCell className={`text-right ${color}`}>{textoPct(f)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div aria-hidden className="h-2 w-20 shrink-0 overflow-hidden rounded bg-neutral-100">
                          <div className="h-full bg-neutral-700" style={{ width: `${Math.max(0, Math.min(1, f.participacion ?? 0)) * 100}%` }} />
                        </div>
                        <span>{pct(f.participacion)}</span>
                      </div>
                    </TableCell>
                    {orden === "venta" && <TableCell className="text-right text-neutral-500">{pct(f.acumulado)}</TableCell>}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {r.filas.length > visibles.length && (
          <p className="mt-3 text-xs text-neutral-600">
            Se muestran {conteo(visibles.length)} de {conteo(r.filas.length)} {info.plural}.{" "}
            {todo
              ? <>El resto está en la <a href={`/api/exportar/desglose?${qs}&por=${por}`} className="underline">exportación</a>.</>
              : <Link href={enlace({ todo: true })} scroll={false} className="font-medium underline">Ver todos<AvisoEnlace /></Link>}
          </p>
        )}
        <p className="mt-3 max-w-prose text-xs text-neutral-500">
          «Parte del total» es la venta del renglón entre la venta del periodo con estos filtros. «Acumulado» suma las partes de mayor a menor venta: muestra cuánto del total
          se concentra en los primeros renglones (se ve al ordenar por venta).{info.filtro && " El nombre lleva a Inicio con ese filtro."}
        </p>
      </section>

      <footer className="space-y-1 text-xs text-neutral-500">
        <p className="tabular-nums">Fuente: cubo de ventas BIA · {version.archivo} · versión v{version.version} publicada {fechaLocal(version.publicado_en)}</p>
        {!version.conciliada_bi && <p className="text-amber-700">Cifras verificadas contra el Excel exportado, todavía no conciliadas con el reporte de BI.</p>}
        {sinBase && <p className="text-amber-700">Sin datos de {periodoLargo(cmp)}: la variación y el % no dicen nada en esta comparación.</p>}
        {avisos.map((a, i) => <p key={`${i}-${a}`} className="text-amber-700">{a}</p>)}
      </footer>
    </div>
  );
}
