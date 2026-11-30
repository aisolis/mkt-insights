-- Clientes con un filtro de canal, ruta o marca: la historia de cada cliente desde un resumen compacto.
--
-- Con un filtro, interno._clientes_estado leía de ventas.resumen_cliente_mes (cliente × canal × ruta × marca) todos los
-- meses anteriores para saber si el cliente «compró antes» y su última compra: 634 mil filas anchas para un canal, que
-- en la nube no caben en caché (18 a 22 s por llamada, y la pantalla hace dos: fallaba a los 30 s).
-- ventas.resumen_cliente_dim guarda lo mismo ya sumado por una sola dimensión: una fila por carga, mes, dimensión,
-- valor y cliente. Se usa cuando hay exactamente un filtro de canal, ruta o marca y quien consulta no tiene ámbito de
-- canal ni de ruta; en los demás casos (dos filtros, o ámbito) se sigue leyendo el detalle, como antes.
-- El periodo y el de comparación siguen saliendo del detalle (hace falta la ruta principal del cliente).

set statement_timeout = 0;  -- el llenado inicial recorre el resumen por cliente de todas las cargas

create table if not exists ventas.resumen_cliente_dim (
  carga_id uuid not null references ventas.carga(id) on delete cascade,
  anio smallint not null, mes smallint not null,
  dim text not null check (dim in ('canal', 'ruta', 'marca')), valor text not null,
  empresa text not null, cliente_codigo text not null,
  venta_neta numeric(16,2) not null,
  ultima_venta date,  -- última fecha con una línea de venta neta > 0 en ese canal, ruta o marca (null si ninguna)
  primary key (carga_id, anio, mes, dim, valor, empresa, cliente_codigo)
);
comment on table ventas.resumen_cliente_dim is 'Venta por carga, mes, cliente y UNA dimensión (canal, ruta o marca). Se llena con ventas._llenar_resumen_cliente y ventas.cerrar_carga_mes; lo lee interno._clientes_estado para la historia del cliente cuando hay un solo filtro.';

-- Como resumen_cliente_total: la fila de una dimensión mezcla las otras (el canal mezcla rutas, la ruta mezcla canales),
-- así que solo la ve quien no tiene ámbito de canal ni de ruta (y, con ámbito de empresa, solo esas empresas).
alter table ventas.resumen_cliente_dim enable row level security;
revoke all on ventas.resumen_cliente_dim from public, anon, authenticated;
grant all on ventas.resumen_cliente_dim to service_role;
grant select on ventas.resumen_cliente_dim to lector_ventas;
drop policy if exists "lector: cliente por dimensión sin ámbito de canal ni ruta" on ventas.resumen_cliente_dim;
create policy "lector: cliente por dimensión sin ámbito de canal ni ruta" on ventas.resumen_cliente_dim for select to lector_ventas using (
  (select interno.alcance_sesion()) is null or (
        (select interno.alcance_lista('canal')) is null
    and (select interno.alcance_lista('ruta')) is null
    and ((select interno.alcance_lista('empresa')) is null or empresa = any((select interno.alcance_lista('empresa'))::text[]))
  )
);

/** Si la lectura filtra por exactamente una de canal, ruta o marca (sin producto) y quien consulta no tiene ámbito de
 * canal ni de ruta, devuelve cuál; si no, null. Es la condición para leer resumen_cliente_dim. */
create or replace function interno._una_dimension(p_filtros jsonb) returns text
language sql stable parallel safe set search_path = '' as $$
  select case
    when p_filtros->>'art_codigo' is not null then null
    when interno.alcance_lista('canal') is not null or interno.alcance_lista('ruta') is not null then null
    when (p_filtros->>'canal' is not null)::int + (p_filtros->>'ruta' is not null)::int + (p_filtros->>'marca' is not null)::int <> 1 then null
    when p_filtros->>'canal' is not null then 'canal'
    when p_filtros->>'ruta' is not null then 'ruta'
    else 'marca' end
$$;
revoke execute on function interno._una_dimension(jsonb) from public, anon, authenticated;
grant execute on function interno._una_dimension(jsonb) to lector_ventas, service_role;

