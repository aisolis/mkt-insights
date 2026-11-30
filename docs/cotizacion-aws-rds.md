# Cotización: migrar la base de datos de Supabase a Amazon RDS

Fecha: 30 de noviembre de 2026. Precios en dólares de EE. UU., región us-west-2 (Oregón), sin impuestos. Un mes = 730 horas.

## Resumen para decidir

- **Migrar a RDS no resuelve el problema por sí solo y no ahorra dinero.** El problema es de memoria (1 GB para una base de 1.17 GB). Se arregla con una máquina de 4 GB, y esa máquina cuesta casi lo mismo en los dos lados.
- **Subir Supabase a Medium (4 GB): US$75 al mes en total**, sin trabajo de programación y con menos de 2 minutos de corte.
- **RDS de 4 GB (db.t4g.medium): unos US$53 al mes**, pero RDS solo reemplaza a Postgres. La app usa de Supabase además el inicio de sesión con 2FA, los archivos y la API de datos; hay que reemplazarlos o seguir pagando Supabase.
  - Dejar Supabase para sesión y archivos y mover solo la base: **unos US$78 al mes más un servicio adicional (~US$10–30)**, y 10 a 18 días-persona de trabajo. Sale más caro que quedarse.
  - Salir de Supabase por completo: **unos US$55–60 al mes**, y 25 a 40 días-persona de trabajo. El ahorro sería de unos US$15–20 al mes.
- **Recomendación: quedarse en Supabase y subir a Medium.** La migración total tardaría más de diez años en pagarse con el ahorro mensual.

## 1. Qué usa la app de Supabase además de Postgres

Conteos hechos sobre el repositorio (`src/`, `scripts/` y `supabase/migrations/`). De los 173 archivos de código de `src/` (unas 17,500 líneas), **53 archivos entre `src/` y `scripts/` llaman a Supabase** de alguna forma. La app no tiene ninguna conexión directa a Postgres (no usa `pg`, `postgres`, Prisma ni Drizzle): todo pasa por `supabase-js`.

| Pieza de Supabase | Uso en la app | Qué pasa si la base se va a RDS |
|---|---|---|
| **API de datos (PostgREST)** | 133 llamadas `.from(...)` en 39 archivos y 50 llamadas `.rpc(...)` en 16 archivos; 45 funciones distintas y 28 tablas; esquemas `ventas` (86 usos) y `conocimiento` (21 usos) | RDS no trae API de datos. Hay que montar PostgREST por cuenta propia o reescribir las 183 llamadas a SQL directo. **Es la pieza más grande.** |
| **Auth con 2FA TOTP** | 26 llamadas en 6 archivos: clave, 2FA (alta, verificación, baja), recuperación, invitación y administración de usuarios; 2 plantillas de correo. La sesión se revisa en `src/proxy.ts`, en `src/lib/auth/acceso.ts` y otra vez dentro de la base | Las funciones de la base exigen sesión con 2FA (`aal2`) leyendo el token de Supabase. Sin Supabase Auth hay que reemplazarlo (por ejemplo Cognito) y rehacer pantallas, flujo de 2FA, invitaciones y esa verificación |
| **Seguridad en la base (RLS)** | 37 tablas con RLS activo, 25 políticas, 145 funciones (30 con `security definer`). 61 referencias a `auth.uid()`, `auth.jwt()`, `auth.users` y afines, 34 de ellas llaves foráneas a `auth.users`. Roles `anon`, `authenticated`, `service_role` y el propio `lector_ventas` | En RDS no existen el esquema `auth` ni esos roles. Hay que crearlos a mano y sustituir las 34 llaves foráneas a `auth.users` por una tabla propia de usuarios |
| **Storage** | 14 llamadas en 11 archivos; 4 depósitos privados (cargas, conocimiento, controles BI, adjuntos); subida con URL firmada, descarga y borrado. 5 migraciones tocan `storage.buckets` | Se reemplaza con S3 y URL prefirmadas. Trabajo acotado |
| **pgvector y `unaccent`** | 1 columna `vector(1024)` con índice HNSW y búsqueda híbrida (5 migraciones) | **Sin cambio**: RDS PostgreSQL admite ambas extensiones (no verificado en esta consulta para la versión 17; se confirma al crear la instancia) |
| **Realtime, Edge Functions, pg_cron** | No se usan | Nada que migrar |
| **CLI y entorno local** | 40 migraciones aplicadas con `supabase db push`; desarrollo local con `supabase start` | Ver sección 4 |

