/**
 * Las secciones plegables del tablero (ADR 0009): el semáforo y los controles de los anillos siempre a la vista; las filas por grupo, los servicios y los peligros se
 * abren y se cierran con un botón (acordeón accesible) y dicen cuánto traen en su encabezado. En pantalla ancha empiezan abiertos; en un teléfono, cerrados, para que
 * la ficha no mida miles de píxeles.
 */
import type { Page } from '@playwright/test';
import { abrir, abrirTablero, expect, filaDeServicio, mapa, marcadorDeServicio, tablero, test } from './apoyo.ts';

const seccion = (page: Page, nombre: string) => tablero(page).locator(`.t-plegable[data-seccion="${nombre}"]`);
const boton = (page: Page, nombre: string) => seccion(page, nombre).locator('.t-plegable-boton');
const alto = async (page: Page) => Math.round((await tablero(page).boundingBox())!.height);

test.describe('secciones plegables en pantalla ancha', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('todas empiezan abiertas, cada encabezado es un botón con aria-expanded y dice cuánto trae', async ({ page }) => {
    const e = await abrirTablero(page);
    for (const s of ['anillos', 'grupos', 'servicios', 'peligros']) {
      await expect(boton(page, s)).toHaveAttribute('aria-expanded', 'true');
      await expect(seccion(page, s).getByRole('region')).toBeVisible();
    }
    await expect(boton(page, 'anillos')).toContainText('1 km y 1,5 km');
    await expect(boton(page, 'grupos')).toContainText(`${e.semaforo.grupos.length} grupos`);
    await expect(boton(page, 'servicios')).toContainText(`${e.servicios.length} servicios`);
    await expect(boton(page, 'peligros')).toContainText(new RegExp(`${e.peligros.length} peligros?|ninguno`));
    // Cada título es un encabezado de nivel 4 que contiene el botón (patrón de acordeón).
    await expect(tablero(page).getByRole('heading', { level: 4, name: /^Servicios cercanos/ })).toBeVisible();
  });

  test('el botón cierra y abre la sección, también con el teclado (Intro y Espacio), y lo cerrado sale del orden del teclado', async ({ page }) => {
    await abrirTablero(page);
    const b = boton(page, 'servicios');
    const region = seccion(page, 'servicios').getByRole('region');
    await b.click();
    await expect(b).toHaveAttribute('aria-expanded', 'false');
    await expect(region).toBeHidden();
    await expect(tablero(page).getByTestId('lista-servicios')).toBeHidden();
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(b).toHaveAttribute('aria-expanded', 'true');
    await expect(region).toBeVisible();
    await page.keyboard.press('Space');
    await expect(b).toHaveAttribute('aria-expanded', 'false');
    // Lo que el aria-controls señala es la región que se oculta.
    const id = await b.getAttribute('aria-controls');
    await expect(page.locator(`#${id}`)).toBeHidden();
    await expect(page.locator(`#${id}`)).toHaveAttribute('role', 'region');
  });

  test('con la sección de grupos cerrada el filtro por grupo sigue a la vista en su encabezado', async ({ page }) => {
    const e = await abrirTablero(page);
    const ultimo = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo as Record<string, { n: number }>;
    const [grupo] = Object.entries(ultimo).filter(([, c]) => c.n > 0)[0];
    await tablero(page).locator(`li.t-fila[data-grupo="${grupo}"] button`).click();
    await boton(page, 'grupos').click();
    await expect(boton(page, 'grupos')).toContainText(/filtro: /);
    await expect(boton(page, 'servicios')).toContainText(/: \d+ servicios?/);
    // La lista, abierta, sigue ofreciendo quitar el filtro.
    await tablero(page).getByTestId('lista-servicios').getByRole('button', { name: /Quitar filtro$/ }).click();
    await expect(boton(page, 'grupos')).toContainText(`${e.semaforo.grupos.length} grupos`);
  });
});

