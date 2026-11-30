-- Corrige 0037: el índice por marca pasa a ser por marca y canal.
--
-- Con (anio, mes, marca) el caso de una marca pequeña bajó de 20 s a 1 s en la nube, pero con un canal y una marca
-- grandes (Detalle + ORO) el planificador seguía eligiendo la llave primaria, donde canal y marca no acotan el
-- recorrido: 26 s. Con canal en el índice, los dos filtros acotan y es la opción claramente más barata.
-- Sigue sirviendo para la marca sola (marca es la primera columna después del mes).
create index if not exists resumen_cliente_mes_marca_canal on ventas.resumen_cliente_mes (anio, mes, marca, canal);
drop index if exists ventas.resumen_cliente_mes_marca;
analyze ventas.resumen_cliente_mes;
