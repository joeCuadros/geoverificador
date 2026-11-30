'use client';
import type { NivelSemaforo } from '@geoverificador/dominio/semaforo';
import type { GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import { ESTILO_DE_GRUPO, textoDeNivel, textoDeRadio, trazoDeForma, type FilaDeGrupo } from '../../lib/tablero.ts';
import { colorDeTexto } from './dibujo.ts';

/**
 * El dibujo de cada nivel del semáforo: cada uno tiene su forma (círculo con marca, triángulo con exclamación, rombo con cruz), así que el nivel no depende del color
 * (se lee también con el texto que lo acompaña: «Verde», «Ámbar», «Rojo»).
 */
export function IconoNivel({ nivel, tam = 16 }: { nivel: NivelSemaforo; tam?: number }) {
  return (
    <svg className="nivel-icono" viewBox="0 0 20 20" width={tam} height={tam} aria-hidden="true" focusable="false">
      {nivel === 'verde' && (
        <>
          <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M6.2 10.4l2.6 2.6 5-5.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {nivel === 'ambar' && (
        <>
          <path d="M10 2.4l8 14.2H2z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M10 8v3.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="10" cy="14.1" r="1" fill="currentColor" />
        </>
      )}
      {nivel === 'rojo' && (
        <>
          <path d="M10 1.8l8.2 8.2-8.2 8.2L1.8 10z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M7.4 7.4l5.2 5.2M12.6 7.4l-5.2 5.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** El nivel de un grupo o del global: icono, palabra y color a la vez. */
export function InsigniaDeNivel({ nivel, texto }: { nivel: NivelSemaforo; texto?: string }) {
  return (
    <span className={`nivel nivel-${nivel}`} data-nivel={nivel}>
      <IconoNivel nivel={nivel} />
      {texto ?? textoDeNivel(nivel)}
    </span>
  );
}

/** La marca de un grupo de servicio: su forma, su letra y su color, los mismos del marcador en el mapa. */
export function IconoGrupo({ grupo, tam = 24 }: { grupo: GrupoServicio; tam?: number }) {
  const e = ESTILO_DE_GRUPO[grupo];
  return (
    <svg className="grupo-icono" viewBox="0 0 24 24" width={tam} height={tam} aria-hidden="true" focusable="false" data-forma={e.forma}>
      <path d={trazoDeForma(e.forma)} fill={e.color} stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round" />
      <text x="12" y="16" textAnchor="middle" fill={colorDeTexto(e.color)} fontSize="11" fontWeight="700" fontFamily="var(--sans)">
        {e.letra}
      </text>
    </svg>
  );
}

/** El porcentaje de un grupo como barra de 0 a 100, con una marca en cada umbral (ámbar y verde). Es una ayuda visual: el valor y el nivel están escritos al lado. */
export function BarraDeNivel({ pct, nivel, umbrales }: { pct: number; nivel: NivelSemaforo; umbrales: { verde: number; ambar: number } }) {
  return (
    <svg className={`barra-nivel barra-${nivel}`} viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect className="barra-fondo" x="0" y="0" width="100" height="8" rx="2" />
      <rect className="barra-relleno" x="0" y="0" width={Math.max(0, Math.min(100, pct))} height="8" rx="2" />
      {[umbrales.ambar, umbrales.verde].map((u) => (
        <line key={u} className="barra-umbral" x1={u} x2={u} y1="-1" y2="9" />
      ))}
    </svg>
  );
}

/** Cuántos servicios del grupo hay dentro de cada anillo: una barrita por anillo con la misma escala para todos los grupos, y la cifra escrita. */
export function BarrasPorAnillo({ fila }: { fila: Pick<FilaDeGrupo, 'porAnillo' | 'etiqueta'> }) {
  return (
    <span className="barras-anillo">
      {fila.porAnillo.map((a, i) => (
        <span key={a.radioM} className="barra-anillo">
          <span className="barra-anillo-et">{textoDeRadio(a.radioM)}</span>
          <svg className={`barra-anillo-svg barra-anillo-${Math.min(i, 2)}`} viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect className="barra-fondo" x="0" y="0" width="100" height="8" rx="2" />
            <rect className="barra-relleno" x="0" y="0" width={a.ancho * 100} height="8" rx="2" />
          </svg>
          <span className="barra-anillo-n">
            {a.n}
            <span className="solo-lectores">{a.n === 1 ? ' servicio' : ' servicios'} hasta {textoDeRadio(a.radioM)}</span>
          </span>
        </span>
      ))}
    </span>
  );
}
