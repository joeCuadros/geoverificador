/**
 * Del aviso del asistente a su ficha y su entorno por anillos, y la navegación de la ficha: la acción principal de cada tarjeta («Ver ficha y entorno»), el entorno aproximado
 * del distrito de un aviso sin coordenadas (siempre rotulado como aproximado), el anterior y el siguiente de la lista, las capas de lectura de la barra fija, Escape y el foco.
 */
import type { Locator, Page } from '@playwright/test';
import { AVISO_1, AVISO_2, CONSULTA_AVISOS, abrir, anillosDibujados, expect, ficha, mapa, preguntar, tablero, test } from './apoyo.ts';

const SIN_UBICACION = 'Departamento de prueba sin ubicación en Yanahuara';
const FRASE_APROXIMADA = 'Ubicación aproximada: centro del distrito Yanahuara — el aviso no trae coordenadas';

const botonDe = (r: Locator, titulo: string) => r.getByRole('button', { name: new RegExp(`^Ver ficha y entorno: ${titulo}$`) });
const barra = (page: Page) => page.getByTestId('ficha-barra');
const capaActual = (page: Page) => barra(page).locator('nav a[aria-current="location"]');

/** El anillo exterior dibujado, en píxeles de pantalla, contra el mapa: ¿entra entero y llena la vista? */
async function anilloExterior(page: Page) {
  return page.evaluate(() => {
    const anillos = [...document.querySelectorAll('.circulo-anillo')];
    const a = anillos[anillos.length - 1]?.getBoundingClientRect();
    const m = document.querySelector('.mapa')!.getBoundingClientRect();
    return a ? { dentro: a.left >= m.left - 2 && a.right <= m.right + 2 && a.top >= m.top - 2 && a.bottom <= m.bottom + 2, relleno: Math.max(a.width / m.width, a.height / m.height), ancho: a.width, alto: a.height } : null;
  });
}

