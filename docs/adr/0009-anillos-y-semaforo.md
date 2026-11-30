# 0009 · Anillos de servicio e indicador tipo semáforo

- **Estado:** aceptada (pedida de forma explícita por el dueño del producto; reversible).
- **Fecha:** 2026-11-29
- **Relacionada con:** [0001](0001-principios-del-producto.md) (principios del producto: «sin puntaje»).

## Contexto

`PRODUCT.md` (principio 4 y la descripción del producto), `README.md` («no da un puntaje global») y el ADR 0001 dicen que la aplicación **no da un puntaje**:
«no hay base para decidir cuánto pesa cada variable». El dueño del producto pidió, a pesar de eso, un indicador que muestre de un vistazo, como un semáforo,
qué tan bien servido está un lugar según los servicios que tiene alrededor: dos anillos (1 km y 1,5 km por omisión, que la persona puede cambiar), con
cuántos servicios hay en cada uno y qué porcentaje del total es cada tipo, de modo que lo cercano pese más y los peligros resten.

El pedido contradice la letra de los principios. Este ADR registra cómo se atiende sin esconder lo que el producto prometió.

## Decisión

Se agrega un **indicador por anillos**, separado del resto de la ficha, con estas reglas:

1. **Transparente.** Cada resultado lleva los pesos con los que se calculó y una explicación por grupo («2 servicios en el anillo de 1 000 m, peso 1,0…»).
   Nada se calcula a escondidas: quien ve el semáforo puede ver cómo se llegó a él.
2. **Configurable.** Los pesos, las metas y los umbrales no están en la lógica: viven en `packages/dominio/src/semaforo-pesos.json` y se pueden sustituir
   (`combinarPesos`; la aplicación web los leerá de la variable de entorno `SEMAFORO_PESOS`). La persona puede cambiar los radios de los anillos.
3. **Se declara como convención, no como norma.** Ningún peso ni meta por omisión tiene una fuente oficial: son la convención del proyecto y así se rotulan
   (campo `nota` de los pesos y etiqueta «convención» donde se muestren). Un valor oficial, si aparece, se cita con su fuente y reemplaza al de convención.
4. **Nunca es una recomendación.** Dice cuántos servicios hay cerca y con qué peso se combinaron; no dice «compre», «viva aquí» ni «la mejor zona». No ordena
   zonas ni avisos: se muestra para un punto cada vez.
5. **Separado de los criterios.** No cambia `CUMPLE / NO CUMPLE / SIN DATO` de ningún criterio, ni la búsqueda de zonas, ni el orden por criterios cumplidos del ADR 0001.
   Lo que hoy es informativo (consultorios, comercio, finanzas, comida, recreación) sigue sin tener umbral propio: aquí solo entra al indicador como un grupo
   con su peso, y los consultorios y los puntos de acopio entran con peso 0 por omisión (se cuentan y se muestran, pero no suben ni bajan el semáforo).
6. **Los peligros restan, con tope.** Cada clase de peligro (volcánico, cauce, geológico) resta puntos según el anillo donde cae (más si está en el interior),
   solo cuenta el peor de cada clase y el total de lo que resta tiene un tope. Es contexto de riesgo, no una evaluación de peligro.
7. **Cero servicios es rojo.** Un lugar sin servicios en ningún anillo es siempre rojo; «sin datos de la zona» no se presenta como verde.

### Cómo se calcula (resumen)

- Servicios a `r` metros o menos del punto, medidos con el haversine del núcleo (al borde si son polígonos), repartidos en anillos acumulados. Las cifras de
  `metricasPorAnillo` son conteos crudos.
- Para cada grupo (salud, educación, transporte…): `equivalentes = Σ (peso del anillo × servicios solo de esa franja)`; `porcentaje = mín(100, 100 × equivalentes / meta)`.
  La **meta** es la cantidad que llena el grupo: así 600 restaurantes no tapan a un único hospital.
- Nivel por grupo y global: verde si el porcentaje llega al umbral verde, ámbar si llega al ámbar, rojo si no.
- Global: promedio de los grupos ponderado por el peso de cada grupo, menos las penalizaciones por peligros, sin bajar de 0.

### Qué sigue valiendo de los principios

- La aplicación estática antigua (`apps/estatica`) **conserva** sus afirmaciones de «no hay puntaje global»; sus pruebas no cambian. El indicador vive en la
  aplicación nueva (`apps/web`) y en el agente.
- «Sin dato» sigue sin ser cero ni «cumple»; el indicador solo cuenta lo que está en la base.
- Cada cifra muestra su fuente; el indicador muestra además sus pesos.

## Límites conocidos

- Los servicios salen de datos oficiales y de OpenStreetMap, que puede tener faltantes; un grupo sin datos cargados sale como ausente, no como un problema del lugar.
- La distancia es en línea recta, no a pie; un río o una pendiente pueden hacer que 1 km no sea 1 km.
- Los pesos son una convención: dos personas razonables elegirían otros. Por eso están a la vista y se pueden cambiar.

## Qué cambia

- `PRODUCT.md` y `README.md` llevan una referencia mínima a este ADR; no se reescriben los principios (los firma el dueño del producto; ver ADR 0001).
- Código: `packages/dominio/src/{categorias-servicio,anillos,semaforo}.ts` y `semaforo-pesos.json`; `packages/datos/src/anillos.ts`.

## Qué pasa si se rechaza

Se apaga el indicador (no se muestra) y se conservan los anillos con sus conteos y porcentajes, que son descriptivos y no puntúan.
