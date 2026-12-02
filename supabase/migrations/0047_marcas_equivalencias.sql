-- Equivalencias de marca: un solo nombre para la misma marca (mismo patrón que la homologación de canales, 0001/0016).
--
-- Entre marzo y abril de 2025 la venta de café pasó de GKSA a MCM y la marca cambió de nombre: «Cafe Oro» → «ORO»,
-- «Cafe Rey» → «REY», «Cafe Corona» → «CORONA», «Cafe Mi Delicia» → «MI DELICIA», «Cafe Indio» → «EL INDIO». Con dos
-- nombres, 2026 contra 2025 por marca mostraba un crecimiento falso. (Los códigos de artículo tampoco coinciden: eso
-- no se arregla aquí.)
--
-- 1. ventas.homologacion acepta dimension = 'marca' y guarda las 5 equivalencias. La pantalla de homologación, la
--    bitácora que muestra y ventas.canales_pendientes_homologar leen solo dimension = 'canal': no cambian.
-- 2. ventas.hecho.marca_origen (anulable): el nombre con que llegó la marca cuando se cambió; null = no se cambió.
-- 3. Cargas futuras: la ingesta (src/lib/cargas/ingesta.ts) aplica la equivalencia al leer cada fila, igual que la de
--    canal, y guarda marca_origen; ventas.cerrar_carga y ventas.cerrar_carga_mes la vuelven a aplicar al cerrar (por si
--    se guardó una equivalencia mientras la carga se procesaba), junto a la de canal. ventas.insertar_lote copia
--    marca_origen. Ninguna firma cambia.
-- 4. EXCEPCIÓN DELIBERADA a «los meses publicados no se tocan» (0016): por pedido del dueño, esta migración aplica las
--    equivalencias UNA vez a todo lo ya cargado, publicado o no: líneas de ventas.hecho con las 5 marcas viejas (solo
--    esas filas; busca por el índice (marca, art_codigo), no recorre la tabla), y en cada carga y mes afectados vuelve a
--    calcular, desde las líneas, las filas de esas marcas en ventas.resumen_mensual, ventas.resumen_cliente_mes y
--    ventas.resumen_cliente_dim (dim = 'marca'). Recalcular y no sumar: donde el nombre nuevo choca con el viejo en la
--    misma llave las filas se agregan, y los clientes por marca de los meses en que conviven los dos nombres (marzo a
--    agosto de 2025) se cuentan sin repetir. No cambian: totales por mes (ventas.carga_mes), ventas.resumen_cliente_total,
--    ventas.clientes_acumulado ni la huella de aprobación (ninguno depende de la marca); tampoco venta, kg ni filas por
--    mes, empresa o canal. La lista de marcas de los metadatos de cada versión (filtros de la app y del asistente) se
--    corrige con los nombres nuevos. Cada equivalencia deja su fila en ventas.homologacion_cambio con las cargas y meses
--    que cambió, publicados incluidos.
-- 5. Idempotente: otra corrida no encuentra filas con marcas viejas y no escribe nada (ni bitácora).
--
-- Medido en local con el histórico real (1.07 M de líneas, una versión publicada): 12 676 líneas renombradas en 8 meses
-- de 2025 (0.5 s, por índice); con los resúmenes, la migración completa tarda 3 a 5 s. La única espera de bloqueo
-- relevante es la de «add column» en ventas.hecho (instantánea, pero necesita que no haya lecturas largas en curso):
-- lock_timeout la corta en vez de dejar en cola a las lecturas de la app. Después conviene
-- «vacuum (analyze) ventas.hecho, ventas.resumen_mensual, ventas.resumen_cliente_mes, ventas.resumen_cliente_dim»
-- (fuera de la migración: no corre en una transacción) para limpiar las filas reemplazadas.

set local statement_timeout = '30min';
set local lock_timeout = '30s';