test.describe('la acción principal de una tarjeta', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('«Ver ficha y entorno» abre la ficha con el tablero «Entorno por anillos» del aviso, resalta su marcador y lleva el foco al título', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    const pedido = page.waitForRequest((q) => q.url().includes('/api/entorno') && q.url().includes('aviso='));
    await botonDe(r, AVISO_1.titulo).click();
    expect(new URL((await pedido).url()).searchParams.get('aviso')).toMatch(/^\d+$/);
    await expect(ficha(page)).toBeVisible();
    await expect(tablero(page)).toBeVisible();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(tablero(page).getByRole('heading', { name: 'Entorno por anillos' })).toBeVisible();
    // Los anillos están dibujados alrededor del aviso, con el marcador del aviso resaltado y la tarjeta elegida.
    await expect.poll(async () => anillosDibujados(page)).toMatchObject({ radios: [1000, 1500] });
    const a = (await anillosDibujados(page))!;
    expect(a.lat).toBeCloseTo(AVISO_1.lat, 4);
    expect(a.lon).toBeCloseTo(AVISO_1.lon, 4);
    await expect(page.locator('.marcador-aviso.ent-activo')).toHaveCount(1);
    await expect(r.locator('.tarjeta-aviso.aviso-activo')).toContainText(AVISO_1.titulo);
    await expect(ficha(page).getByRole('heading', { level: 2 })).toBeFocused();
    await expect(page.getByTestId('ficha-aproximada')).toHaveCount(0);
  });

  test('el mapa vuela al punto y el anillo exterior entra entero en la vista y la llena', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    await botonDe(r, AVISO_1.titulo).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    // El vuelo dura menos de un segundo: se espera a que el anillo quede encuadrado.
    await expect.poll(async () => (await anilloExterior(page))?.dentro, { timeout: 8000 }).toBe(true);
    await expect.poll(async () => (await anilloExterior(page))?.relleno, { timeout: 8000 }).toBeGreaterThan(0.7);
  });

  test('tocar la tarjeta (fuera de sus botones) la elige: resalta su marcador y el mapa va a él', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    const tarjeta = r.locator('li.tarjeta-aviso', { hasText: AVISO_2.titulo });
    await tarjeta.locator('.tarjeta-cabecera').click();
    await expect(tarjeta).toHaveClass(/aviso-activo/);
    await expect(page.locator('.marcador-aviso.ent-activo')).toHaveCount(1);
    await expect(ficha(page)).toHaveCount(0); // elegir no abre la ficha: eso lo hace «Ver ficha y entorno»
  });

  test('sin coordenadas: «Ver entorno aproximado del distrito» muestra el centro del distrito y lo rotula como aproximado en la ficha, el tablero y el mapa', async ({ page }) => {
    const respuesta = page.waitForResponse((x) => x.url().includes('/api/agente'));
    const r = await preguntar(page, CONSULTA_AVISOS);
    const avisos = (await (await respuesta).json()).avisos as { titulo: string; lat: number | null; ubicacionAproximada: { lat: number; lon: number; distrito: string } | null }[];
    const sin = avisos.find((a) => a.titulo === SIN_UBICACION)!;
    expect(sin.lat).toBeNull();
    expect(sin.ubicacionAproximada).toMatchObject({ distrito: 'YANAHUARA' });

    const tarjeta = r.locator('li.tarjeta-aviso', { hasText: SIN_UBICACION });
    await expect(tarjeta.getByRole('button', { name: 'Ver ficha y entorno' })).toHaveCount(0);
    await expect(tarjeta).toContainText('Sin coordenadas: no aparece en el mapa. El entorno que se mostraría es el del centro del distrito de Yanahuara, no el del aviso.');
    const boton = tarjeta.getByRole('button', { name: /^Ver entorno aproximado del distrito/ });
    await expect(boton).toHaveText('Ver entorno aproximado del distrito');
    await boton.click();

    await expect(ficha(page)).toBeVisible();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(page.getByTestId('ficha-aproximada')).toHaveText(FRASE_APROXIMADA);
    await expect(page.getByTestId('entorno-aproximado')).toHaveText(FRASE_APROXIMADA);
    await expect(page.locator('.chat .punto-elegido')).toContainText(FRASE_APROXIMADA);
    // El mapa: el punto es el del distrito (no un lugar inventado para el aviso), con su marcador y su rótulo propios.
    await expect(mapa(page)).toHaveAttribute('data-aproximado', 'Yanahuara');
    await expect(page.locator('.marcador-aproximado')).toHaveCount(1);
    await expect(page.locator('.etiqueta-aproximada')).toHaveText(FRASE_APROXIMADA);
    const a = (await anillosDibujados(page))!;
    expect(a.lat).toBeCloseTo(sin.ubicacionAproximada!.lat, 4);
    expect(a.lon).toBeCloseTo(sin.ubicacionAproximada!.lon, 4);
    // El entorno se pidió por las coordenadas del distrito (el aviso no las tiene).
    await expect(ficha(page).getByTestId('ficha-coordenadas')).toBeVisible();
    // Un punto aproximado no ofrece «¿Qué hay aquí?», que habla de un lugar exacto.
    await expect(page.getByRole('button', { name: '¿Qué hay aquí?' })).toHaveCount(0);
    // Y no se confunde con el marcador de un punto exacto.
    await expect(page.locator('.marcador-punto:not(.marcador-aproximado)')).toHaveCount(0);
  });

  test('sin coordenadas ni distrito el botón está deshabilitado y la razón se lee al lado; pulsarlo no abre nada', async ({ page }) => {
    await page.route('**/api/agente', async (ruta) => {
      const j = await (await ruta.fetch()).json();
      for (const a of j.avisos ?? []) if (a.lat === null) Object.assign(a, { distrito: null, ubicacionAproximada: null });
      for (const t of j.resultados?.tarjetas ?? []) if (t.titulo === SIN_UBICACION) t.distrito = null;
      await ruta.fulfill({ json: j });
    });
    const r = await preguntar(page, CONSULTA_AVISOS);
    const tarjeta = r.locator('li.tarjeta-aviso', { hasText: SIN_UBICACION });
    const boton = tarjeta.getByRole('button', { name: 'Ver ficha y entorno' });
    await expect(boton).toHaveAttribute('aria-disabled', 'true');
    await expect(tarjeta).toContainText('El aviso no trae coordenadas ni distrito: no hay un lugar del que medir el entorno.');
    await expect(boton).toHaveAccessibleDescription(/no hay un lugar del que medir el entorno/);
    await boton.click({ force: true }); // Playwright no pulsa lo que está aria-disabled si no se fuerza
    await expect(ficha(page)).toHaveCount(0);
  });
});

