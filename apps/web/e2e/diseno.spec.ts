/**
 * El espacio de trabajo cabe en la ventana: en escritorio la página no se desplaza (la barra queda fija y cada panel se desplaza por dentro) y las regiones que solo
 * lee el lector de pantalla no ocupan sitio ni se ven. Se prueba con una búsqueda de avisos hecha (una conversación larga es lo que empujaba la página hacia abajo).
 */
import { CONSULTA_AVISOS, abrir, preguntar, expect, test } from './apoyo.ts';

const medidaDeLaPagina = (page: import('@playwright/test').Page) =>
  page.evaluate(() => ({ alto: document.scrollingElement!.scrollHeight, ventana: window.innerHeight, ancho: document.scrollingElement!.scrollWidth, anchoVentana: window.innerWidth }));

for (const esquema of ['light', 'dark'] as const) {
  test(`escritorio (${esquema}): tras una búsqueda de avisos la página no se desplaza y la barra sigue a la vista`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: esquema });
    await abrir(page);
    await preguntar(page, CONSULTA_AVISOS);
    await expect(page.locator('.tarjeta-aviso').first()).toBeVisible();
    const m = await medidaDeLaPagina(page);
    expect(m.alto).toBeLessThanOrEqual(m.ventana + 1);
    expect(m.ancho).toBeLessThanOrEqual(m.anchoVentana);
    // Intentar bajar la página no la mueve: la barra sigue arriba y el asistente, el mapa y su campo de escribir caben en la ventana.
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, 1500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('.banda')).toBeInViewport();
    await expect(page.getByLabel('Tu consulta')).toBeInViewport();
    await expect(page.locator('.mapa')).toBeInViewport();
  });
}

test('escritorio: el campo de escribir queda fijo al pie del asistente y debajo de él no se ve nada de la conversación', async ({ page }) => {
  await abrir(page);
  await preguntar(page, CONSULTA_AVISOS);
  await expect(page.locator('.tarjeta-aviso').first()).toBeVisible();
  const cajas = await page.evaluate(() => {
    const caja = (s: string) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      return { arriba: r.top, abajo: r.bottom };
    };
    return { desplazable: caja('.chat-desplazable'), compositor: caja('.compositor'), panel: caja('.panel'), ventana: window.innerHeight };
  });
  // La conversación termina donde empieza el campo de escribir (no sigue por detrás ni por debajo) y lo último del panel llega al borde de la ventana.
  expect(cajas.desplazable.abajo).toBeLessThanOrEqual(cajas.compositor.arriba + 1);
  expect(cajas.panel.abajo).toBeLessThanOrEqual(cajas.ventana + 1);
});

test('las regiones solo para lectores de pantalla no se ven, pero siguen en la página y se anuncian', async ({ page }) => {
  await abrir(page);
  await preguntar(page, CONSULTA_AVISOS);
  await expect(page.locator('.tarjeta-aviso').first()).toBeVisible();
  const regiones = page.locator('[role="status"].solo-lectores');
  await expect(regiones.first()).toBeAttached();
  const medidas = await regiones.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      const c = getComputedStyle(e);
      return { ancho: r.width, alto: r.height, posicion: c.position, oculta: c.display === 'none' || c.visibility === 'hidden' || e.closest('[aria-hidden="true"]') !== null, recorte: c.clipPath !== 'none' || c.clip !== 'auto' };
    }),
  );
  for (const r of medidas) {
    expect(r.ancho).toBeLessThanOrEqual(1);
    expect(r.alto).toBeLessThanOrEqual(1);
    expect(r.recorte).toBe(true);
    expect(r.oculta).toBe(false); // un lector de pantalla las anuncia: no se esconden con display, visibility ni aria-hidden
  }
  // El titular de la respuesta se anuncia por la región del asistente, una sola vez, y esa región no repite el texto en pantalla.
  await expect(page.locator('.chat [role="status"]')).toContainText('Encontré 3 avisos');
});

test('teléfono: la página puede desplazarse, no se sale de lado y las regiones ocultas no la alargan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  await preguntar(page, CONSULTA_AVISOS);
  await expect(page.locator('.tarjeta-aviso').first()).toBeVisible();
  const m = await medidaDeLaPagina(page);
  expect(m.ancho).toBeLessThanOrEqual(m.anchoVentana);
  // Nada ocupa más allá del final del asistente: el contenido más bajo de la página es el pie del asistente.
  const sobrante = await page.evaluate(() => {
    const pie = document.querySelector('.nota-pie')!.getBoundingClientRect().bottom + window.scrollY;
    return document.scrollingElement!.scrollHeight - pie;
  });
  expect(sobrante).toBeLessThanOrEqual(40);
});
