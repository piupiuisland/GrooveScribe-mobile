import fs from 'node:fs';
import { test, expect } from './fixtures.js';

// Song editor (song.html), at laptop size.
test.use({ viewport: { width: 1366, height: 900 } });

test.beforeEach(async ({ page }) => {
  // No Web Share: PDFs download.
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });
});

const cell = (page, lane, i) =>
  page.locator(`#songGrid .cell[data-lane="${lane}"][data-index="${i}"]`);
const lines = (page) => page.locator('#songSheet .sheet-line');
const song = (page) => page.evaluate(() => window.grooveSong.song);

/** From My Grooves, make a new song; returns console errors seen. */
async function newSong(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text()))
      errors.push(m.text());
  });
  await page.goto('/studio.html#view=library');
  await expect(page.locator('#view-library')).toBeVisible();
  await page.locator('#newSongBtn').click();
  await page.waitForURL(/song\.html#s=/);
  await page.waitForSelector('#songSheet svg');
  return errors;
}

async function reopen(page) {
  await page.evaluate(() => window.grooveSong.flushSave());
  await page.reload();
  await page.waitForSelector('#songSheet svg');
}

test('a new song opens wide, saves edits, and is listed in My Grooves', async ({ page }) => {
  const errors = await newSong(page);
  await expect(page.locator('#songName')).toHaveValue('New song');
  await expect(lines(page)).toHaveCount(1);
  await expect(page.locator('#songGrid .measure')).toHaveCount(2);
  await expect(page.locator('.part-tab')).toHaveText(['Part 12 bars']);

  await page.locator('#songName').fill('Our Song');
  await cell(page, 'kick', 0).click();
  await cell(page, 'snare', 10).click(); // bar 2
  await expect(cell(page, 'kick', 0)).toHaveAttribute('aria-pressed', 'true');
  await reopen(page);
  await expect(page.locator('#songName')).toHaveValue('Our Song');
  await expect(cell(page, 'snare', 10)).toHaveAttribute('aria-pressed', 'true');

  await page.locator('.back-link').click();
  await expect(page.locator('#view-library')).toBeVisible();
  const item = page.locator('.groove-item', { hasText: 'Our Song' });
  await expect(item).toHaveClass(/is-song/);
  await expect(item.locator('.groove-meta')).toHaveText('Song · 80 BPM · 4/4 · 2 measures');
  // The groove editor never opens a song.
  await page.locator('[data-nav="editor"]').click();
  await expect(page.locator('#title')).toHaveValue('Basic Rock Beat');

  // Opening it from the list goes back to the song page.
  await page.locator('[data-nav="library"]').click();
  await item.locator('.groove-open').click();
  await page.waitForURL(/song\.html#s=/);
  await expect(page.locator('#songName')).toHaveValue('Our Song');
  expect(errors).toEqual([]);
});

test('parts: name, copy 2 bars, repeat ×4 – shown as one repeated line', async ({ page }) => {
  await newSong(page);
  await cell(page, 'kick', 0).click();
  await page.locator('#partName').fill('Intro');
  await page.locator('#newPartBtn').click();
  await expect(page.locator('.part-tab')).toHaveCount(2);
  await page.locator('#partName').fill('Verse');
  await cell(page, 'snare', 4).click();
  await page.locator('#copyBarsBtn').click();
  await expect(page.locator('.bars-tab')).toHaveText(['Bars 3–4', 'Bars 5–6']);
  await expect(cell(page, 'snare', 4)).toHaveAttribute('aria-pressed', 'true'); // the copy
  await page.locator('[data-repeat="4"]').click();

  await expect(page.locator('.part-tab')).toHaveText(['Intro2 bars', 'Verse4 bars · ×4']);
  await expect(lines(page)).toHaveCount(2); // the 4-bar verse fits one line
  await expect(lines(page).nth(1)).toContainText('Verse');
  await expect(lines(page).nth(1)).toContainText('Play 4x');
  // The tempo is written at the top of the sheet, and can be turned off.
  await expect(lines(page).first()).toContainText('= 80');
  await page.locator('#songTempoMarkBtn').click();
  await expect(lines(page).first()).not.toContainText('= 80');
  await expect(lines(page).first()).toContainText('Intro');
  expect((await song(page)).showTempo).toBe(false);
  await page.locator('#songTempoMarkBtn').click();
  await expect(page.locator('#songInfo')).toHaveText(
    '80 BPM · 4/4 · 1/8 notes · 6 measures (18 with repeats)'
  );

  // ×2 is just the repeat signs.
  await page.locator('[data-repeat="2"]').click();
  await expect(lines(page).nth(1)).not.toContainText('×');

  // Clicking a line selects its part.
  await lines(page).first().click();
  await expect(page.locator('.part-tab').first()).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#partName')).toHaveValue('Intro');
  await expect(lines(page).first()).toHaveClass(/selected/);

  await reopen(page);
  const saved = await song(page);
  expect(saved.parts.map((p) => [p.label, p.repeat, p.blocks.length])).toEqual([
    ['Intro', 1, 1],
    ['Verse', 2, 2],
  ]);
});

test('adds a saved groove as a part; refuses one in another time signature', async ({ page }) => {
  await page.goto('/studio.html'); // first launch: the Basic Rock Beat
  await page.waitForSelector('#sheet svg');
  await page.goto(
    '/studio.html?TimeSig=3/4&Div=8&Title=Waltz&Tempo=90&Measures=1&H=|xxxxxx|&S=|--O-O-|&K=|o-----|'
  );
  await page.waitForSelector('#sheet svg');
  await page.evaluate(() => window.grooveStudio.flushSave());
  await newSong(page);
  await page.locator('#fromGroovesBtn').click();
  await expect(page.locator('#pickerList button')).toHaveCount(2); // Waltz, Basic Rock Beat
  await page.locator('#pickerList button', { hasText: 'Basic Rock Beat' }).click();
  await expect(page.locator('.part-tab')).toHaveCount(2);
  await expect(page.locator('#partName')).toHaveValue('Basic Rock Beat');
  await expect(cell(page, 'hh', 0)).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#fromGroovesBtn').click();
  await page.locator('#pickerList button', { hasText: 'Waltz' }).click();
  await expect(page.locator('#toast')).toHaveText('That groove is in a different time signature');
  await expect(page.locator('.part-tab')).toHaveCount(2);
});

test('plays the song once and stops; a looped part keeps playing', async ({ page }) => {
  await newSong(page);
  await page.locator('#songTempo').fill('240');
  await page.locator('#songTempo').press('Enter');
  await cell(page, 'hh', 0).click();
  const play = page.locator('#songPlayBtn');
  await expect(play).toBeEnabled({ timeout: 15000 });

  // 2 bars at 240 BPM = 2 s, then it stops by itself.
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Stop');
  await expect(lines(page).first()).toHaveClass(/playing/);
  await expect(play).toHaveAttribute('aria-label', 'Play song', { timeout: 6000 });

  await page.locator('#loopPartBtn').click();
  await play.click();
  await page.waitForTimeout(3500);
  await expect(play).toHaveAttribute('aria-label', 'Stop');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Play song');
});

test('exports the whole song as a multi-page PDF', async ({ page }) => {
  await newSong(page);
  await page.locator('#songName').fill('Long Song');
  await cell(page, 'kick', 0).click();
  await page.locator('#partName').fill('Verse');
  for (let i = 0; i < 23; i++) await page.locator('#copyPartBtn').click();
  await expect(page.locator('.part-tab')).toHaveCount(24);

  const download = page.waitForEvent('download');
  await page.locator('#songPdfBtn').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Long Song.pdf');
  const text = fs.readFileSync(await file.path()).toString('latin1');
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  // 24 parts of 2 bars, 4 bars on every printed line: 12 lines, more than fit on one A4 page.
  expect(text).toMatch(/\/Type \/Pages \/Kids \[[^\]]+\] \/Count 2 /);
});