En orden de magnitud: la base en sí (datos, tablas, funciones) se mueve en pocos días. Lo que cuesta es lo que la rodea: **la API de datos y el inicio de sesión son entre el 70 % y el 80 % del trabajo.**

## 2. Opciones y costo mensual en AWS

Fuente: AWS Price List API (archivos oficiales de precios), consultados el 30 de noviembre de 2026.
- RDS y Aurora: `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-west-2/index.json` (publicado el 27-nov-2026).
- S3, Cognito, VPC y transferencia de datos: mismos archivos de `AmazonS3`, `AmazonCognito`, `AmazonVPC` y `AWSDataTransfer` (publicados entre el 19 y el 30-nov-2026).

### a) RDS for PostgreSQL, pago por hora (sin compromiso)

| Instancia | Memoria | Single-AZ por hora | Single-AZ al mes | Multi-AZ por hora | Multi-AZ al mes |
|---|---|---|---|---|---|
| db.t4g.small | 2 GB | $0.032 | $23.36 | $0.065 | $47.45 |
| db.t4g.medium | 4 GB | $0.065 | $47.45 | $0.129 | $94.17 |
| db.t4g.large | 8 GB | $0.129 | $94.17 | $0.258 | $188.34 |
| db.m8g.large (CPU sin ráfagas) | 8 GB | $0.168 | $122.64 | $0.336 | $245.28 |

Lo que se suma a cada instancia:

| Concepto | Precio | Al mes |
|---|---|---|
| Disco gp3, 20 GB | $0.115 por GB (Single-AZ), $0.23 (Multi-AZ) | $2.30 / $4.60 |
| Dirección IPv4 pública (necesaria para que Vercel llegue a la base) | $0.005 por hora | $3.65 |
| Respaldos automáticos | Gratis hasta el tamaño del disco contratado (política de AWS, no verificada en el archivo de precios); el exceso a $0.095 por GB | ~$0 con 1.2 GB de base |
| Créditos de CPU de la familia t4g, si se excede el uso base | $0.075 por vCPU-hora | $0 esperado con decenas de usuarios (estimación) |

**Total mensual estimado de la base en RDS** (instancia + disco + IPv4):

| Instancia | Single-AZ | Multi-AZ |
|---|---|---|
| db.t4g.small (2 GB) | **$29** | **$56** |
| db.t4g.medium (4 GB) | **$53** | **$102** |
| db.t4g.large (8 GB) | **$100** | **$197** |

Con compromiso de 1 año sin pago inicial, db.t4g.medium Single-AZ baja a $0.0465 por hora ($33.95 al mes, 28 % menos). Multi-AZ mantiene una copia en espera en otro centro de datos; Supabase en plan Pro no la ofrece, así que la comparación justa con lo actual es Single-AZ.

### b) Aurora Serverless v2 (PostgreSQL)

| Concepto | Precio |
|---|---|
| Capacidad | $0.12 por ACU-hora |
| Almacenamiento | $0.10 por GB al mes |
| Lecturas y escrituras a disco | $0.20 por millón |
| Respaldos más allá de lo gratuito | $0.021 por GB al mes |

Una ACU equivale a unos 2 GB de memoria (dato de la documentación de AWS, no verificado en esta consulta). Para tener los 4 GB que la app necesita harían falta 2 ACU sostenidas: **2 × $0.12 × 730 = $175 al mes**, más de tres veces el db.t4g.medium. Solo conviene si la base pasa casi todo el tiempo apagada o en el mínimo; pero al bajar al mínimo se vacía la memoria, que es justo lo que hoy causa la lentitud. **No se recomienda para este caso.**

