import { test, expect } from './fixtures.js';

// Groove Studio Practice tab, at iPhone size.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
});

async function openPractice(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text()))
      errors.push(m.text());
  });
  await page.goto('/studio.html');
  await page.waitForSelector('#sheet svg');
  await page.locator('.tabbar [data-nav="practice"]').tap();
  await page.waitForSelector('#practiceSheet svg');
  return errors;
}

const status = (page) => page.locator('#practiceStatus');

test('shows the open groove with beat pads and fits the phone', async ({ page }) => {
  const errors = await openPractice(page);
  await expect(page.locator('#practiceTitle')).toHaveText('Basic Rock Beat');
  await expect(page.locator('#practiceBpm')).toHaveText('80');
  await expect(page.locator('#beatPads .pad')).toHaveCount(4);
  await expect(page.locator('#beatPads .pad.downbeat')).toHaveText('1');
  await expect(status(page)).toHaveText('Ready');
  await expect(page.locator('#measureRange')).toBeHidden(); // one-measure groove
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('plans a speed-up and keeps the settings with the groove', async ({ page }) => {
  await openPractice(page);
  await page.locator('#speedUpBtn').tap();
  await expect(page.locator('#progression')).toBeVisible();
  await expect(page.locator('#fixedTempo')).toBeHidden();
  await page.locator('#startBpm').fill('60');
  await page.locator('#targetBpm').fill('100');
  await expect(page.locator('#stageCount')).toHaveText('9');
  await expect(page.locator('#loopCount')).toHaveText('36');
  await expect(page.locator('#progressionChart circle')).toHaveCount(9);
  await page.locator('#loopChips .chip[data-value="8"]').tap();
  await expect(page.locator('#loopCount')).toHaveText('72');
  await expect(status(page)).toHaveText('60 → 100 BPM · 9 stages · 72 loops');

  // Practice settings aren't edits: the groove itself is unchanged.
  await page.locator('.tabbar [data-nav="editor"]').tap();
  await expect(page.locator('#tempoValue')).toHaveText('80');

  await page.reload();
  await page.waitForSelector('#sheet svg');
  await page.locator('.tabbar [data-nav="practice"]').tap();
  await expect(page.locator('#speedUpBtn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#loopCount')).toHaveText('72');
});

test('counts in, then lights the beat pads in time', async ({ page }) => {
  await openPractice(page);
  const play = page.locator('#practicePlayBtn');
  await expect(play).toBeEnabled({ timeout: 15000 });
  await play.tap();
  await expect(play).toHaveAttribute('aria-label', 'Stop practice');
  await expect(status(page)).toHaveText('Count-in…');
  await expect(page.locator('#beatPads .pad.on.count-in')).toHaveCount(1, { timeout: 5000 });
  // One 4/4 measure at 80 BPM is 3 s; then the groove plays.
  await expect(status(page)).toHaveText('Loop 1', { timeout: 6000 });
  await expect(page.locator('#beatPads .pad.on:not(.count-in)')).toHaveCount(1);
  const seen = new Set();
  for (let i = 0; i < 20 && seen.size < 3; i++) {
    seen.add(await page.locator('#beatPads .pad.on').textContent());
    await page.waitForTimeout(100);
  }
  expect(seen.size).toBeGreaterThanOrEqual(3);
  await play.tap();
  await expect(play).toHaveAttribute('aria-label', 'Start practice');
  await expect(page.locator('#beatPads .pad.on')).toHaveCount(0);
});

test('speeds up stage by stage, and leaving stops and restores the editor', async ({ page }) => {
  await openPractice(page);
  await page.locator('#speedUpBtn').tap();
  await page.locator('#startBpm').fill('230');
  await page.locator('#targetBpm').fill('240');
  await page.locator('#stepChips .chip[data-value="10"]').tap();
  await page.locator('#loopChips .chip[data-value="2"]').tap();
  await page.locator('#countInChips .chip[data-value="0"]').tap();
  await expect(page.locator('#stageCount')).toHaveText('2');

  const play = page.locator('#practicePlayBtn');
  await expect(play).toBeEnabled({ timeout: 15000 });
  await play.tap();
  await expect(page.locator('#practiceBpm')).toHaveText('230');
  await expect(status(page)).toHaveText('Stage 1 of 2 · loop 1 of 2');
  // A 4/4 measure at 230 BPM is ~1 s; after two loops the tempo steps up.
  await expect(page.locator('#practiceBpm')).toHaveText('240', { timeout: 6000 });
  await expect(status(page)).toContainText('Stage 2 of 2');
  expect(await page.evaluate(() => window.grooveStudio.engine.groove.tempo)).toBe(240);
  await expect(status(page)).toHaveText('Target tempo reached. Keep going!', { timeout: 6000 });
  // Settings that shape the run are locked while it plays.
  await expect(page.locator('#loopChips .chip').first()).toBeDisabled();

  await page.locator('.tabbar [data-nav="editor"]').tap();
  expect(await page.evaluate(() => window.MIDI.Player.playing)).toBe(false);
  await expect(page.locator('#tempoValue')).toHaveText('80');
  expect(await page.evaluate(() => window.grooveStudio.engine.groove.tempo)).toBe(80);
  expect(new URL(page.url()).searchParams.get('Tempo')).toBe('80');
});

test('practices a range of measures', async ({ page }) => {
  await page.goto('/studio.html');
  await page.waitForSelector('#sheet svg');
  await page.locator('#addMeasure').tap();
  await page.locator('.tabbar [data-nav="practice"]').tap();
  await expect(page.locator('#measureRange')).toBeVisible();
  await expect(page.locator('#toMeasure')).toHaveValue('2');
  await page.locator('#fromMeasure').selectOption('2');
  await expect(page.locator('#fromMeasure')).toHaveValue('2');
  const record = await page.evaluate(() => window.grooveStudio.record.practice);
  expect(record).toMatchObject({ fromMeasure: 2, toMeasure: 2 });
});

test('start and target BPM can be typed exactly or nudged by 1', async ({ page }) => {
  await openPractice(page);
  await page.locator('#speedUpBtn').tap();
  const target = page.locator('#targetBpmValue');
  await target.fill('120');
  await target.press('Enter');
  await expect(page.locator('#targetBpm')).toHaveValue('120');
  await page.locator('[data-bpm-step="startBpm"][data-delta="1"]').tap();
  await expect(page.locator('#startBpmValue')).toHaveValue('61');
  await page.locator('[data-bpm-step="startBpm"][data-delta="-1"]').tap();
  await page.locator('[data-bpm-step="startBpm"][data-delta="-1"]').tap();
  await expect(page.locator('#startBpmValue')).toHaveValue('59');
  await expect(page.locator('#practiceStatus')).toContainText('59 → 120 BPM');

  // Out of range is clamped; nonsense is ignored; start above target moves the target.
  await target.fill('999');
  await target.press('Enter');
  await expect(target).toHaveValue('240');
  await target.fill('');
  await target.press('Enter');
  await expect(target).toHaveValue('240');
  await page.locator('#startBpmValue').fill('130');
  await page.locator('#startBpmValue').press('Enter');
  await page.locator('#targetBpmValue').fill('100');
  await page.locator('#targetBpmValue').press('Enter');
  await expect(page.locator('#startBpmValue')).toHaveValue('100');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
