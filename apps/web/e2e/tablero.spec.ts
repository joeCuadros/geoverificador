/**
 * El tablero del entorno dentro de la ficha (ADR 0009): el semáforo con su «¿Por qué?», las filas por grupo con sus conteos por anillo, los servicios cercanos
 * con su fuente, los peligros y los controles de los anillos; y cómo se corresponden con el mapa (el mismo servicio se resalta en la lista y en el mapa).
 */
import type { Page } from '@playwright/test';
import { abrir, abrirTablero, expect, filaDeServicio, ficha, mapa, marcadorDeServicio, tablero, test } from './apoyo.ts';

type Entorno = Awaited<ReturnType<typeof abrirTablero>>;

/** Cuántos servicios entran como máximo en el mapa (`TOPE_DE_SERVICIOS_EN_MAPA` de lib/tablero.ts): los demás solo están en la lista. */
const TOPE_EN_MAPA = 1500;

/** El grupo con menos servicios (pero alguno) dentro del anillo exterior: sus marcadores no se pisan y se pueden señalar uno por uno. */
function grupoPequeno(e: Entorno): string {
  const ultimo = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo as Record<string, { n: number }>;
  const [grupo] = Object.entries(ultimo)
    .filter(([, c]) => c.n > 0)
    .sort((a, b) => a[1].n - b[1].n || a[0].localeCompare(b[0]))[0];
  return grupo;
}
const filaDeGrupo = (page: Page, grupo: string) => tablero(page).locator(`li.t-fila[data-grupo="${grupo}"]`);
const etiquetaDe = async (page: Page, grupo: string) => (await filaDeGrupo(page, grupo).locator('.t-fila-nombre').innerText()).trim();

