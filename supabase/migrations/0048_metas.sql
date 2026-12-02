-- G13: metas de venta contra lo vendido. El cubo no trae presupuesto: BIA lo entrega en una plantilla (año, mes, y si
-- quiere canal y/o marca; meta de venta neta en lempiras y, opcional, de kg) que sube un admin o aprobador.
--   · Cada subida queda completa en el historial (ventas.meta_carga); nada se borra. La meta vigente de un mes es la de
--     la última subida que trae ese mes: para corregir un mes se vuelve a subir.
--   · Todas las metas vigentes de un año van al mismo nivel (total, canal, marca o canal y marca): así el acumulado
--     suma metas comparables. Para cambiar el nivel se suben otra vez todos los meses que ya tienen meta.
--   · La lectura (ventas.metas_cumplimiento) corre como lector_ventas, igual que las demás cifras: lo vendido sale ya
--     recortado al ámbito de quien consulta, y las metas se recortan al mismo ámbito o no se muestran si no se puede.
-- No es pronóstico: compara metas dadas por BIA con venta ya facturada.

create table ventas.meta_carga (
  id bigint generated always as identity primary key,
  nombre_archivo text not null,
  sha256 text not null,
  nivel text[] not null check (nivel <@ array['canal', 'marca']),   -- {} = una meta total por mes
  con_kg boolean not null,
  filas int not null,
  nota text,
  subido_por uuid references auth.users(id) on delete set null,
  creado_en timestamptz not null default now()
);
create table ventas.meta (
  carga_id bigint not null references ventas.meta_carga(id) on delete cascade,
  anio smallint not null check (anio between 2000 and 2100),
  mes smallint not null check (mes between 1 and 12),
  canal text,
  marca text,
  venta_neta numeric(18,2) not null check (venta_neta >= 0),
  kg numeric(18,4) check (kg >= 0)
);
create index meta_mes on ventas.meta (anio, mes, carga_id);
alter table ventas.meta_carga enable row level security;
alter table ventas.meta enable row level security;
grant all on ventas.meta_carga, ventas.meta to service_role;
grant select on ventas.meta_carga, ventas.meta to lector_ventas;
create policy "lector: meta_carga" on ventas.meta_carga for select to lector_ventas using (true);
create policy "lector: meta" on ventas.meta for select to lector_ventas using (true);

/** La subida vigente de cada mes: la última que lo trae. */
create or replace function interno.metas_vigentes() returns table (anio smallint, mes smallint, carga_id bigint)
language sql stable set search_path = '' as $$
  select m.anio, m.mes, max(m.carga_id) from ventas.meta m group by 1, 2
$$;

/**
 * Guarda una subida de metas (solo el servidor, después de comprobar el rol). p_meta: {nombre_archivo, sha256, nivel,
 * con_kg, nota}; p_filas: [{anio, mes, canal, marca, venta_neta, kg}]. Rechaza la subida si deja un año con metas
 * vigentes a dos niveles distintos.
 */
create or replace function ventas.guardar_metas(p_meta jsonb, p_filas jsonb, p_usuario uuid) returns bigint
language plpgsql set search_path = '' as $$
declare
  nuevo bigint;
  v_nivel text[] := array(select jsonb_array_elements_text(p_meta->'nivel') order by 1);
  choque record;
