import { readFileSync } from 'node:fs';
import { pesosDesdeTexto, pesosPorOmision, type PesosSemaforo } from '@geoverificador/dominio/semaforo';

/**
 * Los pesos del semáforo (ADR 0009). La variable de entorno `SEMAFORO_PESOS` puede traer el JSON parcial tal cual (empieza con «{») o la ruta de un
 * archivo que lo tenga; se combina sobre los pesos de convención del proyecto. Un valor roto no tumba el servidor: se avisa en el registro y se usan los de por omisión.
 */
export function cargarPesos(valor: string | undefined, leerArchivo: (ruta: string) => string = (ruta) => readFileSync(ruta, 'utf8')): PesosSemaforo {
  const texto = valor?.trim() ?? '';
  if (!texto) return pesosPorOmision;
  try {
    return pesosDesdeTexto(texto.startsWith('{') ? texto : leerArchivo(texto));
  } catch (e) {
    console.error('SEMAFORO_PESOS no se pudo usar; se usan los pesos por omisión:', e instanceof Error ? e.message : String(e));
    return pesosPorOmision;
  }
}

let cargados: PesosSemaforo | null = null;
/** Los pesos de este proceso: la variable de entorno se lee una sola vez. */
export function losPesos(): PesosSemaforo {
  cargados ??= cargarPesos(process.env.SEMAFORO_PESOS);
  return cargados;
}
/** Para pruebas: vuelve a leer la variable en la próxima llamada. */
export function olvidarPesos(): void {
  cargados = null;
}