test.describe('tablero del entorno', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('el semáforo dice su nivel con un icono y una palabra, y que es una convención y no una recomendación', async ({ page }) => {
    const e = await abrirTablero(page);
    const global = tablero(page).getByTestId('semaforo-global');
    await expect(global).toHaveAttribute('data-nivel', e.semaforo.global.nivel);
    await expect(global).toContainText(/Verde|Ámbar|Rojo/);
    await expect(global).toContainText(/\d+(,\d)? %/);
    expect(await global.locator('svg').count()).toBe(1); // el nivel tiene su forma: el color no es lo único que lo dice
    await expect(global).toContainText('Convención del proyecto, no es una recomendación.');
    // Nada que nombre un lugar «bueno» ni aconseje.
    await expect(tablero(page)).not.toContainText(/buen lugar|el mejor|la mejor|te recomendamos|te conviene/i);
  });

  test('«¿Por qué?» abre cómo se llegó al semáforo —explicación, peligros y pesos usados— y se vuelve a cerrar', async ({ page }) => {
    const e = await abrirTablero(page);
    const boton = tablero(page).getByRole('button', { name: '¿Por qué?' });
    const porque = tablero(page).getByTestId('semaforo-porque');
    await expect(boton).toHaveAttribute('aria-expanded', 'false');
    await expect(porque).toBeHidden();
    await boton.click();
    await expect(boton).toHaveAttribute('aria-expanded', 'true');
    await expect(porque).toBeVisible();
    await expect(porque.getByRole('heading', { name: 'Pesos usados' })).toBeVisible();
    await expect(porque).toContainText(/convención/i);
    await expect(porque).toContainText(e.pesos.nota.slice(0, 30));
    // La tabla de pesos trae un renglón por grupo con peso y meta.
    await expect(porque.getByRole('table').getByRole('row')).toHaveCount(Object.keys(e.pesos.grupos).length + 1);
    await expect(porque.getByRole('columnheader', { name: 'Peso en el global' })).toBeVisible();
    await expect(porque).toContainText(/Hasta 1 km: peso 1/);
    // Es una convención: no es una recomendación.
    await expect(porque).toContainText(/No es una recomendación/);
    await boton.press('Enter');
    await expect(boton).toHaveAttribute('aria-expanded', 'false');
    await expect(porque).toBeHidden();
  });

  test('cada grupo muestra su nivel con icono y palabra, su porcentaje y sus conteos por anillo', async ({ page }) => {
    const e = await abrirTablero(page);
    const filas = tablero(page).locator('li.t-fila');
    await expect(filas).toHaveCount(e.semaforo.grupos.length);
    for (const g of e.semaforo.grupos) {
      const fila = filaDeGrupo(page, g.grupo);
      await expect(fila.locator('.nivel')).toContainText(/Verde|Ámbar|Rojo/);
      expect(await fila.locator('.nivel svg').count(), g.grupo).toBe(1);
      const conteos = (await fila.locator('.barra-anillo-n').allInnerTexts()).map((t) => Number(t.trim().split(/\s/)[0]));
      expect(conteos, g.grupo).toEqual(e.metricas.anillos.map((a: any) => a.porGrupo[g.grupo].n));
    }
    // Los grupos que no cuentan en el semáforo lo dicen.
    const sinPeso = e.semaforo.grupos.find((g: any) => !g.contabiliza);
    if (sinPeso) await expect(filaDeGrupo(page, sinPeso.grupo)).toContainText(/no suma ni resta/);
  });

  test('tocar un grupo filtra el mapa y la lista a ese grupo; quitar el filtro los devuelve', async ({ page }) => {
    const e = await abrirTablero(page);
    const grupo = grupoPequeno(e);
    const total = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo[grupo].n;
    const etiqueta = await etiquetaDe(page, grupo);
    const boton = filaDeGrupo(page, grupo).getByRole('button', { name: `Filtrar por ${etiqueta}` });
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    // La lista: solo ese grupo y su cuenta.
    await expect(tablero(page).locator('li.t-servicio')).toHaveCount(Math.min(total, 20));
    expect(await tablero(page).locator('li.t-servicio').evaluateAll((ls) => [...new Set(ls.map((l) => l.getAttribute('data-grupo')))])).toEqual([grupo]);
    await expect(tablero(page).getByTestId('cuenta-servicios')).toContainText(`Mostrando ${Math.min(total, 20)} de ${total}`);
    // El mapa: solo marcadores de ese grupo.
    await expect(mapa(page)).toHaveAttribute('data-servicios', String(total));
    expect(await mapa(page).locator('[data-servicio]').evaluateAll((ms) => [...new Set(ms.map((m) => m.getAttribute('data-grupo')))])).toEqual([grupo]);
    // Quitar el filtro (desde la lista) devuelve todos los grupos.
    await tablero(page).getByTestId('lista-servicios').getByRole('button', { name: new RegExp(`^Grupo: ${etiqueta}\\. Quitar filtro$`) }).click();
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    await expect(mapa(page)).not.toHaveAttribute('data-servicios', String(total));
    // También con el teclado: Intro sobre la fila.
    await boton.focus();
    await page.keyboard.press('Enter');
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
  });

  test('la lista se filtra por anillo (acumulado), va de lo más cercano a lo más lejano y cada servicio dice su fuente', async ({ page }) => {
    const e = await abrirTablero(page);
    const dentro = e.servicios.filter((s: any) => s.distanciaM <= e.radios[0]).length;
    await tablero(page).getByRole('button', { name: 'Hasta 1 km' }).click();
    await expect(tablero(page).getByRole('button', { name: 'Hasta 1 km' })).toHaveAttribute('aria-pressed', 'true');
    await expect(tablero(page).getByTestId('cuenta-servicios')).toContainText(new RegExp(`de ${dentro}(,| \\(|\\.)`));
    // Orden por distancia creciente y fuente a la vista en cada fila.
    const distancias = await tablero(page).locator('li.t-servicio .t-servicio-dist').allInnerTexts();
    const metros = distancias.map((t) => (/km/.test(t) ? Number(t.replace(/[^\d,]/g, '').replace(',', '.')) * 1000 : Number(t.replace(/\D/g, ''))));
    expect(metros).toEqual([...metros].sort((a, b) => a - b));
    const filas = tablero(page).locator('li.t-servicio');
    for (let i = 0; i < Math.min(await filas.count(), 5); i++) await expect(filas.nth(i)).toContainText(/Fuente: .+ · (datos del|sin fecha registrada)|Fuente no registrada/);
    await expect(filas.first()).toContainText(/Hasta 1 km/);
  });

  test('pasar el ratón por una fila resalta su marcador en el mapa, y el marcador resalta su fila', async ({ page }) => {
    const e = await abrirTablero(page);
    const grupo = grupoPequeno(e);
    await filaDeGrupo(page, grupo).getByRole('button').click();
    const id: string = e.servicios.filter((s: any) => s.grupo === grupo)[0].id;
    const fila = filaDeServicio(page, id);
    const marcador = marcadorDeServicio(page, id);
    await expect(marcador).toHaveCount(1);
    await expect(marcador).not.toHaveClass(/ent-activo/);
    // Fila -> marcador (ratón).
    await fila.getByRole('button').hover();
    await expect(marcador).toHaveClass(/ent-activo/);
    await expect(fila).toHaveClass(/t-activo/);
    await page.mouse.move(0, 0);
    await expect(marcador).not.toHaveClass(/ent-activo/);
    // Fila -> marcador (foco del teclado).
    await fila.getByRole('button').focus();
    await expect(marcador).toHaveClass(/ent-activo/);
    await fila.getByRole('button').blur();
    await expect(marcador).not.toHaveClass(/ent-activo/);
    // Marcador -> fila.
    await marcador.dispatchEvent('mouseover');
    await expect(fila).toHaveClass(/t-activo/);
    await expect(marcador).toHaveClass(/ent-activo/);
    await marcador.dispatchEvent('mouseout');
    await expect(fila).not.toHaveClass(/t-activo/);
  });

  test('tocar un servicio en la lista lo elige: su marcador queda resaltado y abre su cuadro con la distancia, el anillo y la fuente', async ({ page }) => {
    const e = await abrirTablero(page);
    const grupo = grupoPequeno(e);
    await filaDeGrupo(page, grupo).getByRole('button').click();
    const id: string = e.servicios.filter((s: any) => s.grupo === grupo)[0].id;
    const boton = filaDeServicio(page, id).getByRole('button');
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    await expect(marcadorDeServicio(page, id)).toHaveClass(/ent-activo/);
    const cuadro = page.locator('.leaflet-popup .cuadro-aviso');
    await expect(cuadro).toBeVisible();
    await expect(cuadro).toContainText(/Hasta \d|De \d/);
    await expect(cuadro).toContainText(/Fuente/);
    // Volver a tocarlo lo suelta.
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    // Con el ratón y el foco aún sobre la fila sigue resaltado; al irse, ya no.
    await expect(marcadorDeServicio(page, id)).toHaveClass(/ent-activo/);
    await page.mouse.move(0, 0);
    await boton.blur();
    await expect(marcadorDeServicio(page, id)).not.toHaveClass(/ent-activo/);
  });

  test('tocar un marcador del mapa elige su fila en la lista del tablero', async ({ page }) => {
    const e = await abrirTablero(page);
    const grupo = grupoPequeno(e);
    await filaDeGrupo(page, grupo).getByRole('button').click();
    const id: string = e.servicios.filter((s: any) => s.grupo === grupo)[0].id;
    await page.getByRole('tab', { name: 'Asistente' }).click();
    // El marcador puede quedar bajo otro (el de la ficha): se le manda el clic al marcador mismo.
    await marcadorDeServicio(page, id).dispatchEvent('click');
    // El cambio de pestaña se anuncia y la fila queda elegida.
    await expect(page.getByTestId('anuncio-de-pestana')).toContainText(/Ficha del punto/);
    await expect(page.getByRole('tab', { name: 'Ficha del punto' })).toHaveAttribute('aria-selected', 'true');
    await expect(filaDeServicio(page, id).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  test('ocultar un anillo quita del mapa los servicios de su franja; la lista no cambia', async ({ page }) => {
    const e = await abrirTablero(page);
    await expect(mapa(page)).toHaveAttribute('data-servicios', String(Math.min(TOPE_EN_MAPA, e.servicios.length)));
    const dentro = e.servicios.filter((s: any) => s.distanciaM <= e.radios[0]).length;
    await tablero(page).getByRole('checkbox', { name: /^Ver en el mapa el anillo 2/ }).uncheck();
    await expect(mapa(page)).toHaveAttribute('data-servicios', String(Math.min(TOPE_EN_MAPA, dentro)));
    await expect(tablero(page).getByTestId('cuenta-servicios')).toContainText(`de ${e.servicios.length}`);
    await tablero(page).getByRole('checkbox', { name: /^Ver en el mapa el anillo 1/ }).uncheck();
    await expect(mapa(page)).toHaveAttribute('data-servicios', '0');
    await expect(mapa(page).locator('[data-servicio]')).toHaveCount(0);
  });

  test('si hay más servicios de los que caben en el mapa, lo dice y reparte el cupo entre los grupos', async ({ page }) => {
    const e = await abrirTablero(page);
    test.skip(e.servicios.length <= TOPE_EN_MAPA, `solo aplica donde hay más de ${TOPE_EN_MAPA} servicios`);
    await expect(tablero(page).getByTestId('nota-cupo-mapa')).toContainText(`${TOPE_EN_MAPA} de ${e.servicios.length}`);
  });

  test('los peligros cercanos se listan con su distancia, su anillo y su fuente, y se aclara que son contexto', async ({ page }) => {
    const e = await abrirTablero(page);
    const peligros = tablero(page).getByTestId('peligros');
    await expect(tablero(page).getByRole('heading', { name: /^Peligros cercanos/ })).toBeVisible();
    await expect(peligros).toContainText(/contexto de riesgo/);
    if (e.peligros.length) {
      await expect(peligros.locator('li.t-peligro')).toHaveCount(e.peligros.length);
      await expect(peligros.locator('li.t-peligro').first()).toContainText(/Hasta \d|De \d|dentro del área/);
      await expect(peligros.locator('li.t-peligro').first()).toContainText(/Fuente/);
    } else await expect(peligros).toContainText(/No hay peligros registrados/);
  });

  test('el contenido de siempre de la ficha sigue ahí y el enlace «Entorno» lleva al tablero', async ({ page }) => {
    await abrirTablero(page);
    for (const id of ['construir', 'cerca', 'moverse', 'servicios', 'riesgos']) await expect(ficha(page).locator(`#ficha-g-${id}`)).toBeAttached();
    const nav = ficha(page).getByRole('navigation', { name: 'Secciones de la ficha' });
    await expect(nav.getByRole('link').first()).toHaveText('Entorno');
    for (const texto of ['Qué comprobar', 'Límites']) await expect(nav.getByRole('link', { name: texto })).toBeVisible();
    await nav.getByRole('link', { name: 'Entorno' }).click();
    await expect(ficha(page).getByRole('heading', { level: 3, name: 'Entorno por anillos' })).toBeFocused();
  });

  test('si el servidor falla se dice con un botón «Reintentar», y al volver se muestran los datos', async ({ page }) => {
    await page.route('**/api/entorno*', (ruta) => ruta.fulfill({ status: 500, json: { error: 'No se pudo medir el entorno de este punto. Intenta de nuevo.' } }));
    await page.getByRole('button', { name: 'Ver ficha del centro del mapa' }).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'error');
    await expect(tablero(page).getByRole('alert')).toContainText('No se pudo medir el entorno');
    await page.unroute('**/api/entorno*');
    await tablero(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(tablero(page).getByTestId('semaforo-global')).toBeVisible();
  });

  test('cuando llegan datos nuevos se anuncian una sola vez, con el nivel y que es una convención', async ({ page }) => {
    await abrirTablero(page);
    const anuncio = tablero(page).getByTestId('anuncio-de-entorno');
    await expect(anuncio).toContainText(/Entorno actualizado: \d+ servicios? hasta 1,5 km; semáforo (verde|ámbar|rojo)/);
    await expect(anuncio).toContainText('Es una convención, no una recomendación.');
  });
});

test.describe('tablero del entorno en un teléfono', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('cabe en 375 px sin desplazamiento horizontal y sus controles miden al menos 44 px', async ({ page }) => {
    await abrir(page);
    await abrirTablero(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // En el teléfono las filas por grupo empiezan cerradas: se abren para medir sus botones.
    await tablero(page).getByRole('button', { name: /^Por grupo de servicio/ }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const boton of [tablero(page).getByRole('button', { name: '¿Por qué?' }), tablero(page).locator('li.t-fila button').first(), tablero(page).getByRole('button', { name: 'Agregar anillo' })]) {
      const caja = (await boton.boundingBox())!;
      expect(caja.height).toBeGreaterThanOrEqual(43.5);
    }
  });
});