begin
  if jsonb_array_length(p_filas) = 0 then raise exception 'la plantilla no trae metas'; end if;
  perform pg_advisory_xact_lock(hashtext('ventas.guardar_metas'));
  insert into ventas.meta_carga (nombre_archivo, sha256, nivel, con_kg, filas, nota, subido_por)
  values (p_meta->>'nombre_archivo', p_meta->>'sha256', v_nivel, coalesce((p_meta->>'con_kg')::boolean, false),
          jsonb_array_length(p_filas), nullif(trim(p_meta->>'nota'), ''), p_usuario)
  returning id into nuevo;
  insert into ventas.meta (carga_id, anio, mes, canal, marca, venta_neta, kg)
  select nuevo, (f->>'anio')::smallint, (f->>'mes')::smallint, nullif(trim(f->>'canal'), ''), nullif(trim(f->>'marca'), ''),
         (f->>'venta_neta')::numeric, (f->>'kg')::numeric
  from jsonb_array_elements(p_filas) f;

  select v.anio, c.nivel into choque
  from interno.metas_vigentes() v join ventas.meta_carga c on c.id = v.carga_id
  where v.carga_id <> nuevo and c.nivel <> v_nivel
    and v.anio in (select distinct m.anio from ventas.meta m where m.carga_id = nuevo)
  limit 1;
  if found then
    raise exception 'las metas de % ya están cargadas a otro nivel (%); para cambiar el nivel, la plantilla debe traer todos los meses de % que ya tienen meta',
      choque.anio, case when cardinality(choque.nivel) = 0 then 'total por mes' else array_to_string(choque.nivel, ' y ') end, choque.anio;
  end if;
  return nuevo;
end $$;

/**
 * Metas contra lo vendido para un mes y para el acumulado enero..mes del mismo año, al nivel de las metas.
 * Devuelve {disponible, motivo?, nivel, con_kg, carga, mes: [filas], acumulado: [filas], meses_meta, meses_acumulado,
 * meses_sin_venta}. Cada fila: {canal, marca, meta, meta_kg, real, real_kg}; `meta` null = se vendió ahí y no hay meta.
 *   · Canal y marca se emparejan sin distinguir mayúsculas, tildes ni signos.
 *   · El acumulado solo suma los meses que tienen meta y que la versión trae (un mes futuro con meta no cuenta).
 *   · Con ámbito de datos: si el ámbito es por canal y las metas van por canal, se ven solo las de esos canales; con
 *     cualquier otro ámbito (empresa, ruta, o canal con metas sin canal) no hay meta comparable: disponible = false.
 */
create or replace function interno.metas_cumplimiento(p_version int, p_anio int, p_mes int) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  k ventas.meta_carga;
  a jsonb := interno.alcance_sesion();
  canales text[];
  por_canal boolean;
  por_marca boolean;
  meses_meta int[];
  meses_acum int[];
  r_mes jsonb;
  r_acum jsonb;
