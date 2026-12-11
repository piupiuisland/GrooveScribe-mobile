import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';

// My Grooves (studio.html): the on-device groove library, at iPhone size.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// No Web Share in the test browser: backup falls back to a file download.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });
});

const items = (page) => page.locator('.groove-item');
// Retries until the list (refreshed asynchronously) matches.
const grooveNames = (page) => page.locator('.groove-name');
const cell = (page, lane, i) => page.locator(`.cell[data-lane="${lane}"][data-index="${i}"]`);

async function open(page, path = '/studio.html') {
  await page.goto(path);
  await page.waitForSelector('#sheet svg');
  await page.evaluate(() => window.grooveStudio.started);
}

async function library(page) {
  await page.locator('[data-nav="library"]').tap();
  await expect(page.locator('#view-library')).toBeVisible();
}

// prompt()/confirm() answers, consumed in order: a string (prompt), true
// (OK) or false (Cancel). An unexpected dialog fails the test.
const dialogAnswers = new WeakMap();
function answerNextDialog(page, answer) {
  if (!dialogAnswers.has(page)) {
    dialogAnswers.set(page, []);
    page.on('dialog', async (dialog) => {
      const queue = dialogAnswers.get(page);
      if (!queue.length) {
        await dialog.dismiss();
        throw new Error(`Unexpected dialog: ${dialog.message()}`);
      }
      const next = queue.shift();
      if (next === false) await dialog.dismiss();
      else await dialog.accept(next === true ? undefined : next);
    });
  }
  dialogAnswers.get(page).push(answer);
}

async function action(page, name, value) {
  await page.locator('.groove-item', { hasText: name }).locator('[data-action="more"]').tap();
  await page.locator(`#grooveActions button[value="${value}"]`).tap();
}

test('first launch starts with the basic rock beat in the library', async ({ page }) => {
  await open(page);
  await library(page);
  await expect(grooveNames(page)).toHaveText(['Basic Rock Beat']);
  await expect(items(page).first().locator('.badge')).toHaveText('Editing');
  await expect(items(page).first()).toContainText('80 BPM · 1 measure · 4/4');
});

test('edits are saved automatically and survive closing the app', async ({ page }) => {
  await open(page);
  await cell(page, 'kick', 6).tap();
  await page.locator('#title').fill('Lesson 03 – Rock Beat');
  await page.evaluate(() => window.grooveStudio.flushSave());
  await open(page); // relaunch from the home screen: bare studio.html
  await expect(page.locator('#title')).toHaveValue('Lesson 03 – Rock Beat');
  await expect(cell(page, 'kick', 6)).toHaveAttribute('aria-pressed', 'true');
  await page.reload(); // reload keeps the same groove (no duplicate)
  await page.waitForSelector('#sheet svg');
  await library(page);
  await expect(grooveNames(page)).toHaveText(['Lesson 03 – Rock Beat']);
});

test('opening a Groove Scribe link imports it once', async ({ page }) => {
  const link =
    '/studio.html?TimeSig=4/4&Div=16&Title=Tom%20Fill%2001&Tempo=90&Measures=1&H=|x-x-x-x-x-x-x-x-|&S=|----O-------O---|&K=|o-------o-------|&T1=|------------oo--|';
  await open(page, link);
  await expect(page.locator('#title')).toHaveValue('Tom Fill 01');
  await page.reload();
  await page.waitForSelector('#sheet svg');
  await library(page);
  await expect(grooveNames(page)).toHaveText(['Tom Fill 01']);
});

test('new groove, then switching between grooves', async ({ page }) => {
  await open(page);
  await library(page);
  await page.locator('#newGrooveBtn').tap();
  await expect(page.locator('#view-editor')).toBeVisible();
  await expect(page.locator('#title')).toHaveValue('New groove');
  await expect(page.locator('.cell.on')).toHaveCount(0);
  await cell(page, 'snare', 4).tap();

  await library(page);
  await expect(grooveNames(page)).toHaveText(['New groove', 'Basic Rock Beat']);
  await page.locator('.groove-item', { hasText: 'Basic Rock Beat' }).locator('.groove-open').tap();
  await expect(page.locator('#title')).toHaveValue('Basic Rock Beat');
  await expect(page.locator('.cell.on')).toHaveCount(12);

  await library(page);
  await page.locator('.groove-item', { hasText: 'New groove' }).locator('.groove-open').tap();
  await expect(cell(page, 'snare', 4)).toHaveAttribute('aria-pressed', 'true');
});

