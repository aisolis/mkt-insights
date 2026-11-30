-- Clientes con canal y marca a la vez: la historia se lee mes por mes con valores fijos.
--
-- 0037 y 0038 agregaron el índice por (anio, mes, marca, canal). Sirve (36 ms por mes en una consulta directa), pero
-- dentro del join con ventas.version_mes el planificador seguía eligiendo la llave primaria: estima 555 filas donde
-- hay 3,653 y recorre entero el índice del mes. Detalle + ORO seguía en 26 a 30 s en la nube.
-- Ahora la variante que lee el detalle arma una consulta por cada mes de la versión, con carga, año y mes como
-- valores fijos, y las une. Mismo resultado; en la nube, 1.6 s. Las otras dos variantes (sin filtros, y un solo
-- filtro desde resumen_cliente_dim) no cambian.

create or replace function interno._clientes_estado(
  p_version int, p_anio int, p_mes int, p_anio_cmp int, p_mes_cmp int, p_filtros jsonb default '{}'
) returns table (
  empresa text, cliente_codigo text, ruta text, estado text, en_riesgo boolean,
  venta numeric, venta_cmp numeric, ultima_compra date
) language plpgsql stable set statement_timeout = '2min' set work_mem = '64MB' set enable_sort = off as $$
declare
  v_otros text;
  v_dim text;
  v_meses text;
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
  elsif interno._una_dimension(p_filtros) is not null then
    -- Un solo filtro de canal, ruta o marca: la historia sale del resumen por esa dimensión (una fila por cliente y
    -- mes), no del detalle por canal × ruta × marca. Mismas sumas: la venta del cliente en ese canal, ruta o marca.
    v_dim := interno._una_dimension(p_filtros);
    v_otros := format($o$
      select r.empresa, r.cliente_codigo, r.anio, r.mes, r.venta_neta vn, r.ultima_venta ultima
      from ventas.resumen_cliente_dim r
      join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = $1
      where vm.anio * 100 + vm.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and r.anio * 100 + r.mes <= greatest($2 * 100 + $3, $4 * 100 + $5)
        and not (r.anio = $2 and r.mes = $3) and not (r.anio = $4 and r.mes = $5)
        and r.dim = %L and r.valor = $6->>%L
        and ($6->>'empresa' is null or r.empresa = $6->>'empresa')
    $o$, v_dim, v_dim);
  else
    -- Detalle por canal × ruta × marca (dos filtros o más, o ámbito de canal o ruta). Cada mes de la versión se lee
    -- con su carga, año y mes escritos como valores fijos, no con un join a version_mes: con el join el planificador
    -- estima muy pocas filas y recorre la llave primaria entera del mes aunque haya un índice por los filtros.
    select string_agg(format($m$
        select r.empresa, r.cliente_codigo, r.anio, r.mes, r.venta_neta, r.ultima_venta
        from ventas.resumen_cliente_mes r
        where r.carga_id = %L and r.anio = %s and r.mes = %s
          and ($6->>'empresa' is null or r.empresa = $6->>'empresa')
          and ($6->>'canal'   is null or r.canal   = $6->>'canal')
          and ($6->>'ruta'    is null or r.ruta    = $6->>'ruta')
          and ($6->>'marca'   is null or r.marca   = $6->>'marca')
      $m$, vm.carga_id, vm.anio, vm.mes), ' union all ' order by vm.anio, vm.mes)
    into v_meses
    from ventas.version_mes vm
    where vm.version = p_version
      and vm.anio * 100 + vm.mes <= greatest(p_anio * 100 + p_mes, p_anio_cmp * 100 + p_mes_cmp)
      and not (vm.anio = p_anio and vm.mes = p_mes) and not (vm.anio = p_anio_cmp and vm.mes = p_mes_cmp);
    v_otros := 'select x.empresa, x.cliente_codigo, x.anio, x.mes, sum(x.venta_neta) vn, max(x.ultima_venta) ultima from ('
      || coalesce(v_meses, $v$select null::text empresa, null::text cliente_codigo, null::smallint anio, null::smallint mes,
           null::numeric venta_neta, null::date ultima_venta where false$v$)
      || ') x group by 1, 2, 3, 4';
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

notify pgrst, 'reload schema';