begin
  select coalesce(array_agg(v.mes::int order by v.mes), '{}') into meses_meta from interno.metas_vigentes() v where v.anio = p_anio;
  select c.* into k from interno.metas_vigentes() v join ventas.meta_carga c on c.id = v.carga_id where v.anio = p_anio and v.mes = p_mes;
  if not found then
    return jsonb_build_object('disponible', false, 'motivo', 'sin_meta', 'meses_meta', to_jsonb(meses_meta));
  end if;
  por_canal := 'canal' = any(k.nivel);
  por_marca := 'marca' = any(k.nivel);
  if a is not null then
    if a ? 'empresa' or a ? 'ruta' or (a ? 'canal' and not por_canal) then
      return jsonb_build_object('disponible', false, 'motivo', 'ambito', 'meses_meta', to_jsonb(meses_meta));
    end if;
    if a ? 'canal' then
      canales := array(select interno._normalizar_encabezado(x) from unnest(interno.alcance_lista('canal')) x);
    end if;
  end if;

  -- Meses del acumulado: con meta vigente y con datos en la versión.
  select coalesce(array_agg(v.mes::int order by v.mes), '{}') into meses_acum
  from interno.metas_vigentes() v
  where v.anio = p_anio and v.mes <= p_mes
    and exists (select 1 from ventas.version_mes vm where vm.version = p_version and vm.anio = v.anio and vm.mes = v.mes);

  with metas as (
    select m.mes::int mes,
      case when por_canal then interno._normalizar_encabezado(m.canal) end ck,
      case when por_marca then interno._normalizar_encabezado(m.marca) end mk,
      min(m.canal) filter (where por_canal) canal, min(m.marca) filter (where por_marca) marca, sum(m.venta_neta) meta, sum(m.kg) meta_kg
    from ventas.meta m join interno.metas_vigentes() v on v.carga_id = m.carga_id and v.anio = m.anio and v.mes = m.mes
    where m.anio = p_anio and (m.mes = p_mes or m.mes = any(meses_acum))
      and (canales is null or interno._normalizar_encabezado(m.canal) = any(canales))
    group by 1, 2, 3
  ), ventas_real as (
    select r.mes::int mes,
      case when por_canal then interno._normalizar_encabezado(r.canal) end ck,
      case when por_marca then interno._normalizar_encabezado(r.marca) end mk,
      min(r.canal) filter (where por_canal) canal, min(r.marca) filter (where por_marca) marca, sum(r.venta_neta) venta, sum(r.kg) kg
    from ventas.resumen_mensual r
    join ventas.version_mes vm on vm.carga_id = r.carga_id and vm.anio = r.anio and vm.mes = r.mes and vm.version = p_version
    where r.anio = p_anio and vm.anio = p_anio and (r.mes = p_mes or r.mes = any(meses_acum))
    group by 1, 2, 3
  ), junto as (
    select coalesce(v.mes, m.mes) mes, coalesce(v.canal, m.canal) canal, coalesce(v.marca, m.marca) marca,
      coalesce(v.ck, m.ck) ck, coalesce(v.mk, m.mk) mk, m.meta, m.meta_kg, coalesce(v.venta, 0) venta, coalesce(v.kg, 0) kg
    from ventas_real v full join metas m on m.mes = v.mes and m.ck is not distinct from v.ck and m.mk is not distinct from v.mk
  ), del_mes as (
    select canal, marca, meta, meta_kg, venta, kg from junto where mes = p_mes
  ), del_acum as (
    select min(canal) canal, min(marca) marca, sum(meta) meta, sum(meta_kg) meta_kg, sum(venta) venta, sum(kg) kg
    from junto where mes = any(meses_acum) group by ck, mk
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('canal', canal, 'marca', marca, 'meta', meta, 'meta_kg', meta_kg, 'real', venta, 'real_kg', kg)
                               order by meta desc nulls last, venta desc, canal, marca), '[]'::jsonb) from del_mes),
    (select coalesce(jsonb_agg(jsonb_build_object('canal', canal, 'marca', marca, 'meta', meta, 'meta_kg', meta_kg, 'real', venta, 'real_kg', kg)
                               order by meta desc nulls last, venta desc, canal, marca), '[]'::jsonb) from del_acum)
  into r_mes, r_acum;

  return jsonb_build_object(
    'disponible', true, 'nivel', to_jsonb(k.nivel), 'con_kg', k.con_kg,
    'carga', jsonb_build_object('id', k.id, 'nombre_archivo', k.nombre_archivo, 'creado_en', k.creado_en),
    'mes', r_mes, 'acumulado', r_acum,
    'meses_meta', to_jsonb(meses_meta), 'meses_acumulado', to_jsonb(meses_acum),
    'meses_sin_venta', to_jsonb(array(select x from unnest(meses_meta) x where x <= p_mes and not x = any(meses_acum) order by 1)));
end $$;

create or replace function ventas.metas_cumplimiento(p_version int, p_anio int, p_mes int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform interno.exigir_acceso();
  return interno.metas_cumplimiento(p_version, p_anio, p_mes);
end $$;
alter function ventas.metas_cumplimiento(int, int, int) owner to lector_ventas;
alter function ventas.metas_cumplimiento(int, int, int) set statement_timeout = '30s';

revoke execute on function interno.metas_vigentes(), interno.metas_cumplimiento(int, int, int), ventas.guardar_metas(jsonb, jsonb, uuid),
  ventas.metas_cumplimiento(int, int, int) from public, anon, authenticated;
grant execute on function interno.metas_vigentes(), interno.metas_cumplimiento(int, int, int) to lector_ventas, service_role;
grant execute on function ventas.guardar_metas(jsonb, jsonb, uuid) to service_role;
grant execute on function ventas.metas_cumplimiento(int, int, int) to authenticated, service_role;

notify pgrst, 'reload schema';