### c) Lo que haría falta alrededor si se abandona Supabase del todo

| Pieza | Servicio de AWS | Precio verificado | Costo estimado al mes |
|---|---|---|---|
| Inicio de sesión con 2FA | Cognito (nivel Essentials) | Primeros 10,000 usuarios activos al mes sin costo; después $0.015 por usuario | $0 |
| Archivos | S3 Standard | $0.023 por GB al mes; $0.005 por 1,000 subidas; $0.0004 por 1,000 descargas | menos de $1 (estimación: pocos GB) |
| Correos de invitación y recuperación | Cognito o SES | No verificado | centavos (estimación) |
| API de datos | No hay equivalente administrado. Opciones: reescribir a SQL directo desde Vercel ($0 de infraestructura) o correr PostgREST en un contenedor | No verificado | $0 o ~$10–30 (estimación) |
| Agrupador de conexiones | RDS Proxy | $0.015 por vCPU-hora; con 2 vCPU, $21.90 al mes | Ver nota |

Nota sobre RDS Proxy: solo es accesible desde dentro de la red privada de AWS, y la app corre en Vercel, fuera de ella. Para usarlo habría que contratar la conexión privada de Vercel (precio no verificado; hasta donde sé es un complemento de planes superiores). Con decenas de usuarios se puede prescindir del proxy y limitar las conexiones desde la app.

### Transferencia de datos hacia Vercel

| Concepto | Precio |
|---|---|
| Salida de AWS a internet | $0.09 por GB (primeros 10 TB) |
| Tráfico dentro de la misma región por direcciones públicas | $0.01 por GB |
| Entrada a AWS | Sin costo |

AWS regala los primeros 100 GB de salida al mes (dato conocido, no verificado en esta consulta). Con el volumen de esta app (estimación: unos pocos GB al mes) el costo es **de $0 a $1 al mes**. No es un factor en la decisión. En Supabase el plan Pro incluye 250 GB.

## 3. Comparación con quedarse en Supabase

Fuente: `supabase.com/pricing` y `supabase.com/docs/guides/platform/compute-and-disk`, consultados el 30 de noviembre de 2026. El plan Pro cuesta $25 al mes e incluye $10 de crédito de cómputo (cubre una instancia Micro), 8 GB de disco, 250 GB de transferencia, 100 GB de archivos, 100,000 usuarios activos y respaldos diarios de 7 días.

| Cómputo en Supabase | Memoria | CPU | Precio del cómputo | **Total al mes** (plan + cómputo − crédito) | Diferencia con hoy |
|---|---|---|---|---|---|
| Micro (actual) | 1 GB | compartida | ~$10 | **$25** | — |
| Small | 2 GB | compartida | ~$15 | **$30** | +$5 |
| Medium | 4 GB | compartida | ~$60 | **$75** | +$50 |
| Large | 8 GB | 2 vCPU dedicadas | ~$110 | **$125** | +$100 |

El cambio de tamaño se hace desde el panel y, según Supabase, normalmente implica menos de 2 minutos de corte. Se puede revertir.

### Las cuatro opciones lado a lado (con 4 GB de memoria)

| Opción | Costo al mes | Trabajo | Corte |
|---|---|---|---|
| **A. Supabase Medium** | **$75** | Ninguno | Menos de 2 min |
| B. Supabase para sesión y archivos + RDS t4g.medium | $25 + $53 = **$78**, más ~$10–30 si se aloja PostgREST | 10–18 días-persona (estimación) | 1–2 horas |
| C. Todo en AWS: RDS t4g.medium + Cognito + S3 | **$55–60** | 25–40 días-persona (estimación) | 2–4 horas, y los usuarios vuelven a configurar clave y 2FA |
| C con RDS Multi-AZ | ~$105–110 | Igual que C | Igual que C |

