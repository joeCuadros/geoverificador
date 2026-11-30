'use client';
import { useId, useState } from 'react';
import type { Ajuste } from '@geoverificador/agente/agente';
import { partirEnlaces } from '../../lib/enlaces.ts';
import { enlaceSeguro, type AvisoApi, type Marcador } from '../../lib/marcadores.ts';
import type { Referencia } from '../../lib/reporte.ts';
import { nombreDeDistrito, ubicacionDeAviso } from '../../lib/ubicacion-aviso.ts';
import { metros, numero, pieDeFuente, referenciaTexto } from './chat-formato.ts';
import type { Envio, RespuestaApi } from './chat-tipos.ts';
import { EstadoChip, Medidor } from './FichaPartes.tsx';
import { IconoAlerta, IconoChevron, IconoCerrar, IconoEnlace, IconoEntorno, IconoFlecha, IconoInfo, IconoMapa, IconoOrden } from './Iconos.tsx';

const PESTANA_NUEVA = '(abre en otra pestaña)';

type Sugerencia = RespuestaApi['sugerencias'][number];
type Chip = RespuestaApi['entendido'][number];
type Tarjeta = NonNullable<RespuestaApi['resultados']>['tarjetas'][number];

/** Un texto con sus enlaces http(s) como enlaces y sin tocar el HTML. */
export function Texto({ texto }: { texto: string }) {
  return (
    <>
      {partirEnlaces(texto).map((p, i) =>
        p.tipo === 'enlace' ? (
          <a key={i} href={p.valor} target="_blank" rel="noopener noreferrer">
            {p.valor}
            <span className="solo-lectores"> {PESTANA_NUEVA}</span>
          </a>
        ) : (
          <span key={i}>{p.valor}</span>
        ),
      )}
    </>
  );
}

/** Las líneas con las que el asistente dice qué tomó, qué corrigió o qué no usó: aclaraciones, no la respuesta. */
const ES_ACLARACION = /^(Tomé como |No tengo datos de|No usé «|Entendí «)/;

/**
 * La respuesta en palabras. Cuando trae resultados, lo que el asistente aclara de su trabajo («Tomé como lugar…», «Entendí…») baja a una línea más discreta y la
 * frase que dice qué encontró queda como lo principal. El texto es el mismo, solo se ordena a la vista.
 */
export function Narracion({ texto, ordenar }: { texto: string; ordenar: boolean }) {
  const lineas = ordenar ? texto.split('\n').map((l) => l.trim()).filter(Boolean) : [];
  if (lineas.length < 2) return <Texto texto={texto} />;
  return (
    <>
      {lineas.map((l, i) =>
        ES_ACLARACION.test(l) ? (
          <span key={i} className="linea linea-aclaracion">
            <IconoInfo />
            <span>
              <Texto texto={l} />
            </span>
          </span>
        ) : (
          <span key={i} className="linea">
            <Texto texto={l} />
          </span>
        ),
      )}
    </>
  );
}

const enviarDe = (s: Sugerencia): Envio => ({ mensaje: s.mensaje ?? s.texto, ajuste: s.ajuste as Ajuste | undefined });

// ------------------------------------------------------------------ Respuestas rápidas

