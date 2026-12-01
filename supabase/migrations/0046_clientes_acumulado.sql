-- Acumulado del año (Inicio) sin filtros: «clientes con compra» precalculado por versión.
--
-- interno.acumulado_anio sin filtros de canal, ruta, marca ni producto (interno._sin_dimension) contaba en cada carga de
-- Inicio los clientes con venta neta > 0 de enero al mes elegido, agrupando ~300 mil filas de
-- ventas.resumen_cliente_total por empresa y cliente: ~0.47 s en la nube, la lectura más lenta de Inicio. Ese conteo
-- depende solo de la versión, el año, el mes de corte y la empresa, y una versión publicada no cambia: se guarda.
--
-- 1. ventas.clientes_acumulado: una fila por versión × año × mes de corte (1 a 12) × empresa, con los clientes de esa
--    empresa con venta neta > 0 de enero a ese mes dentro de la versión. La clave del cliente incluye la empresa, así
--    que los conteos por empresa se suman sin contar dos veces a nadie. Para cada año de la versión hay fila para los
--    12 meses y para toda empresa de la versión (con 0 si no compró nadie): «no hay fila» quiere decir «no se calculó»
--    (o ese año no está en la versión), nunca «cero clientes».
-- 2. Se llena al publicar con un disparador de restricción diferido sobre ventas.publicacion: corre una vez por
--    versión, al confirmar la transacción de ventas.publicar, cuando version_mes ya tiene la composición completa.
--    Así ventas.publicar no se toca (es la función que publica las cifras). Al borrar la versión la limpia la llave
--    foránea con on delete cascade. Retirar una versión no borra nada (la versión sigue existiendo, como version_mes).
-- 3. interno.acumulado_anio la lee solo en la rama _sin_dimension. Para cada lado (año y año anterior) que no tenga
--    filas visibles cae al cálculo de antes, solo para ese año. Con filtro o ámbito de empresa suma las empresas que
--    corresponden; la política de lectura es la de resumen_cliente_total, así que nadie ve más que antes.
--
-- Los meses publicados de una versión no se reescriben: la re-homologación de canales (0016) solo toca cargas que no
-- están en ninguna versión, y el total por cliente no depende del canal. Si algún día se rehace a mano el resumen de
-- una carga publicada, ventas.llenar_clientes_acumulado(version) recalcula la versión (borra y vuelve a llenar).

create table if not exists ventas.clientes_acumulado (
  version int not null references ventas.publicacion(version) on delete cascade,
  anio smallint not null,
  mes smallint not null check (mes between 1 and 12),
  empresa text not null,
  clientes int not null check (clientes >= 0),
  primary key (version, anio, mes, empresa)
);
comment on table ventas.clientes_acumulado is 'Clientes (empresa + código) con venta neta > 0 de enero al mes de corte, por versión, año, mes de corte y empresa. Se llena al publicar (disparador diferido sobre ventas.publicacion); lo lee interno.acumulado_anio sin filtro ni ámbito de canal, ruta, marca o producto.';

-- Misma regla que ventas.resumen_cliente_total (0029): el total de un cliente mezcla sus canales y rutas, así que solo lo
-- ve quien no tiene ámbito de canal ni de ruta y, con ámbito de empresa, solo esas empresas.
alter table ventas.clientes_acumulado enable row level security;
revoke all on ventas.clientes_acumulado from public, anon, authenticated;
grant all on ventas.clientes_acumulado to service_role;
grant select on ventas.clientes_acumulado to lector_ventas;
drop policy if exists "lector: clientes acumulados sin ámbito de canal ni ruta" on ventas.clientes_acumulado;
create policy "lector: clientes acumulados sin ámbito de canal ni ruta" on ventas.clientes_acumulado for select to lector_ventas using (
  (select interno.alcance_sesion()) is null or (
        (select interno.alcance_lista('canal')) is null
    and (select interno.alcance_lista('ruta')) is null
    and ((select interno.alcance_lista('empresa')) is null or empresa = any((select interno.alcance_lista('empresa'))::text[]))
  )
);

/**
 * (Re)calcula los clientes acumulados de una versión: borra sus filas y las vuelve a llenar. Una sola lectura de
 * resumen_cliente_total para la versión: la venta acumulada de cada cliente en su año (suma corrida por mes) dice en qué
 * meses entra o sale de «con compra»; esos cambios se suman por mes y empresa, y el conteo de cada mes de corte es la
 * suma de los cambios hasta ese mes. Devuelve las filas escritas. Corre como su dueño: calcula para todas las empresas,
 * sin importar quién publica.
 */
create or replace function ventas.llenar_clientes_acumulado(p_version int) returns int
language plpgsql security definer set search_path = '' set work_mem = '64MB' as $$
declare
  n int;
