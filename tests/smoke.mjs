import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const baseURL = process.env.BASE_URL || 'https://canaleswebb.github.io/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));

try {
  const response = await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  assert(response && response.ok(), 'La web publicada no responde correctamente');
  await page.waitForSelector('canvas', { timeout: 30000 });
  await page.waitForFunction(() => {
    const loading = document.querySelector('#loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, { timeout: 120000 });
  await page.waitForFunction(() => window.__OVIEDO_DEBUG__?.people?.length === 5, { timeout: 15000 });

  const initial = await page.evaluate(() => ({
    people: window.__OVIEDO_DEBUG__.people.length,
    buildings: window.__OVIEDO_DEBUG__.buildingCount,
    canvas: document.querySelectorAll('canvas').length,
    objective: document.querySelector('#objective')?.textContent
  }));
  assert.equal(initial.people, 5, 'No se han creado los cinco vecinos');
  assert(initial.buildings > 20, 'Se han cargado muy pocos edificios: ' + initial.buildings);
  assert(initial.canvas >= 1, 'No existe el lienzo 3D');
  assert(initial.objective?.includes('Maruja'), 'No aparece el primer encargo');

  // El punto de aparición debe quedar fuera de cualquier edificio.
  const spawnBlocked = await page.evaluate(() => window.__OVIEDO_DEBUG__.isBlocked(window.__OVIEDO_DEBUG__.player.position.x, window.__OVIEDO_DEBUG__.player.position.z));
  assert.equal(spawnBlocked, false, 'Manolo aparece dentro de un edificio o bloqueado');

  // Comprueba el joystick táctil en una zona despejada.
  await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.set(-90, 0, -205));
  const joystick = await page.locator('#joystick').boundingBox();
  assert(joystick, 'No aparece el joystick en móvil');
  const jx = joystick.x + joystick.width / 2;
  const jy = joystick.y + joystick.height / 2;
  const joystickBefore = await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.z);
  await page.mouse.move(jx, jy);
  await page.mouse.down();
  await page.mouse.move(jx, jy + 38, { steps: 5 });
  await page.waitForTimeout(800);
  await page.mouse.up();
  const joystickAfter = await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.z);
  assert(joystickAfter > joystickBefore + 0.5, 'El joystick táctil no desplaza al protagonista');

  // Comprueba también que el control de teclado desplaza al protagonista en una zona abierta.
  await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.set(-90, 0, -205));
  const before = await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.z);
  await page.keyboard.down('s');
  await page.waitForTimeout(800);
  await page.keyboard.up('s');
  const after = await page.evaluate(() => window.__OVIEDO_DEBUG__.player.position.z);
  assert(Math.abs(after - before) > 0.5, 'El protagonista no responde al movimiento de teclado');

  // Recorre las nueve transiciones de las tres misiones hablando con el NPC correspondiente.
  async function talkTo(name) {
    await page.evaluate((npcName) => {
      const debug = window.__OVIEDO_DEBUG__;
      const npc = debug.people.find(person => person.name === npcName);
      if (!npc) throw new Error('NPC no encontrado: ' + npcName);
      debug.player.position.set(npc.m.position.x + 1.5, 0, npc.m.position.z);
    }, name);
    await page.keyboard.press('e');
    await page.waitForFunction(() => document.querySelector('#dialog')?.classList.contains('show'));
    await page.locator('#choices button').first().click();
    await page.locator('#choices button').click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.classList.contains('show'));
  }

  for (const npc of ['MARUJA', 'TINO', 'MARUJA', 'PACO', 'RAMÓN', 'PACO', 'LUCÍA', 'TINO', 'LUCÍA']) {
    await talkTo(npc);
  }

  const finalState = await page.evaluate(() => ({
    quest: window.__OVIEDO_DEBUG__.quest,
    objective: document.querySelector('#objective')?.textContent
  }));
  assert.equal(finalState.quest, 9, 'No se han completado las tres misiones');
  assert(finalState.objective?.includes('Historias completadas'), 'No se muestra el cierre de las misiones');
  assert.deepEqual(pageErrors, [], 'Se han producido errores JavaScript en la página');

  console.log(JSON.stringify({ result: 'PASS', url: baseURL, initial, finalState }));
} catch (error) {
  await page.screenshot({ path: 'game-smoke-failure.png', fullPage: true }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