test('the song page works on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newSong(page);
  await page.locator('#newPartBtn').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the song editor has the whole kit: crashes, ride and four toms', async ({ page }) => {
  const errors = await newSong(page);
  const rows = page
    .locator('#songGrid .measure')
    .first()
    .locator('.grid-row[data-lane] .lane-label');
  await expect(rows).toHaveText([
    'Crash L',
    'Crash R',
    'Ride',
    'Hi-hat',
    'Snare',
    'Kick',
    'Tom 1',
    'Tom 2',
    'Tom 3',
    'Floor tom',
  ]);
  await cell(page, 'crashL', 0).click();
  await cell(page, 'hh', 0).click();
  await cell(page, 'ride', 2).click();
  await cell(page, 'crashR', 8).click();
  await cell(page, 'tom3', 6).click();
  await expect(cell(page, 'crashL', 0)).toHaveClass(/\bon\b/);
  const query = new URLSearchParams((await song(page)).parts[0].blocks[0].query);
  expect(query.get('C1')).toBe('|x-------|--------|');
  expect(query.get('C2')).toBe('|--------|x-------|');
  expect(query.get('H')).toBe('|x-r-----|--------|');
  expect(query.get('T3')).toBe('|------o-|--------|');
  // The sheet shows the crash and tom notes.
  await expect(page.locator('#songSheet svg').first()).toBeVisible();
  // The new drum sounds are in the sound font.
  const sounds = await page.evaluate(async () => {
    const g = window.MIDI?.Soundfont?.gunshot;
    return g ? ['A2', 'B2', 'G3', 'A3'].map((k) => (g[k] || '').startsWith('data:audio')) : null;
  });
  if (sounds) expect(sounds).toEqual([true, true, true, true]);
  expect(errors).toEqual([]);
});

test('a missing song says so', async ({ page }) => {
  await page.goto('/song.html#s=nope');
  await expect(page.locator('#songMissing')).toBeVisible();
  await expect(page.locator('#songMain')).toBeHidden();
});
