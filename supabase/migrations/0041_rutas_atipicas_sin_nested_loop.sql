-- «Rutas fuera de lo normal» (Inicio): sin cruces anidados entre sus tablas intermedias.
--
-- La consulta arma varias tablas intermedias pequeñas (ruta × mes, cambios, historia, desviación) y las cruza entre sí.
-- El planificador estima muy pocas filas en cada una y elige cruces anidados que las recorren enteras por cada fila:
-- 1,260 × 1,260 en una, y la desviación de cada ruta recalculada 90 veces. Con 22 meses publicados tardaba 1.7 s en la
-- nube, casi todo el tiempo de Inicio; leer los datos son 0.1 s. Sin cruces anidados usa cruces por hash: 0.25 s.
-- Solo cambia cómo se ejecuta, no la consulta: el resultado es el mismo. Las demás opciones de la función se conservan.
alter function interno.rutas_atipicas(int, int, int, jsonb, int) set enable_nestloop = off;