begin
  delete from ventas.clientes_acumulado where version = p_version;
  insert into ventas.clientes_acumulado (version, anio, mes, empresa, clientes)
  with acum as (
    -- Venta acumulada del cliente en su año hasta este mes (una fila por mes: cada mes de la versión es de una carga).
    -- collate "C" solo acelera el orden; la igualdad de los códigos es la misma.
    select r.anio, r.mes, r.empresa, r.venta_neta,
           sum(r.venta_neta) over (partition by r.anio, r.empresa collate "C", r.cliente_codigo collate "C" order by r.mes) venta
    from ventas.resumen_cliente_total r
    join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes
    where vm.version = p_version
  ), por_mes as (
    -- +1 el mes en que el acumulado del cliente pasa a ser > 0, -1 si vuelve a quedar en 0 o menos (el acumulado
    -- anterior es el de ahora menos la venta del mes; antes del primer mes con fila es 0).
    select anio, mes, empresa, sum((venta > 0)::int - (venta - venta_neta > 0)::int) d from acum group by 1, 2, 3
  ), rejilla as (
    select a.anio, m.mes, e.empresa
    from (select distinct anio from ventas.version_mes where version = p_version) a
    cross join generate_series(1, 12) m(mes)
    cross join (select distinct empresa from acum) e
  )
  select p_version, g.anio, g.mes, g.empresa, coalesce(sum(p.d), 0)
  from rejilla g left join por_mes p on p.anio = g.anio and p.empresa = g.empresa and p.mes <= g.mes
  group by g.anio, g.mes, g.empresa;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function ventas._clientes_acumulado_al_publicar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform ventas.llenar_clientes_acumulado(new.version);
  return null;
end $$;

-- Diferido: corre al confirmar la publicación, con version_mes ya completo (ventas.publicar inserta la publicación antes
-- que su composición). Una vez por versión.
drop trigger if exists publicacion_clientes_acumulado on ventas.publicacion;
create constraint trigger publicacion_clientes_acumulado after insert on ventas.publicacion
  deferrable initially deferred for each row execute function ventas._clientes_acumulado_al_publicar();

revoke execute on function ventas.llenar_clientes_acumulado(int), ventas._clientes_acumulado_al_publicar() from public, anon, authenticated;
grant execute on function ventas.llenar_clientes_acumulado(int) to service_role;

-- Versiones existentes (también las retiradas: siguen existiendo y se pueden consultar).
select ventas.llenar_clientes_acumulado(version) from ventas.publicacion order by version;
analyze ventas.clientes_acumulado;

-- Igual que en 0042, salvo «clientes con compra» en la rama sin dimensión. Mismas opciones (0042 y 0044).
create or replace function interno.acumulado_anio(p_version int, p_anio int, p_mes int, p_filtros jsonb default '{}')
returns jsonb language plpgsql stable set work_mem = '64MB' set plan_cache_mode = force_custom_plan
set enable_sort = off set enable_nestloop = off set max_parallel_workers_per_gather = 0 as $$
declare
  v_a bigint; v_c bigint;
  v_hay_a boolean; v_hay_c boolean;
  v_anios int[];
  v_dim text;
  v_meses text;
begin
  if p_filtros->>'art_codigo' is not null then
    return interno.acumulado_anio_v1(p_version, p_anio, p_mes, p_filtros);
  end if;

  if interno._sin_dimension(p_filtros) then
    -- Precalculado al publicar (ventas.clientes_acumulado), sumando las empresas visibles (filtro y ámbito de empresa).
    select sum(c.clientes) filter (where c.anio = p_anio), sum(c.clientes) filter (where c.anio = p_anio - 1),
           count(*) filter (where c.anio = p_anio) > 0, count(*) filter (where c.anio = p_anio - 1) > 0
    into v_a, v_c, v_hay_a, v_hay_c
    from ventas.clientes_acumulado c
    where c.version = p_version and c.mes = p_mes and c.anio in (p_anio, p_anio - 1)
      and (p_filtros->>'empresa' is null or c.empresa = p_filtros->>'empresa');
    -- Un año sin filas (versión sin precalcular, año fuera de la versión, empresa sin datos) se cuenta como antes.
    v_anios := array_remove(array[case when not v_hay_a then p_anio end, case when not v_hay_c then p_anio - 1 end], null);
    if cardinality(v_anios) > 0 then
      if not v_hay_a then v_a := null; end if;
      if not v_hay_c then v_c := null; end if;
      select coalesce(v_a, count(*) filter (where es_actual)), coalesce(v_c, count(*) filter (where not es_actual)) into v_a, v_c
      from (
        select r.anio = p_anio es_actual
        from ventas.resumen_cliente_total r
        join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = p_version
        where vm.anio = any(v_anios) and vm.mes between 1 and p_mes
          and r.anio = any(v_anios) and r.mes between 1 and p_mes
          and (p_filtros->>'empresa' is null or r.empresa = p_filtros->>'empresa')
        group by 1, r.empresa, r.cliente_codigo having sum(r.venta_neta) > 0
      ) s;
    end if;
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
