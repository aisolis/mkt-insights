-- La bitácora del asistente se lee solo con acceso completo: sesión con segundo factor y perfil activo.
--
-- La política de lectura de ventas.consulta_asistente (0006) solo comprobaba que la fila fuera de quien consulta. Todas
-- las demás tablas que una persona lee directamente (conversación, informe, valoración, vistas) exigen además
-- interno.nivel_acceso(), que es null sin 2FA (aal2) o con el perfil inactivo. Con solo la clave de alguien (sesión
-- aal1) se podía leer todo su historial de preguntas y respuestas, con cifras de venta, por la API de datos; también
-- lo seguía leyendo una persona desactivada mientras su sesión durara.
drop policy if exists "bitácora: cada quien lee las suyas" on ventas.consulta_asistente;
create policy "bitácora: cada quien lee las suyas" on ventas.consulta_asistente for select to authenticated
  using (usuario_id = (select auth.uid()) and (select interno.nivel_acceso()) is not null);

notify pgrst, 'reload schema';