test.describe('navegar entre los avisos de una búsqueda', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('«Aviso N de M» con anterior y siguiente: cambia de aviso, mueve los anillos y el foco se queda en el botón', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    await botonDe(r, AVISO_1.titulo).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    const posicion = page.getByTestId('ficha-posicion');
    const anterior = barra(page).getByRole('button', { name: 'Aviso anterior' });
    const siguiente = barra(page).getByRole('button', { name: 'Aviso siguiente' });
    await expect(posicion).toHaveText('Aviso 1 de 3');
    await expect(anterior).toHaveAttribute('aria-disabled', 'true');
    await expect(siguiente).toHaveAttribute('aria-disabled', 'false');

    await siguiente.click();
    await expect(posicion).toHaveText('Aviso 2 de 3');
    await expect(siguiente).toBeFocused();
    await expect(barra(page)).toContainText(AVISO_2.titulo);
    await expect.poll(async () => (await anillosDibujados(page))?.lat ?? 0).toBeCloseTo(AVISO_2.lat, 4);
    await expect(r.locator('.tarjeta-aviso.aviso-activo')).toContainText(AVISO_2.titulo);
    await expect(page.getByTestId('anuncio-de-pestana')).toContainText(`Aviso 2 de 3: ${AVISO_2.titulo}`);

    // El tercero no tiene coordenadas: se llega a él con su entorno aproximado, rotulado como tal.
    await siguiente.click();
    await expect(posicion).toHaveText('Aviso 3 de 3');
    await expect(page.getByTestId('ficha-aproximada')).toHaveText(FRASE_APROXIMADA);
    await expect(siguiente).toHaveAttribute('aria-disabled', 'true');
    await expect(siguiente).toBeFocused();
    await siguiente.click({ force: true }); // en el último no pasa nada
    await expect(posicion).toHaveText('Aviso 3 de 3');

    await anterior.click();
    await anterior.click();
    await expect(posicion).toHaveText('Aviso 1 de 3');
    await expect(page.getByTestId('ficha-aproximada')).toHaveCount(0);
    await expect(anterior).toBeFocused();
  });

  test('un punto elegido en el mapa no es de una lista: la barra no ofrece anterior ni siguiente', async ({ page }) => {
    await page.getByRole('button', { name: 'Ver ficha del centro del mapa' }).click();
    await expect(ficha(page)).toBeVisible();
    await expect(barra(page)).toBeVisible();
    await expect(page.getByTestId('ficha-avisos')).toHaveCount(0);
  });
});

test.describe('Escape y el foco', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('Escape cierra la ficha y el foco vuelve al botón de la tarjeta que la abrió', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    const boton = botonDe(r, AVISO_1.titulo);
    await boton.focus();
    await page.keyboard.press('Enter');
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(ficha(page).getByRole('heading', { level: 2 })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#ficha-panel')).toHaveCount(0);
    await expect(boton).toBeFocused();
    await expect(page.getByTestId('anuncio-de-pestana')).toHaveText('Se cerró la ficha del punto.');
    expect(await anillosDibujados(page)).toBeNull();
  });

  test('Escape cierra primero lo que ya lo usa (el cuadro de un marcador) y después la ficha', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    await botonDe(r, AVISO_1.titulo).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await page.getByRole('button', { name: new RegExp(`^Aviso 1: ${AVISO_1.titulo}$`) }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.leaflet-popup')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.leaflet-popup')).toHaveCount(0);
    await expect(ficha(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#ficha-panel')).toHaveCount(0);
  });

  test('el botón «Ver ficha y entorno» del cuadro del marcador abre lo mismo que el de la tarjeta', async ({ page }) => {
    await preguntar(page, CONSULTA_AVISOS);
    await page.getByRole('button', { name: new RegExp(`^Aviso 1: ${AVISO_1.titulo}$`) }).focus();
    await page.keyboard.press('Enter');
    await page.locator('.leaflet-popup-content').getByRole('button', { name: 'Ver ficha y entorno' }).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(page.getByTestId('ficha-posicion')).toHaveText('Aviso 1 de 3');
  });
});

