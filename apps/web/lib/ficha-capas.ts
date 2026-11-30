/** Las capas de lectura de la ficha, en su orden: cada una tiene su sección (con ese `id`) y su enlace en la barra fija de la ficha. */
export const CAPAS_DE_FICHA = [
  { id: 'ficha-esencial', texto: 'En pocas palabras' },
  { id: 'ficha-entorno', texto: 'Entorno' },
  { id: 'ficha-temas', texto: 'Por tema' },
  { id: 'ficha-antes', texto: 'Antes de decidir' },
] as const;

/**
 * Cuál es la capa que se está leyendo: la última cuyo borde de arriba ya llegó al umbral (el alto de lo que queda fijo arriba, más un margen). `arriba` es la distancia del borde
 * de arriba de la sección al de la zona que se desplaza. Con la ficha desplazada hasta el final, la última cuenta aunque su sección sea tan corta que no alcance el umbral.
 */
export function capaActual(secciones: readonly { id: string; arriba: number }[], umbral: number, alFinal: boolean): string | null {
  if (secciones.length === 0) return null;
  if (alFinal) return secciones[secciones.length - 1].id;
  let actual = secciones[0].id;
  for (const s of secciones) if (s.arriba <= umbral) actual = s.id;
  return actual;
}
