-- Dos consultas que dejaron de responder al publicar el histórico completo (22 meses, 1.1 M de filas).
--
-- 1. interno._clientes_estado (pantalla Clientes): unía los clientes del periodo con su historia mediante un left join.
--    El planificador estima 1 fila en cada lado (son unas 22 mil y 17 mil) y elegía un nested loop que compara todos
--    los pares: 100 s en la nube, y la pantalla fallaba. Ahora se apilan y se agrupan por cliente, que no depende de
--    esa estimación. Mismo resultado; mismas opciones, dueño y permisos (create or replace no los toca).
-- 2. ventas.canales_pendientes_homologar (Homologación): el join con ventas.hecho recorría todo su índice (28 a 34 s).
--    Ahora lee solo las filas de cada mes pendiente.

create or replace function interno._clientes_estado(
  p_version int, p_anio int, p_mes int, p_anio_cmp int, p_mes_cmp int, p_filtros jsonb default '{}'
) returns table (
  empresa text, cliente_codigo text, ruta text, estado text, en_riesgo boolean,
  venta numeric, venta_cmp numeric, ultima_compra date
) language plpgsql stable set statement_timeout = '2min' set work_mem = '64MB' set enable_sort = off as $$
declare
  v_otros text;
begin
  if p_filtros->>'art_codigo' is not null then
    return query select * from interno._clientes_estado_v1(p_version, p_anio, p_mes, p_anio_cmp, p_mes_cmp, p_filtros);
    return;
  end if;
  if interno._sin_dimension(p_filtros) then
    v_otros := $o$
      select r.empresa, r.cliente_codigo, r.anio, r.mes, r.venta_neta vn, r.ultima_venta ultima
      from ventas.resumen_cliente_total r
      join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = $1
      where vm.anio * 100 + vm.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and r.anio * 100 + r.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and not (r.anio = $2 and r.mes = $3) and not (r.anio = $4 and r.mes = $5)
        and ($6->>'empresa' is null or r.empresa = $6->>'empresa')
    $o$;
  else
    v_otros := $o$
      select r.empresa, r.cliente_codigo, r.anio, r.mes, sum(r.venta_neta) vn, max(r.ultima_venta) ultima
      from ventas.resumen_cliente_mes r
      join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = $1
      where vm.anio * 100 + vm.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and r.anio * 100 + r.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and not (r.anio = $2 and r.mes = $3) and not (r.anio = $4 and r.mes = $5)
        and ($6->>'empresa' is null or r.empresa = $6->>'empresa')
        and ($6->>'canal'   is null or r.canal   = $6->>'canal')
        and ($6->>'ruta'    is null or r.ruta    = $6->>'ruta')
        and ($6->>'marca'   is null or r.marca   = $6->>'marca')
      group by 1, 2, 3, 4
    $o$;
  end if;
  return query execute $q$
  with pc as (
    select r.empresa, r.cliente_codigo, r.anio, r.mes, r.ruta, sum(r.venta_neta) vn, max(r.ultima_venta) ultima
    from ventas.resumen_cliente_mes r
    join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = $1
    where ((vm.anio = $2 and vm.mes = $3) or (vm.anio = $4 and vm.mes = $5))
      and ((r.anio = $2 and r.mes = $3) or (r.anio = $4 and r.mes = $5))
      and ($6->>'empresa' is null or r.empresa = $6->>'empresa')
      and ($6->>'canal'   is null or r.canal   = $6->>'canal')
      and ($6->>'ruta'    is null or r.ruta    = $6->>'ruta')
      and ($6->>'marca'   is null or r.marca   = $6->>'marca')
    group by 1, 2, 3, 4, 5
  ),
  ord as (
    select l.*, (l.anio = $2 and l.mes = $3) es_p, (l.anio = $4 and l.mes = $5) es_c,
           row_number() over (partition by l.empresa, l.cliente_codigo, l.anio, l.mes order by l.vn desc, l.ruta) rn
    from pc l
  ),
  cli as (
    select o.empresa, o.cliente_codigo,
      coalesce(sum(o.vn) filter (where o.es_p), 0) venta,
      coalesce(sum(o.vn) filter (where o.es_c), 0) venta_cmp,
      max(o.ruta) filter (where o.es_p and o.rn = 1) ruta_p,
      max(o.ruta) filter (where o.es_c and o.rn = 1) ruta_c,
      max(o.ultima) filter (where o.es_p) ultima_p,
      max(o.ultima) filter (where o.es_c) ultima_c
    from ord o group by 1, 2
  ),
  otros as (
    select m.empresa, m.cliente_codigo,
      coalesce(bool_or(m.vn > 0) filter (where m.anio * 100 + m.mes < $2 * 100 + $3), false) compro_antes,
      max(m.ultima) filter (where m.vn > 0) ultima_otros
    from ( $q$ || v_otros || $q$ ) m group by 1, 2
  ),
  -- cli y otros se juntan apilando y agrupando por cliente, no con un join: el planificador estima 1 fila en cada
  -- lado y, con un join, elegía recorrer todos los pares (22 mil × 17 mil). cli trae una fila por cliente, así que
  -- max() devuelve su propio valor; en_periodos deja solo los clientes que están en cli, como hacía el left join.
  junto as (
    select u.empresa, u.cliente_codigo,
      max(u.venta) venta, max(u.venta_cmp) venta_cmp, max(u.ruta_p) ruta_p, max(u.ruta_c) ruta_c,
      max(u.ultima_p) ultima_p, max(u.ultima_c) ultima_c,
      coalesce(bool_or(u.compro_antes), false) compro_antes, max(u.ultima_otros) ultima_otros, bool_or(u.de_cli) en_periodos
    from (
      select c.empresa, c.cliente_codigo, c.venta, c.venta_cmp, c.ruta_p, c.ruta_c, c.ultima_p, c.ultima_c,
             null::boolean compro_antes, null::date ultima_otros, true de_cli
      from cli c
      union all
      select o.empresa, o.cliente_codigo, null::numeric, null::numeric, null::text, null::text, null::date, null::date,
             o.compro_antes, o.ultima_otros, false
      from otros o
    ) u group by 1, 2
  ),
  est as (
    select j.*, case
      when j.venta > 0 and j.venta_cmp > 0 then 'continua'
      when j.venta > 0 and j.compro_antes then 'recuperado'
      when j.venta > 0 then 'nuevo'
      else 'perdido' end estado
    from junto j
    where j.en_periodos and (j.venta > 0 or j.venta_cmp > 0)
  )
  select e.empresa, e.cliente_codigo, case when e.venta > 0 then e.ruta_p else e.ruta_c end, e.estado,
         e.estado = 'continua' and e.venta < e.venta_cmp * (1 - interno.umbral_riesgo_clientes()),
         e.venta, e.venta_cmp,
         greatest(e.ultima_otros, case when e.venta > 0 then e.ultima_p end, case when e.venta_cmp > 0 then e.ultima_c end)
  from est e
  $q$ using p_version, p_anio, p_mes, p_anio_cmp, p_mes_cmp, p_filtros;
