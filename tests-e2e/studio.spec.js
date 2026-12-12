import { test, expect } from './fixtures.js';

// Groove Studio (studio.html): the mobile editor, exercised at iPhone size.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
});

const params = (page) => new URL(page.url()).searchParams;
const cell = (page, laneId, index) =>
  page.locator(`.cell[data-lane="${laneId}"][data-index="${index}"]`);

async function open(page, query = '') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text()))
      errors.push(m.text());
  });
  await page.goto(`/studio.html${query}`);
  await page.waitForSelector('#sheet svg');
  return errors;
}

test('renders the default groove on a phone with no errors or sideways scrolling', async ({
  page,
}) => {
  const errors = await open(page);
  await expect(page.locator('#title')).toHaveValue('Basic Rock Beat');
  await expect(page.locator('#tempoValue')).toHaveText('80');
  await expect(page.locator('.chip[aria-pressed="true"]')).toHaveText('1/8');
  await expect(page.locator('.cell.on')).toHaveCount(8 + 2 + 2);
  // The page URL is the groove, so it can be shared or reloaded.
  expect(params(page).get('S')).toBe('|--o---o-|');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('tapping a cell edits the groove, the notation and the URL', async ({ page }) => {
  await open(page);
  const before = await page.locator('#sheet').innerHTML();
  await cell(page, 'snare', 7).tap();
  await expect(cell(page, 'snare', 7)).toHaveAttribute('aria-pressed', 'true');
  expect(params(page).get('S')).toBe('|--o---oo|');
  expect(await page.locator('#sheet').innerHTML()).not.toBe(before);
  await cell(page, 'snare', 7).tap();
  expect(params(page).get('S')).toBe('|--o---o-|');
});

test('1/8 ↔ 1/16 keeps notes, and never drops 16th notes', async ({ page }) => {
  await open(page);
  await page.locator('.chip[data-div="16"]').tap();
  expect(params(page).get('K')).toBe('|o-------o-------|');
  await expect(page.locator('.grid-row[data-lane="hh"] .cell')).toHaveCount(16);

  await cell(page, 'kick', 3).tap(); // a 16th note
  await page.locator('.chip[data-div="8"]').tap();
  await expect(page.locator('#toast')).toContainText('Remove them first');
  expect(params(page).get('Div')).toBe('16');
  expect(params(page).get('K')).toBe('|o--o----o-------|');

  await cell(page, 'kick', 3).tap();
  await page.locator('.chip[data-div="8"]').tap();
  expect(params(page).get('K')).toBe('|o---o---|');
});

test('tempo buttons and slider', async ({ page }) => {
  await open(page);
  await page.locator('#tempoUp').tap();
  await expect(page.locator('#tempoValue')).toHaveText('81');
  await page.locator('#tempoSlider').fill('120');
  await page.locator('#tempoSlider').dispatchEvent('change');
  await expect(page.locator('#tempoValue')).toHaveText('120');
  expect(params(page).get('Tempo')).toBe('120');
});

test('measures can be added and removed', async ({ page }) => {
  await open(page);
  await page.locator('#addMeasure').tap();
  await expect(page.locator('.measure')).toHaveCount(2);
  expect(params(page).get('Measures')).toBe('2');
  await page.locator('#removeMeasure').tap();
  await expect(page.locator('.measure')).toHaveCount(1);
});

test('the last groove is restored when the app is reopened', async ({ page }) => {
  await open(page);
  await page.locator('#title').fill('Lesson 01');
  await page.locator('#title').dispatchEvent('change');
  await cell(page, 'kick', 6).tap();
  await open(page); // bare studio.html, as when launched from the home screen
  await expect(page.locator('#title')).toHaveValue('Lesson 01');
  await expect(cell(page, 'kick', 6)).toHaveAttribute('aria-pressed', 'true');
});

test('imports a Groove Scribe link with articulations and toms', async ({ page }) => {
  await open(
    page,
    '?TimeSig=4/4&Div=16&Tempo=95&Measures=1&H=|x-x-X-x-x-x-o-x-|&S=|----O--g----O---|&K=|o-------o-------|&T1=|------------oo--|&T4=|--------------oo|'
  );
  await expect(page.locator('.chip[aria-pressed="true"]')).toHaveText('1/16');
  await expect(cell(page, 'hh', 4)).toHaveClass(/alt/);
  await expect(cell(page, 'snare', 7)).toHaveText('( )');
  await expect(page.locator('.grid-row[data-lane="tom1"]')).toBeVisible();
  // Toms with notes can't be hidden.
  await page.locator('#fullKitBtn').tap();
  await expect(page.locator('#toast')).toContainText('tom notes');
  await expect(page.locator('.grid-row[data-lane="floorTom"]')).toBeVisible();
  // Full kit: Tom 1, Tom 2, Floor tom.
  await cell(page, 'tom2', 9).tap();
  expect(params(page).get('T2')).toBe('|---------o------|');
  // Unrelated edits keep the articulations.
  await cell(page, 'kick', 15).tap();
  expect(params(page).get('H')).toBe('|x-x-X-x-x-x-o-x-|');
  expect(params(page).get('S')).toBe('|----O--g----O---|');
});

test('6/8 counts in dotted quarters: BPM, counts, practice pads', async ({ page }) => {
  const errors = await open(page, '?TimeSig=6/8&Div=8&Tempo=90&Measures=1&H=|xxxxxx|&K=|o-----|');
  await expect(page.locator('#tempoOut')).toHaveText('60 BPM (♩.)');
  await expect(page.locator('.measure .count')).toHaveText(['1', 'la', 'li', '2', 'la', 'li']);
  await page.locator('#tempoUp').tap();
  await expect(page.locator('#tempoValue')).toHaveText('61');
  expect(params(page).get('Tempo')).toBe('92'); // links keep quarter notes
  await page.locator('.tabbar [data-nav="practice"]').tap();
  await expect(page.locator('#beatPads .pad')).toHaveText(['1', '2']);
  expect(errors).toEqual([]);
});

test('1/32 grid: steps per measure, and it scrolls sideways on a phone', async ({ page }) => {
  await open(page);
  await page.locator('#divisionChips .chip[data-div="32"]').tap();
  expect(params(page).get('Div')).toBe('32');
  await expect(page.locator('.measure .count')).toHaveCount(32);
  await expect(cell(page, 'hh', 4)).toHaveClass(/\bon\b/); // 8th-note hi-hats kept
  const { page: pageWidth, grid } = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    grid: document.getElementById('grid').scrollWidth,
  }));
  expect(pageWidth).toBeLessThanOrEqual(page.viewportSize().width);
  expect(grid).toBeGreaterThan(page.viewportSize().width - 60);
});