-- 1. Dimensión marca ---------------------------------------------------------------------------------------------
alter table ventas.homologacion drop constraint if exists homologacion_dimension_check;
alter table ventas.homologacion add constraint homologacion_dimension_check
  check (dimension in ('canal', 'grupo', 'subgrupo', 'sucursal', 'marca'));

-- 2. Valor original ----------------------------------------------------------------------------------------------
alter table ventas.hecho add column if not exists marca_origen text;
comment on column ventas.hecho.marca_origen is 'Marca tal como llegó en el archivo cuando una equivalencia (ventas.homologacion, dimension = ''marca'') la cambió; null = no se cambió.';

-- 3. Cargas futuras ----------------------------------------------------------------------------------------------
-- Igual que en 0023, más marca_origen.
create or replace function ventas.insertar_lote(p_carga uuid, p_intento int, p_filas jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  if not interno.es_dueno_carga(p_carga, p_intento) then return false; end if;
  insert into ventas.hecho (carga_id, hoja, fila_origen, fecha, anio, mes, ruta, empresa, marca, marca_origen, categoria, proveedor, cliente_codigo,
    cliente_nombre, zona, documento, grupo, canal_origen, canal, art_codigo, art_descrip, cantidad, venta_bruta, descuentos, venta_neta,
    kg, fardos_caja, subgrupo, sucursal, flag_duplicado, flag_discrepancia, flag_fecha_serial)
  select p_carga, r.hoja, r.fila_origen, r.fecha, r.anio, r.mes, r.ruta, r.empresa, r.marca, r.marca_origen, r.categoria, r.proveedor, r.cliente_codigo,
    r.cliente_nombre, r.zona, r.documento, r.grupo, r.canal_origen, r.canal, r.art_codigo, r.art_descrip, r.cantidad, r.venta_bruta,
    r.descuentos, r.venta_neta, r.kg, r.fardos_caja, r.subgrupo, r.sucursal, r.flag_duplicado, r.flag_discrepancia, r.flag_fecha_serial
  from jsonb_populate_recordset(null::ventas.hecho, p_filas) r;
  return true;
end $$;

-- Igual que en 0016, más la equivalencia de marca. Se busca por el nombre que trae la línea (índice (marca, art_codigo)):
-- una línea ya cambiada tiene el nombre nuevo y no vuelve a entrar.
create or replace function ventas.cerrar_carga(p_carga uuid) returns void
language plpgsql set statement_timeout = '10min' as $$
begin
  update ventas.hecho h set canal = ho.valor_homologado
  from ventas.homologacion ho
  where h.carga_id = p_carga and ho.dimension = 'canal' and ho.valor_origen = h.canal_origen
    and h.canal is distinct from ho.valor_homologado;
  update ventas.hecho h set marca = ho.valor_homologado, marca_origen = coalesce(h.marca_origen, h.marca)
  from ventas.homologacion ho
  where h.carga_id = p_carga and ho.dimension = 'marca' and h.marca = ho.valor_origen and h.marca <> ho.valor_homologado;
  perform ventas._resumir_carga(p_carga);
  perform ventas._llenar_resumen(p_carga);
  update ventas.carga c set estado = 'validada', error = null, procesado_en = now(),
    periodo_desde = (select min(make_date(anio, mes, 1)) from ventas.carga_mes where carga_id = p_carga),
    periodo_hasta = (select max(ultimo_dia) from ventas.carga_mes where carga_id = p_carga)
  where c.id = p_carga;
end $$;

-- Igual que en 0036, más la equivalencia de marca.
create or replace function ventas.cerrar_carga_mes(p_carga uuid, p_anio int, p_mes int) returns void
language plpgsql set search_path = '' set statement_timeout = '10min' as $$
begin
  perform 1 from ventas.carga where id = p_carga and estado in ('procesando', 'validada') for update;
  if not found then raise exception 'la carga % no existe o no está en proceso', p_carga; end if;

  update ventas.hecho h set canal = ho.valor_homologado
  from ventas.homologacion ho
  where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes and ho.dimension = 'canal' and ho.valor_origen = h.canal_origen
    and h.canal is distinct from ho.valor_homologado;
  update ventas.hecho h set marca = ho.valor_homologado, marca_origen = coalesce(h.marca_origen, h.marca)
  from ventas.homologacion ho
  where h.carga_id = p_carga and h.anio = p_anio and h.mes = p_mes and ho.dimension = 'marca' and h.marca = ho.valor_origen
    and h.marca <> ho.valor_homologado;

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

  delete from ventas.resumen_cliente_dim where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.resumen_cliente_dim (carga_id, anio, mes, dim, valor, empresa, cliente_codigo, venta_neta, ultima_venta)
  select r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
  from ventas.resumen_cliente_mes r
  cross join lateral (values ('canal', r.canal), ('ruta', r.ruta), ('marca', r.marca)) d(dim, valor)
  where r.carga_id = p_carga and r.anio = p_anio and r.mes = p_mes
  group by r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo
  order by 1, 2, 3, 4, 5, 6, 7;  -- en el orden de la llave: las filas de un canal, ruta o marca quedan juntas
end $$;

-- 4. Las equivalencias y su aplicación única a lo ya cargado --------------------------------------------------------
do $$
declare
  nota constant text := 'Migración 0047: aplicada una vez a todas las cargas, incluidos meses publicados (excepción deliberada a «los meses publicados no se tocan»).';
  creadas text[];
  m record;
  marcas text[];
begin
  with nuevas as (
    insert into ventas.homologacion (dimension, valor_origen, valor_homologado, revisar) values
      ('marca', 'Cafe Oro', 'ORO', false),
      ('marca', 'Cafe Rey', 'REY', false),
      ('marca', 'Cafe Corona', 'CORONA', false),
      ('marca', 'Cafe Mi Delicia', 'MI DELICIA', false),
      ('marca', 'Cafe Indio', 'EL INDIO', false)
    on conflict (dimension, valor_origen) do nothing
    returning valor_origen
  )
  select coalesce(array_agg(valor_origen), '{}') into creadas from nuevas;

  -- Líneas con un nombre viejo: solo esas (índice (marca, art_codigo); sin él el planificador podría recorrer la tabla
  -- si sus estadísticas están viejas).
  perform set_config('enable_seqscan', 'off', true);
  create temp table _marca_0047 on commit drop as
  with u as (
    update ventas.hecho h set marca = ho.valor_homologado, marca_origen = coalesce(h.marca_origen, h.marca)
    from ventas.homologacion ho
    where ho.dimension = 'marca' and h.marca = ho.valor_origen and h.marca <> ho.valor_homologado
    returning h.carga_id, h.anio, h.mes, h.marca_origen origen, h.marca destino
  )
  select carga_id, anio, mes, origen, destino, count(*) filas from u group by 1, 2, 3, 4, 5;
  perform set_config('enable_seqscan', 'on', true);

  -- Cada carga y mes con líneas cambiadas (y ya cerrado): las filas de esas marcas en los resúmenes se vuelven a
  -- calcular desde las líneas, como en ventas.cerrar_carga_mes pero solo para esas marcas.
  for m in
    select x.carga_id, x.anio, x.mes, array_agg(distinct x.origen) || array_agg(distinct x.destino) marcas
    from _marca_0047 x
    where exists (select 1 from ventas.carga_mes cm where cm.carga_id = x.carga_id and cm.anio = x.anio and cm.mes = x.mes)
    group by 1, 2, 3
  loop
    marcas := m.marcas;
    delete from ventas.resumen_mensual where carga_id = m.carga_id and anio = m.anio and mes = m.mes and marca = any(marcas);
    insert into ventas.resumen_mensual (carga_id, anio, mes, empresa, canal, ruta, marca, art_codigo, filas, venta_neta, kg, art_descrip)
    select h.carga_id, h.anio, h.mes, h.empresa, h.canal, h.ruta, h.marca, h.art_codigo, count(*), sum(h.venta_neta), sum(h.kg), min(h.art_descrip)
    from ventas.hecho h where h.carga_id = m.carga_id and h.anio = m.anio and h.mes = m.mes and h.marca = any(marcas)
    group by h.carga_id, h.anio, h.mes, h.empresa, h.canal, h.ruta, h.marca, h.art_codigo;

    delete from ventas.resumen_cliente_mes where carga_id = m.carga_id and anio = m.anio and mes = m.mes and marca = any(marcas);
    insert into ventas.resumen_cliente_mes (carga_id, anio, mes, empresa, cliente_codigo, canal, ruta, marca, filas, venta_neta, kg, ultima_venta)
    select h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca,
           count(*), sum(h.venta_neta), sum(h.kg), max(h.fecha) filter (where h.venta_neta > 0)
    from ventas.hecho h where h.carga_id = m.carga_id and h.anio = m.anio and h.mes = m.mes and h.marca = any(marcas)
    group by h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca;

    delete from ventas.resumen_cliente_dim
    where carga_id = m.carga_id and anio = m.anio and mes = m.mes and dim = 'marca' and valor = any(marcas);
    insert into ventas.resumen_cliente_dim (carga_id, anio, mes, dim, valor, empresa, cliente_codigo, venta_neta, ultima_venta)
    select r.carga_id, r.anio, r.mes, 'marca', r.marca, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
    from ventas.resumen_cliente_mes r
    where r.carga_id = m.carga_id and r.anio = m.anio and r.mes = m.mes and r.marca = any(marcas)
    group by r.carga_id, r.anio, r.mes, r.marca, r.empresa, r.cliente_codigo
    order by 1, 2, 3, 5, 6, 7;
  end loop;

  -- Lista de marcas de cada versión (filtros de la app y del asistente): mismos nombres y orden que _metadatos_version.
  update ventas.publicacion p set metadatos = jsonb_set(p.metadatos, '{marca}', (
    select coalesce(jsonb_agg(v order by v), '[]'::jsonb) from (
      select distinct coalesce(ho.valor_homologado, e.v) v
      from jsonb_array_elements_text(p.metadatos->'marca') e(v)
      left join ventas.homologacion ho on ho.dimension = 'marca' and ho.valor_origen = e.v
    ) s))
  where jsonb_typeof(p.metadatos->'marca') = 'array'
    and p.metadatos->'marca' ?| array(select valor_origen from ventas.homologacion where dimension = 'marca');

  -- Bitácora: una fila por equivalencia creada o aplicada, con las cargas y meses que cambió.
  insert into ventas.homologacion_cambio (dimension, valor_origen, accion, antes, despues, cargas_actualizadas, usuario_id)
  select 'marca', ho.valor_origen, 'creada', null,
         interno._foto_homologacion(ho) || jsonb_build_object('nota', nota),
         coalesce((
           select jsonb_agg(jsonb_build_object('carga_id', c.carga_id, 'archivo', ca.nombre_archivo, 'estado', ca.estado,
                    'filas', c.filas, 'meses', c.meses) order by ca.creado_en)
           from (select x.carga_id, sum(x.filas) filas,
                        jsonb_agg(jsonb_build_object('anio', x.anio, 'mes', x.mes, 'filas', x.filas) order by x.anio, x.mes) meses
                 from _marca_0047 x where x.origen = ho.valor_origen group by x.carga_id) c
           join ventas.carga ca on ca.id = c.carga_id), '[]'::jsonb),
         null
  from ventas.homologacion ho
  where ho.dimension = 'marca'
    and (ho.valor_origen = any(creadas) or exists (select 1 from _marca_0047 x where x.origen = ho.valor_origen));
end $$;

notify pgrst, 'reload schema';
