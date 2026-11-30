-- Estadísticas de ventas.version_mes y ventas.carga_mes, y planes fijados para las lecturas que dependen de ellas.
--
-- En producción estas dos tablas nunca se habían analizado: son tan pequeñas (una fila por versión y mes) que el
-- autoanálisis, con su umbral de 50 filas + 10 %, no llegaba a dispararse. Sin estadísticas el planificador estimaba
-- 1 fila para «los meses de la versión vigente» (son 10 a 22) y 4 filas para el cruce con un resumen (son más de cien
-- mil). De ahí salieron los planes malos corregidos una función a la vez en 0035, 0039, 0041 y 0042.
--
-- 1. Las estadísticas se crean y se mantienen al día: con umbral 1, el autoanálisis corre después de cada publicación.
--    Así los planes no cambian según haga cuánto se publicó.
alter table ventas.version_mes set (autovacuum_analyze_threshold = 1, autovacuum_analyze_scale_factor = 0);
alter table ventas.carga_mes set (autovacuum_analyze_threshold = 1, autovacuum_analyze_scale_factor = 0);
analyze ventas.version_mes;
analyze ventas.carga_mes;

-- 2. Con estimaciones correctas el planificador cambió algunos planes, y en esta base no todos fueron mejores (medido
--    en la nube, 2 GB de memoria, con el rol lector_ventas): Clientes sin filtros pasó de 0.81 a 1.19 s, los
--    indicadores con filtro de canal de 0.14 a 0.33 s, el acumulado sin filtros de 0.49 a 0.57 s y la serie de 76 a
--    105 ms. Cada función queda con el ajuste que le devuelve su plan anterior o uno mejor; ninguno cambia resultados.
--    Medido con cada ajuste: Clientes 0.85 s, indicadores con canal 0.15 s, acumulado 0.48 s, serie 74 ms.
alter function interno._clientes_estado(int, int, int, int, int, jsonb) set enable_memoize = off;
alter function interno._clientes_estado(int, int, int, int, int, jsonb) set enable_incremental_sort = off;
alter function interno.serie_mensual(int, int, jsonb) set enable_memoize = off;
alter function interno.kpi_periodo(int, int, int, int, int, jsonb) set enable_seqscan = off;
alter function interno.acumulado_anio(int, int, int, jsonb) set max_parallel_workers_per_gather = 0;