### Problemas de la opción intermedia (B)

- **Se sigue pagando Supabase.** El plan Pro obliga a mantener una instancia Micro aunque la base esté vacía, así que los $25 no desaparecen.
- **La API de datos de Supabase no puede apuntar a una base externa.** Las 183 llamadas `.from()` y `.rpc()` dejan de funcionar. O se aloja PostgREST aparte (una pieza más que vigilar, y un salto de red más en cada consulta), o se reescriben.
- **La seguridad de la base depende de Supabase Auth.** Las funciones leen `auth.uid()` y `auth.jwt()` para exigir 2FA y aplicar el ámbito de cada usuario. En RDS hay que recrear esas funciones y los roles, y configurar la validación del token de Supabase. Un error ahí deja datos de ventas visibles a quien no debe, así que requiere pruebas de seguridad completas.
- **Las llaves foráneas a `auth.users` se rompen** (34 referencias): los usuarios quedan en una base y sus perfiles en otra, sin integridad garantizada entre ambas.
- **Latencia:** si RDS queda en us-west-2, igual que Vercel y Supabase, el efecto es pequeño (estimación: pocos milisegundos por el salto adicional).
- **Dos proveedores, dos facturas, dos lugares donde buscar una falla.**

## 4. Plan y riesgos de la migración

Estimaciones en días-persona de un desarrollador que ya conoce la app. Son órdenes de magnitud, no un compromiso.

| Paso | Opción B (solo la base) | Opción C (salida total) |
|---|---|---|
| 1. Crear cuenta y red en AWS, instancia RDS, respaldos, alarmas | 1–2 | 1–2 |
| 2. Adaptar las 40 migraciones: crear esquema `auth` mínimo, roles, quitar `storage.*`, sustituir llaves a `auth.users` | 2–3 | 3–4 |
| 3. API de datos: alojar PostgREST o reescribir 183 llamadas en 40+ archivos | 3–6 | 8–15 |
| 4. Inicio de sesión: Cognito, pantallas, 2FA, invitación, recuperación, verificación en `proxy.ts` y en la base | — | 6–10 |
| 5. Archivos: S3, URL prefirmadas, copiar los 4 depósitos | — | 2–3 |
| 6. Scripts de operación (`ingest`, `publicar`, `invitar`, embeddings) y entorno local | 1–2 | 2–3 |
| 7. Pruebas: funcionales, de permisos por perfil y ámbito, y de rendimiento | 2–3 | 3–5 |
| 8. Ensayo de corte y corte real | 1–2 | 1–2 |
| **Total** | **10–18** | **25–40** |

**Tiempo de corte.** La copia de 1.17 GB (volcado y restauración) toma del orden de 15 a 30 minutos (estimación). Con verificación y cambio de variables en Vercel: ventana de 1 a 2 horas en la opción B y de 2 a 4 horas en la C, fuera de horario. La app solo recibe datos una vez al mes, así que basta con no cargar ventas durante la ventana.

**Qué se pierde o cambia:**

- **Panel de Supabase**: editor de tablas y SQL, registros, asesor de rendimiento y de seguridad, gestión de usuarios. En AWS hay consola y métricas, pero cada cosa en un servicio distinto y sin editor de datos.
- **Agrupador de conexiones (Supavisor)**: viene incluido en Supabase. En AWS, RDS Proxy cuesta aparte y no es alcanzable desde Vercel sin red privada.
- **Respaldos**: aquí RDS gana. Incluye restauración a un punto en el tiempo con hasta 35 días de retención sin costo adicional (política de AWS, no verificada en esta consulta); en Supabase el plan Pro da respaldos diarios de 7 días y la restauración a un punto en el tiempo cuesta $100 al mes extra.
- **Migraciones con la CLI de Supabase**: `supabase db push` dejaría de ser el camino normal. Habría que aplicarlas con otra herramienta o con la CLI apuntando a una base externa (por verificar). El entorno local (`supabase start`) ya no sería igual a producción.
- **Usuarios**: en la opción C las claves y el 2FA no se trasladan a Cognito; cada persona recibe una invitación nueva. Con 2 usuarios hoy es trivial; con decenas, ya no.
- **Operación**: parches de versión, parámetros de Postgres, alarmas y control de costos pasan a ser responsabilidad del equipo.

