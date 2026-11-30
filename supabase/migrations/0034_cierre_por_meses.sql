-- Cierre de una carga por meses, para el histórico completo.
--
-- ventas.cerrar_carga recalcula toda la carga en una sola llamada: con el histórico (más de un millón de filas) tarda
-- unos 10 minutos en la nube, más que el límite de la llamada HTTP y casi lo que permite la propia función. El script
-- scripts/ingest.ts quedaba con la carga «con errores» aunque todas las filas estuvieran cargadas.
-- Estas funciones hacen lo mismo mes por mes: cada llamada trabaja unas 50 mil filas, como una carga mensual.
-- La app (cargas del mes) sigue usando ventas.cerrar_carga, que no cambia. El resultado debe ser idéntico por los
-- dos caminos; tests/cargas.test.ts lo comprueba.

/** Meses que tienen filas en la carga. */
create or replace function ventas.meses_de_carga(p_carga uuid) returns table (anio int, mes int)
language sql stable set search_path = '' set statement_timeout = '10min' as $$
  select h.anio, h.mes from ventas.hecho h where h.carga_id = p_carga group by h.anio, h.mes order by 1, 2;
$$;

/** Lo que hace cerrar_carga, para un solo mes de la carga: homologación, totales del mes y resúmenes. Se puede repetir. */
create or replace function ventas.cerrar_carga_mes(p_carga uuid, p_anio int, p_mes int) returns void
language plpgsql set search_path = '' set statement_timeout = '10min' as $$
begin
  perform 1 from ventas.carga where id = p_carga and estado in ('procesando', 'validada') for update;
  if not found then raise exception 'la carga % no existe o no está en proceso', p_carga; end if;

  update ventas.hecho h set canal = ho.valor_homologado
  from ventas.homologacion ho
  where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes and ho.dimension = 'canal' and ho.valor_origen = h.canal_origen
    and h.canal is distinct from ho.valor_homologado;

  delete from ventas.carga_mes where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.carga_mes
  select h.carga_id, h.anio, h.mes, count(*), sum(h.venta_neta), sum(h.kg), count(distinct h.fecha), max(h.fecha),
         count(*) filter (where h.flag_duplicado), count(*) filter (where h.flag_discrepancia),
         coalesce(array_agg(distinct h.canal_origen) filter (where not exists (
           select 1 from ventas.homologacion ho where ho.dimension = 'canal' and ho.valor_origen = h.canal_origen)), '{}')
  from ventas.hecho h where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes
  group by h.carga_id, h.anio, h.mes;

  delete from ventas.resumen_mensual where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.resumen_mensual (carga_id, anio, mes, empresa, canal, ruta, marca, art_codigo, filas, venta_neta, kg, art_descrip)
  select h.carga_id, h.anio, h.mes, h.empresa, h.canal, h.ruta, h.marca, h.art_codigo, count(*), sum(h.venta_neta), sum(h.kg), min(h.art_descrip)
  from ventas.hecho h where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes
  group by h.carga_id, h.anio, h.mes, h.empresa, h.canal, h.ruta, h.marca, h.art_codigo;

  delete from ventas.resumen_cliente_mes where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.resumen_cliente_mes (carga_id, anio, mes, empresa, cliente_codigo, canal, ruta, marca, filas, venta_neta, kg, ultima_venta)
  select h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca,
         count(*), sum(h.venta_neta), sum(h.kg), max(h.fecha) filter (where h.venta_neta > 0)
  from ventas.hecho h where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes
  group by h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca;

  delete from ventas.resumen_cliente_total where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.resumen_cliente_total (carga_id, anio, mes, empresa, cliente_codigo, venta_neta, ultima_venta)
  select r.carga_id, r.anio, r.mes, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
  from ventas.resumen_cliente_mes r where r.carga_id = p_carga and r.anio = p_anio and r.mes = p_mes
  group by r.carga_id, r.anio, r.mes, r.empresa, r.cliente_codigo;
end $$;

/** Último paso: la carga queda «validada» con su periodo. Exige que todos los meses con filas estén cerrados y que no
 * sobre ninguno (por ejemplo, de un cierre anterior con otras filas). */
create or replace function ventas.cerrar_carga_fin(p_carga uuid) returns void
language plpgsql set search_path = '' set statement_timeout = '10min' as $$
begin
  perform 1 from ventas.carga where id = p_carga and estado in ('procesando', 'validada') for update;
  if not found then raise exception 'la carga % no existe o no está en proceso', p_carga; end if;
  if exists (
    select 1 from ventas.meses_de_carga(p_carga) m
    full join (select cm.anio, cm.mes from ventas.carga_mes cm where cm.carga_id = p_carga) c on c.anio = m.anio and c.mes = m.mes
    where m.anio is null or c.anio is null
  ) then
    raise exception 'la carga % tiene meses sin cerrar o meses cerrados que ya no tienen filas', p_carga;
  end if;
  update ventas.carga c set estado = 'validada', error = null, procesado_en = now(), etapa = null, latido_en = null,
    periodo_desde = (select min(make_date(anio, mes, 1)) from ventas.carga_mes where carga_id = p_carga),
    periodo_hasta = (select max(ultimo_dia) from ventas.carga_mes where carga_id = p_carga)
  where c.id = p_carga;
end $$;

revoke execute on function ventas.meses_de_carga(uuid), ventas.cerrar_carga_mes(uuid, int, int), ventas.cerrar_carga_fin(uuid) from public, anon, authenticated;
grant execute on function ventas.meses_de_carga(uuid), ventas.cerrar_carga_mes(uuid, int, int), ventas.cerrar_carga_fin(uuid) to service_role;

notify pgrst, 'reload schema';
