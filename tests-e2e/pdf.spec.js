import fs from 'node:fs';
import { test, expect } from './fixtures.js';

// Export PDF (studio.html), at iPhone size.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const TOM_FILL =
  '/studio.html?TimeSig=4/4&Div=16&Title=%E7%BB%83%E4%B9%A0%20Tom%20Fill&Tempo=90&Measures=2' +
  '&H=|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|&S=|----O-------O---|----O-------O---|' +
  '&K=|o-------o-------|o-------o-------|&T1=|----------------|------------oo--|';

async function open(page, path = '/studio.html') {
  await page.goto(path);
  await page.waitForSelector('#sheet svg');
  await page.evaluate(() => window.grooveStudio.started);
}

async function expectPdf(download, name) {
  expect(download.suggestedFilename()).toBe(name);
  const bytes = fs.readFileSync(await download.path());
  const text = bytes.toString('latin1');
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(text).toContain('/Filter /DCTDecode');
  // A real drawn page, not a blank one: a white A4 JPEG is only a few KB.
  expect(bytes.length).toBeGreaterThan(30_000);
}

test.describe('without a share sheet', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      delete Navigator.prototype.share;
      delete Navigator.prototype.canShare;
    });
  });

  test('the editor exports the open groove, multi-line and with any name', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, TOM_FILL);
    const download = page.waitForEvent('download');
    await page.locator('#pdfBtn').tap();
    await expectPdf(await download, '练习 Tom Fill.pdf');
    await expect(page.locator('#toast')).toHaveText('Saved 练习 Tom Fill.pdf');
    await expect(page.locator('#pdfBtn')).toBeEnabled();
    // The editor's notation is still there and still the open groove.
    await expect(page.locator('#sheet svg').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('My Grooves exports any groove from its action sheet', async ({ page }) => {
    await open(page);
    await page.locator('[data-nav="library"]').tap();
    await page
      .locator('.groove-item', { hasText: 'Basic Rock Beat' })
      .locator('[data-action="more"]')
      .tap();
    const download = page.waitForEvent('download');
    await page.locator('#grooveActions button[value="pdf"]').tap();
    await expectPdf(await download, 'Basic Rock Beat.pdf');
  });
});

test.describe('with a share sheet (iPhone)', () => {
  test.beforeEach(async ({ page }) => {
    // Record what is shared. `refuse` makes the first share fail the way
    // Safari does when the tap is too long ago.
    await page.addInitScript(() => {
      window.shared = [];
      window.refuseNextShare = false;
      Navigator.prototype.canShare = () => true;
      Navigator.prototype.share = async (data) => {
        if (window.refuseNextShare) {
          window.refuseNextShare = false;
          throw new DOMException('needs a tap', 'NotAllowedError');
        }
        const [file] = data.files;
        window.shared.push({ name: file.name, type: file.type, size: file.size });
      };
    });
  });

  test('opens the share sheet with the PDF', async ({ page }) => {
    await open(page);
    await page.locator('#pdfBtn').tap();
    await expect
      .poll(() => page.evaluate(() => window.shared))
      .toEqual([
        { name: 'Basic Rock Beat.pdf', type: 'application/pdf', size: expect.any(Number) },
      ]);
    // Shared straight away: no "PDF ready" prompt, no download.
    await expect(page.locator('#fileReady')).toBeHidden();
  });

  test('asks for a tap when the share sheet needs one', async ({ page }) => {
    await open(page);
    await page.evaluate(() => (window.refuseNextShare = true));
    await page.locator('#pdfBtn').tap();
    await expect(page.locator('#fileReady')).toBeVisible();
    await expect(page.locator('#fileReadyTitle')).toHaveText('Basic Rock Beat.pdf');
    await page.locator('#fileReadyShare').tap();
    await expect(page.locator('#fileReady')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.shared.length)).toBe(1);
  });
});

test('the PDF layout renders without notation errors', async ({ page }) => {
  await open(page, TOM_FILL);
  const errors = await page.evaluate(() => {
    const { gu } = window.grooveStudio.engine;
    const abc = gu.createABCFromGrooveData(window.grooveStudio.groove, 560, {
      measuresPerLine: 2,
      stretchLast: false,
    });
    return gu.renderABCtoSVG(abc).error_html;
  });
  expect(errors).toBe('');
});