test.describe('la barra fija de la ficha', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('tiene las cuatro capas, desplaza el panel (no la página) y marca la que se lee', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    await botonDe(r, AVISO_1.titulo).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    const enlaces = barra(page).getByRole('navigation', { name: 'Capas de la ficha' }).getByRole('link');
    await expect(enlaces).toHaveText(['En pocas palabras', 'Entorno', 'Por tema', 'Antes de decidir']);
    await expect(capaActual(page)).toHaveText('En pocas palabras');

    const zona = page.locator('#ficha-panel .cuerpo-ficha');
    await enlaces.filter({ hasText: 'Entorno' }).click();
    await expect(capaActual(page)).toHaveText('Entorno');
    await expect(tablero(page).getByRole('heading', { name: 'Entorno por anillos' })).toBeFocused();
    expect(await zona.evaluate((z) => z.scrollTop)).toBeGreaterThan(50);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // El título del tablero queda justo bajo la barra, no escondido ni lejos.
    const t = await tablero(page).boundingBox();
    const z = await zona.boundingBox();
    expect(t!.y - z!.y).toBeLessThan(60);

    await enlaces.filter({ hasText: 'Antes de decidir' }).click();
    await expect(capaActual(page)).toHaveText('Antes de decidir');
    await enlaces.filter({ hasText: 'Por tema' }).click();
    await expect(capaActual(page)).toHaveText('Por tema');

    // Al desplazarse a mano la capa cambia con lo que se lee, y de vuelta arriba es la primera.
    await zona.evaluate((el) => (el.scrollTop = 0));
    await expect(capaActual(page)).toHaveText('En pocas palabras');
    await zona.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(capaActual(page)).toHaveText('Antes de decidir');
  });

  test('con «reducir movimiento» el salto a una capa es instantáneo', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const r = await preguntar(page, CONSULTA_AVISOS);
    await botonDe(r, AVISO_1.titulo).click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    const zona = page.locator('#ficha-panel .cuerpo-ficha');
    await barra(page).getByRole('link', { name: 'Por tema' }).click();
    await page.waitForTimeout(60);
    const a = await zona.evaluate((z) => z.scrollTop);
    await page.waitForTimeout(400);
    expect(a).toBeGreaterThan(50);
    expect(await zona.evaluate((z) => z.scrollTop)).toBe(a);
  });
});

test.describe('teléfono', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ page }) => abrir(page));

  test('la acción de la tarjeta abre la ficha con su barra pegada arriba, sin salirse de lado, y el anillo se ve grande en el mapa', async ({ page }) => {
    const r = await preguntar(page, CONSULTA_AVISOS);
    const boton = botonDe(r, AVISO_1.titulo);
    await boton.click();
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    await expect(ficha(page).getByRole('heading', { level: 2 })).toBeFocused();
    // La barra se queda pegada arriba mientras se lee la ficha.
    await page.evaluate(() => window.scrollBy(0, 600));
    const arriba = await barra(page).evaluate((b) => b.getBoundingClientRect().top);
    expect(arriba).toBeGreaterThanOrEqual(-1);
    expect(arriba).toBeLessThan(8);
    await expect(barra(page).getByRole('link', { name: 'Entorno' })).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth)).toBe(true);
    // En un teléfono el anillo exterior entra entero y llena (más de la mitad de) el ancho del mapa: ya no queda chico por redondear el zoom.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await anilloExterior(page))?.dentro, { timeout: 8000 }).toBe(true);
    await expect.poll(async () => (await anilloExterior(page))?.relleno, { timeout: 8000 }).toBeGreaterThan(0.7);
    await barra(page).getByRole('button', { name: 'Cerrar la ficha del punto' }).click();
    await expect(boton).toBeFocused();
  });
});