test('1/4 grid: one step per beat, only in x/4 meters', async ({ page }) => {
  const errors = await open(
    page,
    '?TimeSig=4/4&Div=8&Tempo=80&Measures=1&H=|x-x-x-x-|&S=|--o---o-|&K=|o---o---|'
  );
  await page.locator('#divisionChips .chip[data-div="4"]').tap();
  expect(params(page).get('Div')).toBe('4');
  expect(params(page).get('S')).toBe('|-o-o|');
  await expect(page.locator('.measure .count')).toHaveText(['1', '2', '3', '4']);
  page.once('dialog', (dialog) => dialog.accept()); // 6/8 is shorter: confirm cutting beat 4
  await page.locator('#timeSig').selectOption('6/8');
  await expect(page.locator('#divisionChips .chip[data-div="4"]')).toHaveCount(0);
  expect(params(page).get('Div')).toBe('8');
  expect(errors).toEqual([]);
});

test('plays, follows the playhead on the grid, and stops', async ({ page }) => {
  await open(page);
  await expect(page.locator('#playBtn')).toBeEnabled({ timeout: 15000 });
  await page.locator('#playBtn').tap();
  await expect(page.locator('#playBtn')).toHaveAttribute('aria-label', 'Stop');
  expect(await page.evaluate(() => window.MIDI.Player.playing)).toBe(true);
  await expect(page.locator('.count.playing')).toHaveCount(1, { timeout: 5000 });
  await page.locator('#playBtn').tap();
  await expect(page.locator('#playBtn')).toHaveAttribute('aria-label', 'Play');
  await expect(page.locator('.count.playing')).toHaveCount(0);
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });

  test('opens and is ready to play with no network', async ({ page, context }) => {
    await open(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await open(
      page,
      '?TimeSig=4/4&Div=8&Tempo=70&Measures=1&H=|x-x-x-x-|&S=|--o---o-|&K=|o---o---|'
    );
    await expect(page.locator('#tempoValue')).toHaveText('70');
    await expect(page.locator('#playBtn')).toBeEnabled({ timeout: 15000 });
  });
});