export function Sugerencias({ lista, titulo, deshabilitado, onEnviar }: { lista: Sugerencia[]; titulo: string; deshabilitado: boolean; onEnviar: (e: Envio) => void }) {
  if (lista.length === 0) return null;
  return (
    <div className="sugerencias" role="group" aria-label={titulo}>
      <ul role="list">
        {lista.map((s, i) => (
          <li key={`${s.texto}-${i}`}>
            <button type="button" className={`sugerencia sugerencia-${s.rol}`} disabled={deshabilitado} onClick={() => onEnviar(enviarDe(s))}>
              <span>{s.texto}</span>
              {s.rol === 'ejemplo' && <IconoFlecha />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ Lo que se entendió

function ChipEntendido({ chip, deshabilitado, onEnviar }: { chip: Chip; deshabilitado: boolean; onEnviar: (e: Envio) => void }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  const nombre = `${chip.etiqueta}: ${chip.valor}`;
  return (
    <li className={`chip${chip.corregido ? ' chip-corregido' : ''}${abierto ? ' chip-abierto' : ''}`} data-chip={chip.clave}>
      <div className="chip-fila">
        {chip.cambiar.length > 0 ? (
          <button type="button" className="chip-cuerpo" aria-expanded={abierto} aria-controls={abierto ? id : undefined} disabled={deshabilitado} onClick={() => setAbierto((a) => !a)}>
            <span className="chip-etiqueta">{chip.etiqueta}</span>
            <span className="chip-valor">{chip.valor}</span>
            <span className="chip-flecha">
              <IconoChevron />
            </span>
            <span className="solo-lectores">. Activar para cambiarlo</span>
          </button>
        ) : (
          <span className="chip-cuerpo chip-fijo">
            <span className="chip-etiqueta">{chip.etiqueta}</span>
            <span className="chip-valor">{chip.valor}</span>
          </span>
        )}
        {chip.quitar && (
          <button type="button" className="chip-quitar" aria-label={`Quitar de tu búsqueda: ${chip.etiqueta} (${chip.valor})`} disabled={deshabilitado} onClick={() => onEnviar({ mensaje: `Quitar «${nombre}»`, ajuste: chip.quitar as Ajuste })}>
            <IconoCerrar />
          </button>
        )}
      </div>
      {(chip.detalle || chip.corregido) && (
        <p className="chip-nota">
          {chip.corregido ? 'Lo corregí a partir de lo que escribiste. ' : ''}
          {chip.detalle ?? ''}
        </p>
      )}
      {abierto && chip.cambiar.length > 0 && (
        <div id={id} className="chip-opciones" role="group" aria-label={`Cambiar ${chip.etiqueta.toLowerCase()}`}>
          {chip.cambiar.map((o, i) => (
            <button key={`${o.texto}-${i}`} type="button" className="sugerencia" disabled={deshabilitado} onClick={() => (setAbierto(false), onEnviar(enviarDe(o)))}>
              {o.texto}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

export function Entendido({ chips, deshabilitado, onEnviar }: { chips: Chip[]; deshabilitado: boolean; onEnviar: (e: Envio) => void }) {
  if (chips.length === 0) return null;
  return (
    <section className="entendido" aria-label="Lo que entendí de tu búsqueda">
      <h3 className="entendido-titulo">Lo que entendí</h3>
      <ul className="chips" role="list">
        {chips.map((c) => (
          <ChipEntendido key={c.clave} chip={c} deshabilitado={deshabilitado} onEnviar={onEnviar} />
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ Límites (lo que los datos no dicen)

/**
 * «Límites de estos datos»: lo que estos datos no dicen. Queda abierto en la respuesta más reciente y plegado en las anteriores; cada persona lo abre o lo cierra.
 */
export function Limites({ lineas, abierto }: { lineas: string[]; abierto: boolean }) {
  if (lineas.length === 0) return null;
  return (
    <div className="limites">
      <details open={abierto}>
        <summary>
          <IconoInfo />
          <span className="limites-titulo">Límites de estos datos</span>
          <span className="limites-flecha">
            <IconoChevron />
          </span>
        </summary>
        <ul>
          {lineas.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ Avisos

const nombreBonito = nombreDeDistrito;

function TarjetaAviso({ t, aviso, marcador, activo, onEnfocar, onVerEntorno, comparando, onComparar }: { t: Tarjeta; aviso: AvisoApi | null; marcador: Marcador | null; activo: boolean; onEnfocar: (m: Marcador) => void; onVerEntorno: (aviso: AvisoApi, boton: HTMLElement) => void; comparando: boolean; onComparar?: (aviso: { id: number; titulo: string }) => void }) {
  const url = enlaceSeguro(t.url);
  const ubicacion = aviso ? ubicacionDeAviso(aviso) : ubicacionDeAviso({ lat: null, lon: null, distrito: t.distrito, ubicacionAproximada: null });
  const idMotivo = `motivo-${t.id}`;
  const datos = [t.tipo ? t.tipo.charAt(0).toUpperCase() + t.tipo.slice(1) : null, t.distrito ? nombreBonito(t.distrito) : null, t.areaM2 !== null ? `${numero(t.areaM2)} m²` : null, t.dormitorios !== null ? `${t.dormitorios} dormitorios` : null].filter(Boolean);
  // «US$ 23 695 (≈ S/ 80 728 al cambio de 3.407, 2026-11-12)»: el precio del aviso va grande y su conversión, con su cambio y su fecha, queda debajo.
  const partePrecio = /^(.*?)\s*(\(.*\))$/.exec(t.precioTexto);
  const [precio, conversion] = partePrecio ? [partePrecio[1], partePrecio[2]] : [t.precioTexto, null];
  return (
    // Tocar la tarjeta (fuera de sus botones y enlaces) la elige: su marcador se resalta y el mapa va a él. Con teclado, lo mismo lo hace «Ver en el mapa».
    <li
      className={`tarjeta-aviso${activo ? ' aviso-activo' : ''}${marcador ? ' tarjeta-elegible' : ''}`}
      data-aviso-id={t.id}
      aria-current={activo ? 'true' : undefined}
      onClick={(e) => {
        if (marcador && !(e.target as HTMLElement).closest('a, button, summary, details')) onEnfocar(marcador);
      }}
    >
      <div className="tarjeta-cabecera">
        <span className="tarjeta-posicion">Aviso {t.posicion}</span>
        <div className="tarjeta-titulo">
          <h3 className="aviso-nombre">{t.titulo}</h3>
          <p className="aviso-detalle">{datos.join(' · ') || 'Sin más datos'}</p>
        </div>
        <p className="aviso-precio">
          {precio}
          {conversion && <span className="aviso-precio-nota"> {conversion}</span>}
        </p>
      </div>
      {t.pedidos > 0 && (
        // El resumen se lee antes de abrir nada: cuántos de los criterios pedidos cumplen, cuántos no y cuántos no tienen dato (sin total ni puntaje).
        <p className="aviso-resumen">
          <span className="solo-lectores">Criterios que pediste: </span>
          {t.pedidos - t.sinDato > 0 && <EstadoChip estado="cumple" texto={`${t.cumplidos} de ${t.pedidos - t.sinDato} cumplen`} />}
          {t.pedidos - t.sinDato - t.cumplidos > 0 && <EstadoChip estado="no_cumple" texto={`${t.pedidos - t.sinDato - t.cumplidos} no cumple${t.pedidos - t.sinDato - t.cumplidos === 1 ? '' : 'n'}`} />}
          {t.sinDato > 0 && <EstadoChip estado="sin_dato" texto={`${t.sinDato} sin dato`} />}
        </p>
      )}
      {t.criterios.length > 0 && (
        <dl className="criterios">
          {t.criterios.map((c) => (
            <div key={c.id} className={`criterio criterio-${c.estado}`}>
              <dt>{c.etiqueta}</dt>
              <dd>
                <span className="criterio-linea">
                  <EstadoChip estado={c.estado} />
                  <span className="criterio-valor">{c.valor}</span>
                </span>
                <span className="criterio-pie">
                  Pediste: {c.pedido}
                  {pieDeFuente(c.fuente, c.fecha) ? ` · ${pieDeFuente(c.fuente, c.fecha)}` : ''}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {t.criterios.length > 0 && (
        <details className="limites-criterios">
          <summary>
            <span>Qué significa cada dato y sus límites</span>
            <span className="limites-flecha">
              <IconoChevron />
            </span>
          </summary>
          {[...new Map(t.criterios.map((c) => [c.id, c])).values()].map((c) => (
            <p key={c.id}>
              <strong>{c.etiqueta}.</strong> {c.nota}
            </p>
          ))}
        </details>
      )}
      <p className="aviso-fuente">
        Visto por última vez el {t.vistoPorUltimaVez} · Fuente: {t.fuente}
        {t.tambienEn.length ? ` · también en ${t.tambienEn.join(', ')}` : ''}
        {t.tipoInferido ? ' · el tipo se dedujo del título' : ''}
        {t.esProyecto ? ' · es un proyecto en venta' : ''}
      </p>
      <div className="aviso-acciones">
        {/* La acción principal: ver la ficha del punto con su tablero «Entorno por anillos». Sin coordenadas se ofrece el entorno aproximado del distrito (y se dice así); sin distrito, no hay acción. */}
        {ubicacion.tipo === 'exacta' && aviso && (
          <button type="button" className="boton-aviso-principal" aria-label={`Ver ficha y entorno: ${t.titulo}`} onClick={(e) => onVerEntorno(aviso, e.currentTarget)}>
            <IconoEntorno />
            Ver ficha y entorno
          </button>
        )}
        {ubicacion.tipo === 'aproximada' && aviso && (
          <button type="button" className="boton-aviso-principal" aria-label={`Ver entorno aproximado del distrito ${ubicacion.distrito}: ${t.titulo}`} aria-describedby={idMotivo} onClick={(e) => onVerEntorno(aviso, e.currentTarget)}>
            <IconoEntorno />
            Ver entorno aproximado del distrito
          </button>
        )}
        {ubicacion.tipo === 'ninguna' && (
          <button type="button" className="boton-aviso-principal" aria-disabled="true" aria-describedby={idMotivo} onClick={(e) => e.preventDefault()}>
            <IconoEntorno />
            Ver ficha y entorno
          </button>
        )}
        {marcador && (
          <button type="button" className="boton-secundario" aria-label={`Ver en el mapa: ${t.titulo}`} onClick={() => onEnfocar(marcador)}>
            <IconoMapa />
            Ver en el mapa
          </button>
        )}
        {onComparar && marcador && (
          <button type="button" className="boton-secundario boton-comparar" aria-pressed={comparando} aria-label={`${comparando ? 'Quitar de comparar' : 'Agregar a comparar'}: ${t.titulo}`} onClick={() => onComparar({ id: t.id, titulo: t.titulo })}>
            {comparando ? 'Quitar de comparar' : 'Agregar a comparar'}
          </button>
        )}
        {url && (
          <a className="boton-enlace" href={url} target="_blank" rel="noopener noreferrer">
            <IconoEnlace />
            Abrir el aviso original
            <span className="solo-lectores">
              {' '}
              de {t.titulo} {PESTANA_NUEVA}
            </span>
          </a>
        )}
        {ubicacion.tipo === 'ninguna' && (
          <p id={idMotivo} className="aviso-sin-mapa">
            Sin ubicación conocida: no aparece en el mapa. {ubicacion.motivo}
          </p>
        )}
        {ubicacion.tipo === 'aproximada' && (
          <p id={idMotivo} className="aviso-sin-mapa aviso-aproximado">
            Sin coordenadas: no aparece en el mapa. El entorno que se mostraría es el del centro del distrito de {ubicacion.distrito}, no el del aviso.
          </p>
        )}
      </div>
    </li>
  );
}

export function Resultados({ r, avisos, ubicados, activo, vivo, onEnfocar, onVerEntorno, comparados = [], onComparar }: { r: NonNullable<RespuestaApi['resultados']>; avisos: AvisoApi[]; ubicados: Marcador[]; activo: number | null; vivo: boolean; onEnfocar: (m: Marcador) => void; onVerEntorno: (aviso: AvisoApi, lista: AvisoApi[], boton: HTMLElement) => void; comparados?: readonly number[]; onComparar?: (aviso: { id: number; titulo: string }) => void }) {
  const marcador = (id: number) => ubicados.find((m) => m.id === id) ?? null;
  const conMapa = r.tarjetas.filter((t) => marcador(t.id));
  const sinMapa = r.tarjetas.filter((t) => !marcador(t.id));
  const lista = (ts: Tarjeta[], clase: string) => (
    <ul className={clase} role="list">
      {ts.map((t) => (
        <TarjetaAviso key={t.id} t={t} aviso={avisos.find((a) => a.id === t.id) ?? null} marcador={marcador(t.id)} activo={t.id === activo} onEnfocar={onEnfocar} onVerEntorno={(a, boton) => onVerEntorno(a, avisos, boton)} comparando={comparados.includes(t.id)} onComparar={onComparar} />
      ))}
    </ul>
  );
  return (
    <section className="resultados" aria-label="Avisos encontrados">
      <p className="resultados-orden">
        <IconoOrden />
        <span>{r.orden}</span>
      </p>
      {conMapa.length > 0 && (
        <div className="avisos-mapa">
          <p className="avisos-titulo">
            <IconoMapa />
            {conMapa.length === 1 ? '1 aviso ubicado en el mapa' : `${conMapa.length} avisos ubicados en el mapa`}
          </p>
          {lista(conMapa, 'tarjetas')}
        </div>
      )}
      {sinMapa.length > 0 && (
        <div className="avisos-sin-mapa">
          <p className="avisos-titulo">{sinMapa.length === 1 ? '1 aviso sin ubicación conocida (no aparece en el mapa)' : `${sinMapa.length} avisos sin ubicación conocida (no aparecen en el mapa)`}</p>
          {lista(sinMapa, 'tarjetas')}
        </div>
      )}
      {r.notas.length > 0 && (
        <ul className="notas-resultado" role="list">
          {r.notas.map((n) => (
            <li key={n}>
              <IconoInfo />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
      <Limites lineas={r.limites} abierto={vivo} />
    </section>
  );
}

// ------------------------------------------------------------------ Punto del mapa y comparación

/** «Peligro bajo: Escenario…» → el nivel (para marcarlo a la vista) y el resto. Si el texto no empieza así, no hay nivel. */
function nivelDePeligro(texto: string): { nivel: 'bajo' | 'moderado' | 'alto' | 'muy_alto' | null; etiqueta: string; resto: string } {
  const m = /^(Peligro (muy alto|alto|moderado|medio|bajo))\s*:\s*/i.exec(texto);
  if (!m) return { nivel: null, etiqueta: '', resto: texto };
  const palabra = m[2].toLowerCase();
  const nivel = palabra === 'muy alto' ? 'muy_alto' : palabra === 'alto' ? 'alto' : palabra === 'bajo' ? 'bajo' : 'moderado';
  return { nivel, etiqueta: m[1], resto: texto.slice(m[0].length) };
}
const BARRAS: Record<'bajo' | 'moderado' | 'alto' | 'muy_alto', number> = { bajo: 1, moderado: 2, alto: 3, muy_alto: 4 };

function Peligro({ p }: { p: NonNullable<RespuestaApi['ficha']>['peligros'][number] }) {
  const { nivel, etiqueta, resto } = nivelDePeligro(p.texto);
  return (
    <li className="peligro">
      {nivel ? (
        <>
          <span className={`peligro-nivel peligro-${nivel}`}>
            <span className="peligro-barras" aria-hidden="true">
              {[1, 2, 3, 4].map((n) => (
                <i key={n} className={n <= BARRAS[nivel] ? 'lleno' : undefined} />
              ))}
            </span>
            {etiqueta}
          </span>
          <span className="solo-lectores">: </span>
          <span className="peligro-texto">{resto}</span>
        </>
      ) : (
        <span className="peligro-texto">{p.texto}</span>
      )}
      {pieDeFuente(p.fuente, p.fecha) && <span className="criterio-pie">{pieDeFuente(p.fuente, p.fecha)}</span>}
    </li>
  );
}

export function FichaDelPunto({ f, vivo }: { f: NonNullable<RespuestaApi['ficha']>; vivo: boolean }) {
  return (
    <section className="ficha-chat" aria-label="Lo que hay en el punto elegido">
      <dl className="criterios">
        {f.filas.map((x) => {
          const estado = x.estado;
          const referencia: Referencia | null =
            x.umbralM !== null && x.distanciaM !== null && (estado === 'cumple' || estado === 'no_cumple')
              ? { m: x.umbralM, texto: `hasta ${referenciaTexto(x.umbralM)}`, origen: null, proporcion: Math.min(x.distanciaM / (2 * x.umbralM), 1), marca: 0.5 }
              : null;
          const distancia = x.distanciaM !== null ? metros(x.distanciaM) : null;
          return (
            <div key={x.etiqueta} className={`criterio criterio-${estado === 'informativo' ? 'info' : estado}`}>
              <dt>{x.etiqueta}</dt>
              <dd>
                <span className="criterio-linea">
                  <EstadoChip estado={estado} />
                  {x.valor !== null ? (
                    <span className="criterio-valor criterio-texto">{x.valor}</span>
                  ) : x.nombre || distancia ? (
                    <>
                      {x.nombre && <span className="criterio-nombre">{x.nombre}</span>}
                      {distancia && (
                        <span className="criterio-valor criterio-distancia">
                          <span className="solo-lectores">{x.nombre ? ', a ' : 'a '}</span>
                          {distancia}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="criterio-valor criterio-texto">sin dato</span>
                  )}
                </span>
                {referencia && distancia && (
                  <span className="criterio-medidor">
                    <Medidor referencia={referencia} estado={estado} distancia={distancia} />
                  </span>
                )}
                <span className="criterio-pie">
                  {x.umbralM !== null ? `Referencia: ${referenciaTexto(x.umbralM)}` : ''}
                  {pieDeFuente(x.fuente, x.fecha) ? `${x.umbralM !== null ? ' · ' : ''}${pieDeFuente(x.fuente, x.fecha)}` : ''}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
      {f.peligros.length > 0 && (
        <div className="peligros">
          <h3 className="peligros-titulo">
            <IconoAlerta />
            Peligros de contexto (no son una evaluación del punto)
          </h3>
          <ul role="list">
            {f.peligros.map((p) => (
              <Peligro key={p.texto} p={p} />
            ))}
          </ul>
        </div>
      )}
      <Limites lineas={f.limites} abierto={vivo} />
    </section>
  );
}

export function Comparacion({ c }: { c: NonNullable<RespuestaApi['comparacion']> }) {
  return (
    <section className="comparacion" aria-label="Comparación de avisos">
      <div className="comparacion-envoltorio" role="region" aria-label="Comparación lado a lado (se desplaza en horizontal)" tabIndex={0}>
        <table>
          <caption className="solo-lectores">Comparación lado a lado de los avisos {c.columnas.map((x) => x.posicion).join(' y ')}</caption>
          <thead>
            <tr>
              <th scope="col">Dato</th>
              {c.columnas.map((x) => (
                <th key={x.id} scope="col">
                  <span className="tarjeta-posicion">Aviso {x.posicion}</span>{' '}
                  {enlaceSeguro(x.url) ? (
                    <a href={x.url} target="_blank" rel="noopener noreferrer">
                      {x.titulo}
                      <span className="solo-lectores"> {PESTANA_NUEVA}</span>
                    </a>
                  ) : (
                    x.titulo
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.filas.map((f) => (
              <tr key={f.etiqueta}>
                <th scope="row">{f.etiqueta}</th>
                {f.valores.map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.fuentes.length > 0 && (
        <ul className="notas-resultado" role="list">
          {c.fuentes.map((f) => (
            <li key={f.etiqueta}>
              <IconoInfo />
              <span>
                Fuente de «{f.etiqueta}»: {f.fuente}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="resultados-orden">
        <IconoOrden />
        <span>
          {c.nota} Las columnas siguen el orden de la lista de la que vienen, que es un orden de lectura, no una calificación ni una recomendación.
        </span>
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ Esperando

/**
 * Mientras el asistente trabaja. El texto es fijo (no cambia por paso) y no es una región viva: lo que se anuncia a los lectores de pantalla es el titular de la
 * respuesta, una sola vez, desde `Chat`. Los puntos solo se animan si la persona no pidió menos movimiento (globals.css lo apaga).
 */
export function Pensando() {
  return (
    <div className="pensando">
      <span className="pensando-puntos" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>Entendiendo tu mensaje y buscando en los datos…</span>
    </div>
  );
}
