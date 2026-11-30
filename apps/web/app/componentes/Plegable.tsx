'use client';
import { useId, type ReactNode } from 'react';

interface Props {
  titulo: string;
  /** Lo que se ve aun con la sección cerrada: cuántos hay, qué filtro está puesto… */
  resumen?: string;
  abierto: boolean;
  onAlternar: () => void;
  /** Identifica la sección para las pruebas y para quien inspeccione la página. */
  seccion: string;
  children: ReactNode;
}

/**
 * Una sección del tablero que se abre y se cierra (patrón de acordeón de WAI-ARIA): el título es un encabezado de nivel 4 que contiene un botón con `aria-expanded` y
 * `aria-controls`; el cuerpo es una región con nombre y, cerrado, queda fuera del árbol de accesibilidad y del orden del teclado (`hidden`). El encabezado dice cuánto
 * trae la sección aunque esté cerrada. El botón mide al menos 44 px y se maneja con Intro y Espacio, como cualquier botón.
 */
export function Plegable({ titulo, resumen, abierto, onAlternar, seccion, children }: Props) {
  const id = useId();
  return (
    <div className="t-plegable" data-seccion={seccion} data-abierto={abierto ? 'true' : 'false'}>
      <h4 className="t-plegable-cab">
        <button type="button" id={`${id}-b`} className="t-plegable-boton" aria-expanded={abierto} aria-controls={`${id}-c`} onClick={onAlternar}>
          <span className="t-plegable-titulo">{titulo}</span>
          {resumen ? (
            <>
              {' '}
              <span className="t-plegable-resumen">{resumen}</span>
            </>
          ) : null}
          <svg className="t-plegable-flecha" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
            <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </h4>
      <div id={`${id}-c`} role="region" aria-labelledby={`${id}-b`} className="t-plegable-cuerpo" hidden={!abierto}>
        {children}
      </div>
    </div>
  );
}
