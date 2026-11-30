-- Pantalla Clientes: resumen y lista en una sola lectura.
--
-- La pantalla llamaba a la vez a ventas.clientes_resumen y ventas.clientes_lista, y cada una clasificaba a todos los
-- clientes por su cuenta (interno._clientes_estado): el mismo cálculo dos veces, en dos conexiones que además compiten
-- por la misma memoria. ventas.clientes_vista clasifica una vez y arma las dos salidas.
-- clientes_resumen y clientes_lista no cambian (las usan la exportación y las pruebas). La salida de clientes_vista es
-- {resumen, lista}, cada parte idéntica a la de su función; tests/clientes.test.ts lo comprueba. Si cambia el cuerpo
-- de una de las dos, hay que cambiarlo también aquí.

create or replace function interno.clientes_vista(
  p_version int, p_anio int, p_mes int, p_anio_cmp int, p_mes_cmp int, p_filtros jsonb default '{}',
  p_estado text default 'activos', p_limite int default 50, p_desplazamiento int default 0
) returns jsonb language plpgsql stable set statement_timeout = '2min' as $$
declare r jsonb;
begin
  if p_estado not in ('activos', 'nuevos', 'recuperados', 'continuan', 'perdidos', 'en_riesgo') then
    raise exception 'estado no permitido: %', p_estado;
  end if;
  with e as materialized (select * from interno._clientes_estado(p_version, p_anio, p_mes, p_anio_cmp, p_mes_cmp, p_filtros)),
  -- Resumen: como interno.clientes_resumen.
  grupo(nombre, incluye) as (values ('activos', array['nuevo', 'recuperado', 'continua']), ('nuevos', array['nuevo']),
    ('recuperados', array['recuperado']), ('continuan', array['continua']), ('perdidos', array['perdido']), ('en_riesgo', null::text[])),
  estados as (
    select jsonb_object_agg(g.nombre, jsonb_build_object(
      'clientes', (select count(*) from e where e.estado = any(g.incluye) or (g.incluye is null and e.en_riesgo)),
      'venta', (select coalesce(sum(e.venta), 0) from e where e.estado = any(g.incluye) or (g.incluye is null and e.en_riesgo)),
      'venta_cmp', (select coalesce(sum(e.venta_cmp), 0) from e where e.estado = any(g.incluye) or (g.incluye is null and e.en_riesgo))
    )) j from grupo g
  ),
  rutas as (
    select e.ruta,
      count(*) filter (where e.estado <> 'perdido') activos,
      count(*) filter (where e.estado = 'nuevo') nuevos,
      count(*) filter (where e.estado = 'recuperado') recuperados,
      count(*) filter (where e.estado = 'continua') continuan,
      count(*) filter (where e.estado = 'perdido') perdidos,
      count(*) filter (where e.en_riesgo) en_riesgo,
      coalesce(sum(e.venta) filter (where e.estado <> 'perdido'), 0) venta_activos,
      coalesce(sum(e.venta_cmp) filter (where e.estado = 'perdido'), 0) venta_perdidos_cmp
    from e group by e.ruta
  ),
  -- Lista: como interno.clientes_lista.
  el as (
    select * from e x
    where case p_estado
      when 'activos' then x.estado <> 'perdido'
      when 'nuevos' then x.estado = 'nuevo'
      when 'recuperados' then x.estado = 'recuperado'
      when 'continuan' then x.estado = 'continua'
      when 'perdidos' then x.estado = 'perdido'
      else x.en_riesgo end
  ),
  pagina as (
    select el.*, row_number() over (order by
      case when p_estado = 'perdidos' then -el.venta_cmp when p_estado = 'en_riesgo' then el.venta - el.venta_cmp else -el.venta end,
      el.empresa, el.cliente_codigo) orden
    from el
    order by orden
    limit least(greatest(p_limite, 1), 50000) offset greatest(p_desplazamiento, 0)
  ),
  filas as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'empresa', p.empresa, 'cliente_codigo', p.cliente_codigo, 'cliente_nombre', n.cliente_nombre, 'ruta', p.ruta,
      'estado', p.estado, 'en_riesgo', p.en_riesgo, 'venta', p.venta, 'venta_cmp', p.venta_cmp,
      'variacion', p.venta - p.venta_cmp, 'ultima_compra', p.ultima_compra) order by p.orden), '[]'::jsonb) j
    from pagina p
    -- Nombre más reciente del cliente en la versión (el cubo trae variantes de escritura para ~10 % de los códigos).
    left join lateral (
      select h.cliente_nombre from ventas.hecho h
      join ventas.version_mes vm on vm.carga_id = h.carga_id and vm.anio = h.anio and vm.mes = h.mes and vm.version = p_version
      where h.empresa = p.empresa and h.cliente_codigo = p.cliente_codigo
      order by h.fecha desc, h.id desc limit 1
    ) n on true
  )
  select jsonb_build_object(
    'resumen', jsonb_build_object(
      'umbral_riesgo', interno.umbral_riesgo_clientes(),
      'estados', (select j from estados),
      'por_ruta', coalesce((select jsonb_agg(to_jsonb(r2) order by r2.activos + r2.perdidos desc, r2.ruta) from rutas r2), '[]'::jsonb)),
    'lista', jsonb_build_object('total', (select count(*) from el), 'filas', (select j from filas)))
  into r;
  return r;
end $$;

-- Envoltorio con control de acceso, como los otros dos: solo Plus, corre como lector_ventas (0026), 30 s (0027).
create or replace function ventas.clientes_vista(
  p_version int, p_anio int, p_mes int, p_anio_cmp int, p_mes_cmp int, p_filtros jsonb default '{}',
  p_estado text default 'activos', p_limite int default 50, p_desplazamiento int default 0
) returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '30s' as $$
begin
  perform interno.exigir_acceso('plus');
  return interno.clientes_vista(p_version, p_anio, p_mes, p_anio_cmp, p_mes_cmp, p_filtros, p_estado, p_limite, p_desplazamiento);
end $$;
alter function ventas.clientes_vista(int, int, int, int, int, jsonb, text, int, int) owner to lector_ventas;

revoke execute on function interno.clientes_vista(int, int, int, int, int, jsonb, text, int, int) from public, anon, authenticated;
grant execute on function interno.clientes_vista(int, int, int, int, int, jsonb, text, int, int) to lector_ventas, service_role;
revoke execute on function ventas.clientes_vista(int, int, int, int, int, jsonb, text, int, int) from public, anon;
grant execute on function ventas.clientes_vista(int, int, int, int, int, jsonb, text, int, int) to authenticated, service_role;

notify pgrst, 'reload schema';