-- Llenado: donde ya se llenaba el resumen por cliente (toda la carga, y por mes en el cierre del histórico).
create or replace function ventas._llenar_resumen_cliente(p_carga uuid) returns void language plpgsql as $$
begin
  delete from ventas.resumen_cliente_mes where carga_id = p_carga;
  insert into ventas.resumen_cliente_mes (carga_id, anio, mes, empresa, cliente_codigo, canal, ruta, marca, filas, venta_neta, kg, ultima_venta)
  select h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca,
         count(*), sum(h.venta_neta), sum(h.kg), max(h.fecha) filter (where h.venta_neta > 0)
  from ventas.hecho h where h.carga_id = p_carga
  group by h.carga_id, h.anio, h.mes, h.empresa, h.cliente_codigo, h.canal, h.ruta, h.marca;

  -- El total por cliente sale del resumen recién hecho (la suma de sumas y el max de max son los de las líneas).
  delete from ventas.resumen_cliente_total where carga_id = p_carga;
  insert into ventas.resumen_cliente_total (carga_id, anio, mes, empresa, cliente_codigo, venta_neta, ultima_venta)
  select r.carga_id, r.anio, r.mes, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
  from ventas.resumen_cliente_mes r where r.carga_id = p_carga
  group by r.carga_id, r.anio, r.mes, r.empresa, r.cliente_codigo;
  -- Por una sola dimensión: sale del resumen recién hecho (suma de sumas, max de max).
  delete from ventas.resumen_cliente_dim where carga_id = p_carga;
  insert into ventas.resumen_cliente_dim (carga_id, anio, mes, dim, valor, empresa, cliente_codigo, venta_neta, ultima_venta)
  select r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
  from ventas.resumen_cliente_mes r
  cross join lateral (values ('canal', r.canal), ('ruta', r.ruta), ('marca', r.marca)) d(dim, valor)
  where r.carga_id = p_carga
  group by r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo
  order by 1, 2, 3, 4, 5, 6, 7;  -- en el orden de la llave: las filas de un canal, ruta o marca quedan juntas
end $$;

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

  delete from ventas.resumen_cliente_dim where carga_id = p_carga and anio = p_anio and mes = p_mes;
  insert into ventas.resumen_cliente_dim (carga_id, anio, mes, dim, valor, empresa, cliente_codigo, venta_neta, ultima_venta)
  select r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
  from ventas.resumen_cliente_mes r
  cross join lateral (values ('canal', r.canal), ('ruta', r.ruta), ('marca', r.marca)) d(dim, valor)
  where r.carga_id = p_carga and r.anio = p_anio and r.mes = p_mes
  group by r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo
  order by 1, 2, 3, 4, 5, 6, 7;  -- en el orden de la llave: las filas de un canal, ruta o marca quedan juntas
end $$;

-- Cargas existentes.
insert into ventas.resumen_cliente_dim (carga_id, anio, mes, dim, valor, empresa, cliente_codigo, venta_neta, ultima_venta)
select r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo, sum(r.venta_neta), max(r.ultima_venta)
from ventas.resumen_cliente_mes r
cross join lateral (values ('canal', r.canal), ('ruta', r.ruta), ('marca', r.marca)) d(dim, valor)
group by r.carga_id, r.anio, r.mes, d.dim, d.valor, r.empresa, r.cliente_codigo
order by 1, 2, 3, 4, 5, 6, 7
on conflict do nothing;
analyze ventas.resumen_cliente_dim;

-- Lectura.
create or replace function interno._clientes_estado(
  p_version int, p_anio int, p_mes int, p_anio_cmp int, p_mes_cmp int, p_filtros jsonb default '{}'
) returns table (
  empresa text, cliente_codigo text, ruta text, estado text, en_riesgo boolean,
  venta numeric, venta_cmp numeric, ultima_compra date
) language plpgsql stable set statement_timeout = '2min' set work_mem = '64MB' set enable_sort = off as $$
declare
  v_otros text;
  v_dim text;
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

notify pgrst, 'reload schema';
