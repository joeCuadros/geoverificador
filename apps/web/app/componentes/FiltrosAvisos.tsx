'use client';
import type { Operacion } from '@geoverificador/dominio/avisos';
import type { Envio } from './chat-tipos.ts';
import { OPERACIONES_FILTRO, TIPOS_FILTRO, envioDeOperacion, envioDeTipo } from './filtros-avisos.ts';

interface Props {
  operacion: Operacion;
  /** El tipo elegido (casa, cuarto, departamento u otro que se pidió escribiendo); null si se busca de cualquier tipo. */
  tipo: string | null;
  deshabilitado: boolean;
  onEnviar: (e: Envio) => void;
}

/**
 * Filtros de la lista de avisos: Venta o Alquiler (uno siempre elegido) y Casa, Cuarto, Departamento (se activan y desactivan). Son botones con `aria-pressed`: se alcanzan con
 * Tab y se activan con Espacio o Intro. Cada cambio repite la búsqueda con el resto de lo entendido (el servidor aplica el ajuste), sin escribir nada.
 */
export function FiltrosAvisos({ operacion, tipo, deshabilitado, onEnviar }: Props) {
  return (
    <section className="filtros-avisos" aria-label="Filtros de avisos" data-testid="filtros-avisos">
      <div className="filtros-grupo">
        <span className="solo-lectores" id="filtros-operacion">
          Operación
        </span>
        <div className="filtros-segmentos" role="group" aria-labelledby="filtros-operacion">
          {OPERACIONES_FILTRO.map((o) => (
            <button
              key={o.valor}
              type="button"
              className="filtro-segmento"
              aria-pressed={operacion === o.valor}
              disabled={deshabilitado}
              data-filtro={`operacion-${o.valor}`}
              onClick={() => operacion !== o.valor && onEnviar(envioDeOperacion(o.valor))}
            >
              {o.etiqueta}
            </button>
          ))}
        </div>
      </div>
      <div className="filtros-grupo">
        <span className="solo-lectores" id="filtros-tipo">
          Tipo
        </span>
        <div className="filtros-fichas" role="group" aria-labelledby="filtros-tipo">
          {TIPOS_FILTRO.map((t) => (
            <button key={t.valor} type="button" className="filtro-ficha" aria-pressed={tipo === t.valor} disabled={deshabilitado} data-filtro={`tipo-${t.valor}`} onClick={() => onEnviar(envioDeTipo(t.valor, tipo))}>
              {t.etiqueta}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
