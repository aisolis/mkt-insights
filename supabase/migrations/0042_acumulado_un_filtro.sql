-- Acumulado del año (Inicio) con un filtro de canal, ruta o marca: clientes con compra desde el resumen por dimensión.
--
-- Con un filtro, «clientes con compra» del acumulado se contaba leyendo ventas.resumen_cliente_mes (cliente × canal ×
-- ruta × marca) de enero al mes elegido de dos años: 682 mil filas para el canal Detalle, 1.3 a 1.6 s en la nube. Era
-- la lectura que dejaba Inicio en 2.5 s al filtrar. Ahora, con exactamente un filtro y sin ámbito de canal ni ruta
-- (interno._una_dimension, 0036), se cuenta desde ventas.resumen_cliente_dim: 252 mil filas, 0.4 s.
-- Mismo resultado: la venta del cliente en ese canal, ruta o marca es la misma suma. Sin filtros, con dos filtros o con
-- filtro de producto, todo sigue como antes. Las opciones de la función se conservan.

create or replace function interno.acumulado_anio(p_version int, p_anio int, p_mes int, p_filtros jsonb default '{}')
returns jsonb language plpgsql stable set work_mem = '64MB' set plan_cache_mode = force_custom_plan
set enable_sort = off set enable_nestloop = off as $$
declare
  v_a bigint; v_c bigint;
  v_dim text;
  v_meses text;
begin
  if p_filtros->>'art_codigo' is not null then
    return interno.acumulado_anio_v1(p_version, p_anio, p_mes, p_filtros);
  end if;

  if interno._sin_dimension(p_filtros) then
    select count(*) filter (where es_actual), count(*) filter (where not es_actual) into v_a, v_c
    from (
      select r.anio = p_anio es_actual
      from ventas.resumen_cliente_total r
      join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = p_version
      where vm.anio in (p_anio, p_anio - 1) and vm.mes between 1 and p_mes
        and r.anio in (p_anio, p_anio - 1) and r.mes between 1 and p_mes
        and (p_filtros->>'empresa' is null or r.empresa = p_filtros->>'empresa')
      group by 1, r.empresa, r.cliente_codigo having sum(r.venta_neta) > 0
    ) s;
  elsif interno._una_dimension(p_filtros) is not null then
    -- Un solo filtro de canal, ruta o marca: los clientes con compra salen del resumen por esa dimensión (0036), una
    -- fila por cliente y mes, y cada mes de la versión se lee con valores fijos (como en 0039) para que use la llave.
    v_dim := interno._una_dimension(p_filtros);
    select string_agg(format($m$
        select r.anio, r.empresa, r.cliente_codigo, r.venta_neta
        from ventas.resumen_cliente_dim r
        where r.carga_id = %L and r.anio = %s and r.mes = %s and r.dim = %L and r.valor = $2
          and ($3::text is null or r.empresa = $3::text)
      $m$, vm.carga_id, vm.anio, vm.mes, v_dim), ' union all ' order by vm.anio, vm.mes)
    into v_meses
    from ventas.version_mes vm
    where vm.version = p_version and vm.anio in (p_anio, p_anio - 1) and vm.mes between 1 and p_mes;
    if v_meses is null then
      v_a := 0; v_c := 0;
    else
      execute 'select count(*) filter (where es_actual), count(*) filter (where not es_actual) from ('
        || 'select x.anio = $1 es_actual from (' || v_meses || ') x group by 1, x.empresa, x.cliente_codigo having sum(x.venta_neta) > 0) s'
      into v_a, v_c using p_anio, p_filtros->>v_dim, p_filtros->>'empresa';
    end if;
  else
    select count(*) filter (where es_actual), count(*) filter (where not es_actual) into v_a, v_c
    from (
      select r.anio = p_anio es_actual
      from ventas.resumen_cliente_mes r
      join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = p_version
      where vm.anio in (p_anio, p_anio - 1) and vm.mes between 1 and p_mes
        and r.anio in (p_anio, p_anio - 1) and r.mes between 1 and p_mes
        and (p_filtros->>'empresa' is null or r.empresa = p_filtros->>'empresa')
        and (p_filtros->>'canal'   is null or r.canal   = p_filtros->>'canal')
        and (p_filtros->>'ruta'    is null or r.ruta    = p_filtros->>'ruta')
        and (p_filtros->>'marca'   is null or r.marca   = p_filtros->>'marca')
      group by 1, r.empresa, r.cliente_codigo having sum(r.venta_neta) > 0
    ) s;
  end if;

  return (
  with sumas as (
    select r.anio = p_anio es_actual, sum(r.venta_neta) vn, sum(r.kg) kg
    from ventas.resumen_mensual r
    join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = p_version
    where vm.anio in (p_anio, p_anio - 1) and vm.mes between 1 and p_mes
      and r.anio in (p_anio, p_anio - 1) and r.mes between 1 and p_mes
      and (p_filtros->>'empresa' is null or r.empresa = p_filtros->>'empresa')
      and (p_filtros->>'canal'   is null or r.canal   = p_filtros->>'canal')
      and (p_filtros->>'ruta'    is null or r.ruta    = p_filtros->>'ruta')
      and (p_filtros->>'marca'   is null or r.marca   = p_filtros->>'marca')
    group by 1
  ),
  lado as (
    select x.es_actual, coalesce(t.vn, 0) vn, coalesce(t.kg, 0) kg,
      case when x.es_actual then coalesce(v_a, 0) else coalesce(v_c, 0) end cl,
      (select coalesce(jsonb_agg(vm.mes order by vm.mes), '[]'::jsonb) from ventas.version_mes vm
       where vm.version = p_version and vm.anio = case when x.es_actual then p_anio else p_anio - 1 end and vm.mes between 1 and p_mes) meses
    from (values (true), (false)) x(es_actual)
    left join sumas t using (es_actual)
  ),
  a as (select * from lado where es_actual), b as (select * from lado where not es_actual)
  select jsonb_build_object(
    'anio', p_anio, 'mes', p_mes,
    'venta_neta', a.vn, 'kg', a.kg, 'precio_kg', case when a.kg <> 0 then round(a.vn / a.kg, 2) end, 'clientes_con_compra', a.cl,
    'venta_neta_cmp', b.vn, 'kg_cmp', b.kg, 'precio_kg_cmp', case when b.kg <> 0 then round(b.vn / b.kg, 2) end, 'clientes_con_compra_cmp', b.cl,
    'meses', a.meses, 'meses_cmp', b.meses)
  from a, b);
end $$;

notify pgrst, 'reload schema';
