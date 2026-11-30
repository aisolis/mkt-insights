-- Indicadores del periodo: sin Memoize, para recuperar el tiempo de antes de 0044.
--
-- Tras 0044 quedó una lectura por encima de su tiempo original: interno.kpi_periodo contra el año anterior (47 → 61 ms
-- sin filtros; 147 → 191 ms con canal). Con las estimaciones ya correctas el planificador intercala un Memoize que
-- aquí no ahorra nada. Sin él: 43 ms sin filtros y 147 ms con canal; los demás casos quedan igual (medido en la
-- nube con seis combinaciones de comparación y filtros). No cambia resultados.
alter function interno.kpi_periodo(int, int, int, int, int, jsonb) set enable_memoize = off;