end $$;

create or replace function ventas.canales_pendientes_homologar() returns jsonb
language sql stable set search_path = '' set statement_timeout = '2min' as $$
  with vig as (select version from ventas.publicacion where retirada_en is null order by version desc limit 1),
  meses as (  -- meses de cargas sin publicar y meses de la versión vigente que, al resumirse, traían canales sin homologar
    select cm.carga_id, cm.anio, cm.mes, cm.canales_sin_homologar, c.estado, c.nombre_archivo, false en_vigente
    from ventas.carga_mes cm join ventas.carga c on c.id = cm.carga_id
    where c.estado = 'validada' and cardinality(cm.canales_sin_homologar) > 0
    union all
    select cm.carga_id, cm.anio, cm.mes, cm.canales_sin_homologar, c.estado, c.nombre_archivo, true
    from ventas.version_mes vm
    join ventas.carga_mes cm on cm.carga_id = vm.carga_id and cm.anio = vm.anio and cm.mes = vm.mes
    join ventas.carga c on c.id = cm.carga_id
    where vm.version = (select version from vig) and cardinality(cm.canales_sin_homologar) > 0
  ),
  g as (  -- por cada mes pendiente se leen solo sus filas (lateral): un join normal recorría toda la tabla de ventas
    select m.carga_id, m.nombre_archivo, m.estado, m.en_vigente, m.anio, m.mes, x.canal_origen, x.canal, x.filas, x.venta_neta, x.kg
    from meses m
    cross join lateral (
      select h.canal_origen, h.canal, count(*) filas, sum(h.venta_neta) venta_neta, sum(h.kg) kg
      from ventas.hecho h
      where h.anio = m.anio and h.mes = m.mes and h.carga_id = m.carga_id and h.canal_origen = any(m.canales_sin_homologar)
      group by 1, 2
    ) x
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'canal_origen', g.canal_origen, 'canal_actual', g.canal, 'homologado_a', ho.valor_homologado,
    'carga_id', g.carga_id, 'archivo', g.nombre_archivo, 'estado', g.estado, 'en_vigente', g.en_vigente,
    'anio', g.anio, 'mes', g.mes, 'filas', g.filas, 'venta_neta', g.venta_neta, 'kg', g.kg
  ) order by g.canal_origen, g.en_vigente, g.anio, g.mes), '[]'::jsonb)
  from g left join ventas.homologacion ho on ho.dimension = 'canal' and ho.valor_origen = g.canal_origen
  -- Sigue pendiente si no tiene equivalencia o si los datos guardados todavía no la reflejan.
  where ho.valor_origen is null or g.canal is distinct from ho.valor_homologado;
$$;

notify pgrst, 'reload schema';
