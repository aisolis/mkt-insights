-- Clientes con filtro de canal y marca a la vez: índice por marca en el resumen por cliente.
--
-- 0029 creó índices por (anio, mes, ruta) y (anio, mes, canal) para que un filtro no recorriera el mes entero, pero no
-- por marca. Con canal y marca juntos (el caso que no cubre resumen_cliente_dim, de 0036), la base recorría entera la
-- llave primaria de la tabla (298 MB en la nube) para encontrar las filas de una marca: 20 s por llamada aunque el
-- resultado fueran 140 clientes, y la pantalla fallaba a los 30 s. Las combinaciones con ruta ya usaban su índice.
create index if not exists resumen_cliente_mes_marca on ventas.resumen_cliente_mes (anio, mes, marca);
analyze ventas.resumen_cliente_mes;
