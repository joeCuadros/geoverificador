/**
 * Capturas del tablero del entorno para revisarlo a ojo (escritorio y teléfono, tema claro y oscuro). No son una prueba: solo corren con `CAPTURAS_TABLERO=1`
 * y dejan los PNG en `test-results/capturas-tablero/` (carpeta ignorada por git) junto con `medidas.json` (alto de la página y marcas dibujadas).
 *
 *   CAPTURAS_TABLERO=1 pnpm --filter @geoverificador/web exec playwright test e2e/capturas-tablero.spec.ts --project=chrome
 */
import fs from 'node:fs';
import { CONSULTA_AVISOS, abrir, abrirTablero, ficha, mapa, preguntar, tablero, test } from './apoyo.ts';

const CARPETA = 'test-results/capturas-tablero';
const HAY_CAPTURAS = process.env.CAPTURAS_TABLERO === '1';

test.describe.configure({ mode: 'serial' });
test.skip(!HAY_CAPTURAS, 'solo con CAPTURAS_TABLERO=1');

const medidas: Record<string, unknown> = {};
const guardar = () => fs.writeFileSync(`${CARPETA}/medidas.json`, JSON.stringify(medidas, null, 2));

for (const [esquema, ancho, alto, nombre] of [
  ['light', 1280, 800, 'escritorio-claro'],
  ['dark', 1280, 800, 'escritorio-oscuro'],
  ['light', 390, 844, 'movil-claro'],
  ['dark', 390, 844, 'movil-oscuro'],
] as const) {
  test(`captura ${nombre}`, async ({ page }) => {
    fs.mkdirSync(CARPETA, { recursive: true });
    await page.emulateMedia({ colorScheme: esquema });
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page);
    await abrirTablero(page);
    await page.waitForTimeout(800);
    const marcas = {
      servicios: Number(await mapa(page).getAttribute('data-servicios')),
      marcadores: Number(await mapa(page).getAttribute('data-marcadores')),
      cumulos: Number(await mapa(page).getAttribute('data-cumulos')),
    };
    const altoDePagina = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    medidas[nombre] = { ...marcas, altoDePagina, altoDelTablero: Math.round((await tablero(page).boundingBox())!.height) };
    guardar();
    // El mapa y, en el teléfono, también la página entera (para ver cuánto mide).
    await page.screenshot({ path: `${CARPETA}/${nombre}.png` });
    if (ancho < 900) {
      await page.screenshot({ path: `${CARPETA}/${nombre}-pagina.png`, fullPage: true });
      await tablero(page).screenshot({ path: `${CARPETA}/${nombre}-tablero.png` });
    } else {
      await tablero(page).getByRole('heading', { name: 'Entorno por anillos' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${CARPETA}/${nombre}-tablero.png` });
    }
  });
}

/**
 * Tras una búsqueda de avisos, la ventana entera (que no debe tener una banda vacía debajo del mapa ni texto asomando bajo el campo de escribir) y lo que abre la acción de una
 * tarjeta: la ficha con su barra, el entorno de un aviso y el aproximado de uno sin coordenadas. `medidas.json` anota el alto de la página frente al de la ventana.
 */
for (const [esquema, ancho, alto, nombre] of [
  ['dark', 1280, 800, 'escritorio-oscuro'],
  ['light', 1280, 800, 'escritorio-claro'],
  ['dark', 390, 844, 'movil-oscuro'],
] as const) {
  test(`captura de la ventana tras una búsqueda: ${nombre}`, async ({ page }) => {
    fs.mkdirSync(CARPETA, { recursive: true });
    await page.emulateMedia({ colorScheme: esquema });
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page);
    const r = await preguntar(page, CONSULTA_AVISOS);
    await r.locator('.tarjeta-aviso').first().waitFor();
    await page.waitForTimeout(800);
    medidas[`${nombre}-busqueda`] = await page.evaluate(() => ({ altoDePagina: document.scrollingElement!.scrollHeight, ventana: window.innerHeight }));
    guardar();
    await page.screenshot({ path: `${CARPETA}/${nombre}-busqueda.png` });
    await r.getByRole('button', { name: /^Ver ficha y entorno: Departamento de prueba en Yanahuara$/ }).click();
    await tablero(page).waitFor();
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${CARPETA}/${nombre}-aviso-ficha.png` });
    await r.getByRole('button', { name: /^Ver entorno aproximado del distrito/ }).click();
    await page.getByTestId('entorno-aproximado').waitFor();
    await ficha(page).waitFor();
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${CARPETA}/${nombre}-aviso-aproximado.png` });
    medidas[`${nombre}-aproximado`] = await page.evaluate(() => ({ altoDePagina: document.scrollingElement!.scrollHeight, ventana: window.innerHeight }));
    guardar();
  });
}