test.describe('secciones plegables en un teléfono', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => abrir(page));

  test('empiezan cerrados los grupos, los servicios y los peligros (con su cuenta en el encabezado) y abiertos los anillos; la página es mucho más corta', async ({ page }) => {
    const e = await abrirTablero(page);
    await expect(boton(page, 'anillos')).toHaveAttribute('aria-expanded', 'true');
    await expect(tablero(page).getByTestId('control-anillos')).toBeVisible();
    for (const s of ['grupos', 'servicios', 'peligros']) {
      await expect(boton(page, s)).toHaveAttribute('aria-expanded', 'false');
      await expect(seccion(page, s).getByRole('region')).toBeHidden();
    }
    await expect(boton(page, 'servicios')).toContainText(`${e.servicios.length} servicios`);
    await expect(boton(page, 'grupos')).toContainText(`${e.semaforo.grupos.length} grupos`);
    await expect(boton(page, 'peligros')).toContainText(new RegExp(`${e.peligros.length} peligros?|ninguno`));
    // El semáforo sigue a la vista, antes que los controles.
    await expect(tablero(page).getByTestId('semaforo-global')).toBeVisible();
    // Antes todo iba desplegado y el tablero medía unos 7 700 px; ahora cabe en unas pocas pantallas.
    expect(await alto(page)).toBeLessThan(2400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Los encabezados se tocan con el dedo: al menos 44 px.
    for (const s of ['anillos', 'grupos', 'servicios', 'peligros']) expect((await boton(page, s).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  });

  test('abrir los servicios muestra 20 filas y «Mostrar 20 más» trae otras 20; cerrar devuelve la página a lo corto', async ({ page }) => {
    const e = await abrirTablero(page);
    const corto = await alto(page);
    await boton(page, 'servicios').click();
    await expect(boton(page, 'servicios')).toHaveAttribute('aria-expanded', 'true');
    await expect(tablero(page).locator('li.t-servicio')).toHaveCount(20);
    expect(e.servicios.length).toBeGreaterThan(40);
    await tablero(page).getByRole('button', { name: /^Mostrar 20 más$/ }).click();
    await expect(tablero(page).locator('li.t-servicio')).toHaveCount(40);
    await boton(page, 'servicios').click();
    await expect(tablero(page).locator('li.t-servicio').first()).toBeHidden();
    expect(Math.abs((await alto(page)) - corto)).toBeLessThan(4);
  });

  test('los grupos, abiertos, se filtran con 44 px de alto y los peligros se listan al abrirlos', async ({ page }) => {
    await abrirTablero(page);
    await boton(page, 'grupos').click();
    expect((await tablero(page).locator('li.t-fila button').first().boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await boton(page, 'peligros').click();
    await expect(tablero(page).getByTestId('peligros')).toBeVisible();
    await expect(tablero(page).getByTestId('peligros')).toContainText(/contexto de riesgo/);
  });

  test('tocar un servicio en el mapa abre la sección de servicios con su fila resaltada', async ({ page }) => {
    const e = await abrirTablero(page);
    // El grupo más pequeño: sus marcadores quedan sueltos y se pueden tocar uno por uno.
    const ultimo = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo as Record<string, { n: number }>;
    const [grupo] = Object.entries(ultimo).filter(([, c]) => c.n > 0).sort((a, b) => a[1].n - b[1].n)[0];
    await boton(page, 'grupos').click();
    await tablero(page).locator(`li.t-fila[data-grupo="${grupo}"] button`).click();
    await boton(page, 'grupos').click();
    await expect(boton(page, 'servicios')).toHaveAttribute('aria-expanded', 'false');
    const id: string = e.servicios.filter((s: any) => s.grupo === grupo)[0].id;
    await page.getByRole('tab', { name: 'Asistente' }).click();
    await marcadorDeServicio(page, id).dispatchEvent('click');
    await expect(page.getByRole('tab', { name: 'Ficha del punto' })).toHaveAttribute('aria-selected', 'true');
    await expect(boton(page, 'servicios')).toHaveAttribute('aria-expanded', 'true');
    await expect(filaDeServicio(page, id).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    await expect(mapa(page)).toHaveAttribute('data-servicios', /\d+/);
  });
});