**Riesgos principales:**

1. **Seguridad de los datos**: rehacer la verificación de sesión, 2FA y ámbito es donde un error tiene más consecuencias.
2. **Que no mejore el rendimiento**: una instancia de 4 GB en RDS y una de 4 GB en Supabase corren sobre la misma infraestructura de AWS y el mismo tipo de disco. La mejora viene de la memoria, no del proveedor.
3. **Desarrollo detenido**: durante 2 a 8 semanas el esfuerzo va a la migración y no a funciones del piloto.
4. **Costos ocultos de AWS**: IPv4, créditos de CPU, registros y respaldos adicionales aparecen por separado en la factura.

## 5. Recomendación

**Quedarse en Supabase y subir el cómputo a Medium (4 GB): US$75 al mes.**

Razones:

1. **Ataca la causa.** La base no cabe en 1 GB de memoria. Con 4 GB cabe completa con margen para casi tres años de crecimiento al ritmo actual (unos 60 mil registros al mes).
2. **RDS con la misma memoria da el mismo rendimiento.** No hay ventaja técnica que justifique el cambio.
3. **El ahorro no paga el trabajo.** La salida total ahorra unos $15–20 al mes ($180–240 al año) a cambio de 25 a 40 días-persona. La opción intermedia cuesta más que quedarse.
4. **Es reversible y rápido.** Menos de 2 minutos de corte. Si Medium resulta sobrado se baja a Small ($30); si falta, se sube a Large ($125).

Migrar a AWS tendría sentido por razones que no son de costo: una política corporativa que obligue a tener todo en una cuenta de AWS de BIA, requisitos de auditoría o de red privada, o la necesidad de alta disponibilidad Multi-AZ. Si alguna aplica, la opción correcta es la C (salida total), planificada como proyecto aparte y no como arreglo de rendimiento.

### Decisiones que quedan para el dueño del proyecto

1. **Aprobar el aumento de $50 al mes** (de $25 a $75) para pasar a Medium.
2. **¿Probar antes Small (2 GB, $30 al mes)?** Cuesta solo $5 más que hoy, pero la base de 1.17 GB entraría muy justa y habría que volver a subir pronto. La recomendación vigente es ir directo a Medium.
3. **¿Existe algún requisito de BIA o de TI que obligue a usar AWS?** Si lo hay, se cotiza la opción C en detalle.
4. **¿Hace falta alta disponibilidad o restauración a un punto en el tiempo?** Hoy no se tiene ninguna. En Supabase la restauración cuesta $100 al mes extra; en RDS viene incluida y Multi-AZ duplica el costo de la instancia.

## Qué está verificado y qué no

- **Verificado en fuente oficial el 30-nov-2026:** todos los precios por hora y por GB de RDS, Aurora, RDS Proxy, S3, Cognito, IPv4 y transferencia de datos de AWS; precios del plan Pro, cómputo, disco, transferencia, IPv4 y restauración a un punto en el tiempo de Supabase. Los totales mensuales son cálculo propio a 730 horas.
- **Estimación propia:** días-persona, tiempos de corte, volumen de transferencia y de archivos, costo de alojar PostgREST, latencia.
- **No verificado en esta consulta:** 100 GB gratuitos de salida de AWS, respaldos gratuitos de RDS hasta el tamaño del disco y retención de 35 días, equivalencia de 1 ACU ≈ 2 GB, precio de la conexión privada de Vercel, precios de SES, compatibilidad de la CLI de Supabase con una base externa, y disponibilidad de pgvector en RDS PostgreSQL 17.
- Los conteos del repositorio son por búsqueda de texto: son aproximados, suficientes para el orden de magnitud.
