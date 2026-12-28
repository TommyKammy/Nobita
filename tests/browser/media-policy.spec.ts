import { expect, test, type Locator, type Page } from '@playwright/test';
import type { MediaUrlKind } from '@nobita-editor/element';
import { focusBlock, openFixture } from './helpers';

const external = 'https://media.invalid/tracker.png';
const allowed = '/test-attachments/photo.png';
const database = {
  id: 'media-db',
  type: 'database',
  text: [],
  children: [],
  props: { database: {
    variant: 'database',
    columns: [
      { id: 'name', type: 'text', name: 'Name' },
      { id: 'image', type: 'image', name: 'Image' },
      { id: 'files', type: 'files', name: 'Files' },
      { id: 'people', type: 'people', name: 'People' },
    ],
    rows: [{ id: 'r1', cells: { name: { text: 'Example' } } }],
  } },
};

declare global {
  interface Window {
    mediaRejections: Array<[string, MediaUrlKind]>;
  }
}

async function setup(page: Page) {
  const requests: string[] = [];
  await page.route('https://media.invalid/**', route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.route('**/test-attachments/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
  );
  await openFixture(page);
  await page.evaluate(() => {
    const host = window.__host;
    window.mediaRejections = [];
    host.onBlockedMediaUrl = (url, kind) => window.mediaRejections.push([url, kind]);
    host.sanitizeMediaUrl = url => {
      const target = new URL(url, location.href);
      return target.origin === location.origin && target.pathname.startsWith('/test-attachments/')
        ? target.pathname
        : null;
    };
  });
  return requests;
}

function paste(target: Locator, type: string, value: string) {
  return target.evaluate((element, { type, value }) => {
    const data = new DataTransfer();
    data.setData(type, value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
  }, { type, value });
}

for (const [type, payload] of [
  ['text/html', `<img src="${external}"><figure><img src="${allowed}"></figure><iframe src="${external}"></iframe>`],
  ['text/plain', `![blocked](${external})\n![allowed](${allowed})`],
  ['application/x-nobita+json', JSON.stringify({
    blocks: [external, allowed].map(src => ({ type: 'image', props: { src } })),
  })],
] as const) {
  test(`applies the media policy to ${type} before inserting blocks or fetching images`, async ({ page }) => {
    const requests = await setup(page);
    await focusBlock(page, 'b1');
    await paste(page.locator('[data-block-id="b1"] .nb-text'), type, payload);
    await expect(page.locator('img.nb-image')).toHaveAttribute('src', allowed);
    expect(await page.evaluate(() => window.__host.doc!.blocks.filter(block => block.type === 'image')
      .map(block => block.props.src))).toEqual([allowed]);
    expect(await page.evaluate(() => window.mediaRejections)).toEqual([[external, 'image']]);
    expect(requests).toEqual([]);
  });
}

test('keeps nested HTML images in order with surrounding formatted text', async ({ page }) => {
  const requests = await setup(page);
  await focusBlock(page, 'b1', 5);
  await paste(page.locator('[data-block-id="b1"] .nb-text'), 'text/html',
    `<article><p>Before</p><img src="${allowed}">
      <p><strong>Between<img src="${allowed}?next">After</strong></p>
      <img src="${external}"><p>End</p></article>`);
  const inserted = await page.evaluate(() => window.__host.doc!.blocks.slice(1, -2)
    .map(block => block.type === 'image' ? block.props.src : block.text));
  expect(inserted).toEqual([
    [{ text: 'Before' }],
    allowed,
    [{ text: 'Between', marks: { bold: true } }],
    allowed,
    [{ text: 'After', marks: { bold: true } }],
    [{ text: 'End' }],
  ]);
  expect(await page.evaluate(() => window.mediaRejections)).toEqual([[external, 'image']]);
  expect(requests).toEqual([]);
});

test('filters image, file and avatar URLs in typed Database rows after column mapping', async ({ page }) => {
  const requests = await setup(page);
  await page.evaluate(block => { window.__host.value = JSON.stringify({ blocks: [block] }); }, database);
  const row = page.locator('.nb-db-cell[data-row-id="r1"][data-column-id="name"]');
  await expect(row).toBeVisible();
  await paste(row, 'application/x-nobita-database-rows', JSON.stringify({
    columns: database.props.database.columns.map(column => ({ ...column, id: `source-${column.id}` })),
    rows: [{ cells: {
      'source-name': { text: 'Pasted' },
      'source-image': { text: external },
      'source-files': { files: [
        { id: 'a', name: 'Blocked', url: external },
        { id: 'b', name: 'Allowed', url: allowed },
      ] },
      'source-people': { people: [{ id: 'u', name: 'Person', avatarUrl: external }] },
    } }],
  }));
  const cells = await page.evaluate(() => window.__host.doc!.blocks[0]!.props.database!.rows[1]!.cells);
  expect(cells.image?.text).toBeUndefined();
  expect(cells.files?.files).toEqual([{ id: 'b', name: 'Allowed', url: allowed }]);
  expect(cells.people?.people).toEqual([{ id: 'u', name: 'Person' }]);
  expect(await page.evaluate(() => window.mediaRejections)).toEqual([
    [external, 'image'], [external, 'file'], [external, 'avatar'],
  ]);
  expect(requests).toEqual([]);
});

test('rejects direct image and file URLs and filters blocked stored media without notice', async ({ page }) => {
  const requests = await setup(page);
  await page.evaluate(({ block, url }) => {
    block.props.database.rows.push({ id: 'stored', cells: { name: { text: 'Stored' }, image: { text: url } } } as typeof block.props.database.rows[number]);
    window.__host.value = JSON.stringify({ blocks: [
      { id: 'image', type: 'image', props: { src: url } }, block,
    ] });
  }, { block: database, url: external });
  await expect(page.locator('.nb-image-input')).toBeVisible();
  await expect(page.locator('img[src*="media.invalid"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.mediaRejections)).toEqual([]);

  await page.locator('.nb-image-input').fill(external);
  await page.getByRole('button', { name: 'Add image', exact: true }).click();
  await expect(page.locator('.nb-image-input')).toBeVisible();
  await page.locator('.nb-image-input').fill(allowed);
  await page.getByRole('button', { name: 'Add image', exact: true }).click();
  await expect(page.locator('img.nb-image')).toHaveAttribute('src', allowed);

  const cell = (id: string) => page.locator(`.nb-db-cell[data-row-id="r1"][data-column-id="${id}"] button`);
  await cell('image').click();
  const pop = page.locator('.nb-db-popover');
  await pop.locator('input[type="url"]').fill(external);
  await pop.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(pop.getByRole('alert')).toBeVisible();
  await pop.locator('input[type="url"]').fill(allowed);
  await pop.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(cell('image').locator('img')).toHaveAttribute('src', allowed);

  await cell('files').click();
  await pop.getByRole('textbox', { name: 'File name' }).fill('Attachment');
  await pop.getByRole('textbox', { name: 'File URL' }).fill(external);
  await pop.getByRole('button', { name: 'Add file', exact: true }).click();
  await expect(pop.getByRole('alert')).toBeVisible();
  await pop.getByRole('textbox', { name: 'File URL' }).fill(allowed);
  await pop.getByRole('button', { name: 'Add file', exact: true }).click();
  await pop.getByRole('button', { name: 'Done', exact: true }).click();
  expect(await page.evaluate(() => window.__host.doc!.blocks[1]!.props.database!.rows[0]!.cells.files?.files?.[0]?.url)).toBe(allowed);
  expect(await page.evaluate(() => window.mediaRejections)).toEqual([
    [external, 'image'], [external, 'image'], [external, 'file'],
  ]);
  expect(requests).toEqual([]);
});

test('checks uploader results before inserting images and revalidates rewritten URLs', async ({ page }) => {
  const requests = await setup(page);
  await page.evaluate(({ external, allowed }) => {
    const host = window.__host;
    host.uploadImage = file => file.name === 'allowed.png' ? allowed : external;
    host.sanitizeMediaUrl = url => url === external ? 'tel:123' : url;
    host.value = JSON.stringify({ blocks: [{ id: 'b1', type: 'paragraph', text: 'Target' }] });
  }, { external, allowed });
  const pasteImage = async (name: string) => {
    await focusBlock(page, 'b1');
    await page.locator('[data-block-id="b1"] .nb-text').evaluate((el, name) => {
      const data = new DataTransfer();
      data.items.add(new File(['image'], name, { type: 'image/png' }));
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      el.dispatchEvent(event);
    }, name);
  };
  await pasteImage('denied.png');
  await expect.poll(() => page.evaluate(() => window.mediaRejections)).toEqual([[external, 'image']]);
  await expect(page.locator('img.nb-image')).toHaveCount(0);
  await pasteImage('allowed.png');
  await expect(page.locator('img.nb-image')).toHaveAttribute('src', allowed);
  expect(requests).toEqual([]);
});

test('preserves a pending image caption when the host changes the media policy', async ({ page }) => {
  await setup(page);
  await page.evaluate(src => {
    window.__host.value = JSON.stringify({
      blocks: [{ id: 'photo', type: 'image', props: { src, caption: 'Original' } }],
    });
  }, allowed);

  const caption = page.locator('.nb-caption');
  await caption.evaluate(element => {
    element.tabIndex = -1;
    element.focus();
    element.textContent = 'Pending caption';
  });
  await expect(caption).toBeFocused();
  await expect(caption).toHaveText('Pending caption');
  const rewrite = '/test-attachments/rewritten.png';
  await page.evaluate(src => { window.__host.sanitizeMediaUrl = () => src; }, rewrite);
  await expect(caption).toBeFocused();
  await expect(caption).toHaveText('Pending caption');
  await expect(page.locator('img.nb-image')).toHaveAttribute('src', rewrite);

  await page.evaluate(() => { window.__host.sanitizeMediaUrl = () => null; });
  await expect(page.locator('img.nb-image')).toHaveCount(0);
  await expect(page.locator('.nb-image-input')).toBeVisible();
  expect(await page.evaluate(() => window.__host.doc!.blocks[0]!.props.caption)).toBe('Pending caption');
  expect(await page.evaluate(() => window.mediaRejections)).toEqual([]);
});
