import type { Operacion } from '@geoverificador/dominio/avisos';
import type { Envio } from './chat-tipos.ts';

/**
 * Lo que dice y envía la barra de filtros de avisos (FiltrosAvisos.tsx): Venta o Alquiler, y Casa, Cuarto o Departamento.
 * Lo que muestra sale de la consulta que devolvió el servidor; lo que envía es un `ajuste` (el mismo camino de los chips de «Lo que entendí»), así que cada cambio
 * repite la búsqueda de avisos con el resto de lo entendido.
 */
export type TipoFiltro = 'casa' | 'cuarto' | 'departamento';

export const OPERACIONES_FILTRO: { valor: Operacion; etiqueta: string }[] = [
  { valor: 'venta', etiqueta: 'Venta' },
  { valor: 'alquiler', etiqueta: 'Alquiler' },
];

export const TIPOS_FILTRO: { valor: TipoFiltro; etiqueta: string }[] = [
  { valor: 'casa', etiqueta: 'Casa' },
  { valor: 'cuarto', etiqueta: 'Cuarto' },
  { valor: 'departamento', etiqueta: 'Departamento' },
];

/** Lo que la barra marca: la operación (venta si la persona no dijo otra, que es lo que se busca) y el tipo, si hay uno elegido. */
export function filtrosDeConsulta(c: { operacion?: Operacion | null; tipo?: string | null } | null | undefined): { operacion: Operacion; tipo: string | null } {
  return { operacion: c?.operacion ?? 'venta', tipo: c?.tipo ?? null };
}

/** Elegir Venta o Alquiler. El mensaje es lo que aparece como lo que dijo la persona. */
export function envioDeOperacion(valor: Operacion): Envio {
  return { mensaje: valor === 'alquiler' ? 'Ver alquileres' : 'Ver ventas', ajuste: { accion: 'poner_operacion', valor } };
}

/** Tocar un tipo lo elige; tocar el que ya está elegido lo quita (se busca de cualquier tipo). */
export function envioDeTipo(valor: TipoFiltro, actual: string | null): Envio {
  const nombre = TIPOS_FILTRO.find((t) => t.valor === valor)!.etiqueta.toLowerCase();
  if (actual === valor) return { mensaje: 'Cualquier tipo', ajuste: { accion: 'poner_tipo', valor: 'cualquiera' } };
  return { mensaje: `Solo ${nombre === 'departamento' ? 'departamentos' : `${nombre}s`}`, ajuste: { accion: 'poner_tipo', valor } };
}