test('rename, duplicate, folders and search', async ({ page }) => {
  await open(page);
  await library(page);

  answerNextDialog(page, 'Ronnie – Lesson 01');
  await action(page, 'Basic Rock Beat', 'rename');
  await expect(page.locator('.groove-name')).toHaveText(['Ronnie – Lesson 01']);
  // the open groove follows the rename
  await expect(page.locator('#title')).toHaveValue('Ronnie – Lesson 01');

  await action(page, 'Ronnie – Lesson 01', 'duplicate');
  await expect(items(page)).toHaveCount(2);
  await expect(grooveNames(page).filter({ hasText: 'Ronnie – Lesson 01 (copy)' })).toHaveCount(1);

  answerNextDialog(page, 'Ronnie – Drum Lessons');
  await action(page, 'Ronnie – Lesson 01 (copy)', 'move');
  await expect(page.locator('#folderChips')).toBeVisible();
  await page.locator('.chip', { hasText: 'Ronnie – Drum Lessons (1)' }).tap();
  await expect(grooveNames(page)).toHaveText(['Ronnie – Lesson 01 (copy)']);
  await page.locator('.chip', { hasText: 'All (2)' }).tap();

  await page.locator('#librarySearch').fill('copy');
  await expect(grooveNames(page)).toHaveText(['Ronnie – Lesson 01 (copy)']);
  await page.locator('#librarySearch').fill('zzz');
  await expect(page.locator('.groove-list .empty')).toHaveText('No grooves match.');
});

test('deleting asks first, and deleting the open groove opens another', async ({ page }) => {
  await open(page);
  await library(page);
  await page.locator('#newGrooveBtn').tap();
  await library(page);

  answerNextDialog(page, false);
  await action(page, 'New groove', 'delete');
  await expect(items(page)).toHaveCount(2);

  answerNextDialog(page, true);
  await action(page, 'New groove', 'delete');
  await expect(items(page)).toHaveCount(1);
  await expect(page.locator('#toast')).toHaveText('Groove deleted');
  await expect(page.locator('#title')).toHaveValue('Basic Rock Beat');
  await expect(items(page).first().locator('.badge')).toHaveText('Editing');
});

test('import a pasted link', async ({ page }) => {
  await open(page);
  await library(page);
  answerNextDialog(page, 'not a link');
  await page.locator('#importLinkBtn').tap();
  await expect(page.locator('#toast')).toContainText('doesn’t look like');

  answerNextDialog(
    page,
    'https://www.mikeslessons.com/groove/?TimeSig=3/4&Div=8&Tempo=70&Measures=1&H=|xxxxxx|&S=|--o---|&K=|o-----|'
  );
  await page.locator('#importLinkBtn').tap();
  await expect(page.locator('#view-editor')).toBeVisible();
  await expect(page.locator('#title')).toHaveValue('Imported groove');
  await expect(page.locator('#tempoValue')).toHaveText('70');
});

test('back up to a file and restore from it', async ({ page }, testInfo) => {
  await open(page);
  await library(page);
  await page.locator('#newGrooveBtn').tap();
  await cell(page, 'hh', 0).tap();
  await library(page);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#backupBtn').tap(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^groove-studio-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = testInfo.outputPath('backup.json');
  await download.saveAs(file);
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  expect(backup.kind).toBe('groove-studio-backup');
  expect(backup.grooves.map((g) => g.name).sort()).toEqual(['Basic Rock Beat', 'New groove']);
  expect(backup.grooves.find((g) => g.name === 'New groove').query).toContain('H=|x-------|');

  answerNextDialog(page, true);
  await action(page, 'New groove', 'delete');
  await expect(items(page)).toHaveCount(1);

  await page.locator('#restoreFile').setInputFiles(file);
  await expect(page.locator('#toast')).toHaveText('Restored: 1 added, 1 already up to date');
  await expect
    .poll(async () => (await grooveNames(page).allInnerTexts()).sort())
    .toEqual(['Basic Rock Beat', 'New groove']);

  const bad = testInfo.outputPath('bad.json');
  writeFileSync(bad, '{"hello": 1}');
  await page.locator('#restoreFile').setInputFiles(bad);
  await expect(page.locator('#toast')).toHaveText('This file is not a Groove Studio backup.');
});
