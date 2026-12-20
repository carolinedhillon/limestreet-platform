import { test, expect } from '@playwright/test';

test('private proposals support deep links and sign-in on narrow screens', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'fdp', title: 'Finance Data Platform' };
  let signedIn = true;
  await page.route('**/api/v1/proposals**', route => {
    if (!signedIn) return route.fulfill({ status: 401 });
    const detail = route.request().url().endsWith('/fdp');
    return route.fulfill({ json: { proposals: [item], preview: true,
      content: detail ? { summary: 'Example summary', sections: [] } : undefined } });
  });
  await page.goto('/proposals');
  await page.getByText(item.name).click();
  await expect(page.getByRole('heading', { name: item.name })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByText(item.title).click();
  await expect(page.getByText('Example summary')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  signedIn = false;
  await page.reload();
  await expect(page.getByText('Sign in')).toHaveAttribute('href', '/api/v1/auth/login?returnTo=%2Fproposals%2Fsample%2Ffdp');
});

test('discussion papers render structured sections and navigation responsively', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' };
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [item], preview: true,
    content: {
      format: 'discussion', title: 'A sample discussion', subtitle: 'A working paper', summary: 'A synthetic example.',
      sections: [
        { title: 'Framework', body: 'An example framework.', layout: 'framework', banner: 'Leadership',
          groups: [{ title: 'First area', items: ['One', 'Two'] }, { title: 'Second area', items: ['Three'] }],
          footer: 'Shared outcome', decision: 'Agree the scope.' },
        { title: 'Investment', body: 'For discussion.', layout: 'metrics',
          groups: [{ title: 'Example amount', items: ['Indicative investment'] }] },
      ],
    },
  } }));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/proposals/sample/review');
  await expect(page.getByRole('heading', { name: 'A sample discussion' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Discussion paper contents' }).getByRole('link', { name: /Framework/ })).toHaveAttribute('href', '/proposals/sample/review#discussion-1');
  await expect(page.getByText('Shared outcome')).toBeVisible();
  await expect(page.getByText('Agree the scope.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('an administrator selects and confirms a draft before publishing', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' };
  let published;
  await page.addInitScript(() => localStorage.setItem('limestreet:proposal-preview:/proposals/sample/review',
    JSON.stringify({ fileName: 'local.json', content: { summary: 'Private local copy', sections: [] } })));
  await page.route('**/api/v1/proposals/sample/review**', async route => {
    if (route.request().method() === 'POST') {
      published = route.request().postDataJSON();
      return route.fulfill({ json: { published: true } });
    }
    return route.fulfill({ json: { proposals: [item], preview: false, canPublish: true,
      contentVersion: '"version-one"', content: { summary: 'Published version', sections: [] } } });
  });
  await page.goto('/proposals/sample/review');
  await expect(page.getByText('Published version')).toBeVisible();
  await expect(page.getByText('Private local copy')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Preview JSON' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Publishing replaces the current version', { exact: false })).toBeVisible();
  const file = page.getByLabel('Proposal JSON file');
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('alert')).toHaveText('The selected file is not valid JSON.');
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from('{"summary":"Draft","sections":[]}') });
  expect(published).toBeUndefined();
  await page.getByRole('button', { name: 'Publish to assigned readers' }).click();
  await expect(page.getByRole('status')).toContainText('Proposal published');
  expect(published).toEqual({ content: { summary: 'Draft', sections: [] }, version: '"version-one"' });
});

test('contents and functional landscape link to opportunities and the dedicated team section', async ({ page }) => {
  const pillars = ['Platform', 'Delivery', 'Modernisation', 'Innovation'].map((title, index) => ({
    title, icon: ['foundation', 'fast_forward', 'sync_alt', 'auto_awesome'][index],
    description: title + ' outcomes', target: title.toLowerCase(), items: [title + ' capability'],
  }));
  const content = { format: 'discussion', title: 'Sample discussion', summary: 'One integrated roadmap', sections: [
    { id: 'direction', title: 'Platform Direction', icon: 'account_tree', description: 'Four connected priorities',
      body: 'A shared direction', layout: 'pillars', groups: pillars },
    { id: 'opportunities', title: 'Priority Opportunities', icon: 'track_changes', description: 'Select useful outcomes',
      body: 'For discovery', groups: pillars.map(pillar => ({ ...pillar, id: pillar.target, items: ['A synthetic opportunity'] })) },
    { id: 'team', title: 'Team & Capability', icon: 'groups', description: 'Senior multidisciplinary engineers',
      body: 'An illustrative capability mix', layout: 'team',
      groups: [{ title: 'Platform engineering', icon: 'architecture', description: 'Reusable foundations', items: ['Engineering controls'] }] },
  ] };
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content: { summary: 'Synthetic sample', sections: [] },
  } }));
  await page.goto('/proposals/sample/review');
  await page.getByLabel('Local proposal JSON file').setInputFiles({
    name: 'discussion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)),
  });
  await page.reload();
  const contents = page.getByRole('navigation', { name: 'Discussion paper contents' });
  const teamLink = contents.getByRole('link', { name: /Team & Capability/ });
  await expect(teamLink.locator('small')).toHaveText('Senior multidisciplinary engineers');
  await expect(teamLink.locator('.material-icons-outlined').first()).toHaveText('groups');
  await expect(teamLink).toHaveAttribute('href', '/proposals/sample/review#team');
  await expect(contents.locator('.section-number')).toHaveText(['#1', '#2', '#3']);
  await expect(page.locator('.discussion-page h2 .section-number')).toHaveText(['#1', '#2', '#3']);
  const arrow = teamLink.locator('.contents-arrow');
  await expect(arrow).toHaveCSS('opacity', '0');
  await expect(teamLink.locator('.material-icons-outlined').first()).toHaveCSS('color', 'rgb(16, 33, 58)');
  await teamLink.hover();
  await expect(arrow).toHaveCSS('opacity', '1');
  await expect(teamLink.locator('.material-icons-outlined').first()).toHaveCSS('color', 'rgb(11, 97, 244)');
  await page.mouse.move(0, 0);
  await expect(arrow).toHaveCSS('opacity', '0');
  await contents.getByRole('link').nth(1).focus();
  await page.keyboard.press('Tab');
  await expect(teamLink).toBeFocused();
  await expect(arrow).toHaveCSS('opacity', '1');
  await page.keyboard.press('Tab');
  await expect(arrow).toHaveCSS('opacity', '0');
  for (const pillar of pillars) {
    const link = page.locator('.pillar-grid').getByRole('link', { name: new RegExp(pillar.title) });
    await expect(link).toContainText(pillar.description);
    await expect(link.getByRole('listitem')).toHaveText(pillar.items[0]);
    await expect(link).toHaveAttribute('href', '/proposals/sample/review#' + pillar.target);
    await link.click();
    await expect(page).toHaveURL(new RegExp('#' + pillar.target + '$'));
    await expect(page.locator('#' + pillar.target).getByRole('heading', { name: pillar.title })).toBeVisible();
  }
  await teamLink.click();
  await expect(page.locator('#team .overlap-list').getByText('Reusable foundations')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(contents.getByRole('link')).toHaveCount(3);
});

test('pillars with local targets show their opportunities without self-links', async ({ page }) => {
  const content = { format: 'discussion', title: 'Sample discussion', summary: 'One roadmap', sections: [
    { id: 'strategy', title: 'Platform Strategy & Opportunities', description: 'Connected priorities',
      body: 'Candidates for discovery', layout: 'pillars', groups: [
        { id: 'platform', target: 'platform', title: 'Platform', description: 'Reliable foundations',
          items: ['Strengthen controls', 'Improve observability'] },
        { id: 'delivery', target: 'delivery', title: 'Delivery', description: 'Faster outcomes', items: [],
          entries: [{ icon: 'insights', title: 'Measured flow', description: 'Use feedback to refine priorities.' }, { title: 'No icon' }] },
      ] },
  ] };
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content,
  } }));
  await page.goto('/proposals/sample/review');
  const pillar = page.locator('#platform');
  await expect(pillar.getByRole('heading', { name: 'Platform' })).toBeVisible();
  await expect(pillar.getByRole('listitem')).toHaveText(['Strengthen controls', 'Improve observability']);
  await expect(pillar.getByRole('link')).toHaveCount(0);
  const entries = page.locator('#delivery .pillar-entries > li');
  await expect(entries).toHaveCount(2);
  await expect(entries.first().locator('.material-icons-outlined')).toHaveText('insights');
  await expect(entries.first().locator('strong')).toHaveText('Measured flow');
  await expect(entries.first()).toContainText('Use feedback to refine priorities.');
  await expect(entries.last().locator('.material-icons-outlined')).toHaveText('check_circle');
  await expect(page.locator('#delivery ul:not(.pillar-entries)')).toHaveCount(0);
  await expect(page.locator('.landscape-direction')).toHaveCSS('text-align', 'center');
  await expect(page.getByRole('navigation', { name: 'Discussion paper contents' }).getByRole('link')).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('the team layout renders the finance and engineering overlap with its capability list', async ({ page }) => {
  const content = { format: 'discussion', title: 'Sample discussion', summary: 'A team', sections: [
    { id: 'team', title: 'Delivery Model - FDE & Finance Experts', description: 'Finance expertise and engineering',
      body: 'Working together', layout: 'team', footer: 'Shared accelerators run across the team.',
      groups: Array.from({ length: 6 }, (_, i) => ({
        title: `Capability ${i + 1}`, icon: 'architecture', description: 'Focus area.', items: ['A responsibility'],
      })),
      footerIcon: 'auto_awesome',
      people: { title: 'The team', items: [
        { name: 'Alex Sample', role: 'Platform lead', description: 'Leads delivery.' },
        { name: 'Sam', role: 'Data expert' },
      ] },
      clients: { title: 'Clients we have served' } },
  ] };
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#10213a"/></svg>';
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [
    { id: '00000000-0000-4000-8000-0000000000a1', name: 'Client A', website: null, sector: 'banking', hasLogo: true },
    { id: '00000000-0000-4000-8000-0000000000a2', name: 'Client B', website: null, sector: 'insurance', hasLogo: true },
    { id: '00000000-0000-4000-8000-0000000000a3', name: 'No logo', website: null, sector: 'other', hasLogo: false },
  ] }));
  await page.route('**/api/v1/client-logos/*/image', route => route.fulfill({ contentType: 'image/svg+xml', body: logo }));
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content,
  } }));
  await page.goto('/proposals/sample/review');
  await expect(page.locator('#team h2 .material-icons-outlined')).toHaveCount(0);
  await expect(page.locator('#team .overlap-figure figcaption')).toHaveText('Finance expertise and engineering');
  await expect(page.locator('#team .venn-core')).toHaveText('Forward-deployed team');
  const items = page.locator('#team .overlap-list > li');
  await expect(items).toHaveCount(6);
  await expect(items.last().getByRole('heading', { name: 'Capability 6' })).toBeVisible();
  const columns = await items.evaluateAll(nodes => new Set(nodes.map(node => Math.round(node.getBoundingClientRect().left))).size);
  expect(columns).toBe(3);
  await expect(page.locator('#team .framework-footer > span:not(.material-icons-outlined)')).toHaveText('Shared accelerators run across the team.');
  await expect(page.locator('#team .framework-footer .material-icons-outlined')).toHaveText('auto_awesome');
  const people = page.locator('#team .people-row > li');
  await expect(people).toHaveText([/AS\s*Alex Sample\s*Platform lead\s*Leads delivery\./, /S\s*Sam\s*Data expert/]);
  const logos = page.locator('#team .client-logos img');
  await expect(logos).toHaveCount(2);
  await expect(logos.first()).toHaveAttribute('alt', 'Client A');
  await expect(page.locator('#team .client-logos li').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('#team .client-logos li').first()).toHaveCSS('border-top-width', '0px');
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(items.last()).toBeVisible();
});

test('an unpublished proposal offers the administrator a first publish', async ({ page }) => {
  await page.route('**/api/v1/proposals/sample/review', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: false, canPublish: true, contentVersion: null,
  } }));
  await page.goto('/proposals/sample/review');
  await expect(page.getByText('No proposal has been published yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeEnabled();
});

test('local JSON previews persist per route, replace selected files and reset to sample content', async ({ page }) => {
  const requests = [];
  await page.route('**/api/v1/proposals**', route => {
    requests.push(route.request().method());
    return route.fulfill({ json: {
      proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
      preview: true, content: { summary: 'Synthetic sample', sections: [] },
    } });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/proposals/sample/review');
  await expect(page.getByRole('button', { name: 'Preview JSON' })).toBeVisible();
  const file = page.getByLabel('Local proposal JSON file');
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
    format: 'discussion', title: 'Local working paper', summary: 'Browser-only draft',
    sections: [{ title: 'Framework', body: 'A synthetic framework.', layout: 'framework',
      groups: [{ title: 'Example segment', items: ['Illustrative capability'] }] }],
  })) });
  await expect(page.getByRole('heading', { name: 'Local working paper' })).toBeVisible();
  await expect(page.getByText('Illustrative capability')).toBeVisible();
  await expect(page.getByText('Local preview · draft.json · Not published')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(requests).toEqual(['GET']);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Local working paper' })).toBeVisible();
  await expect(page.getByText('Illustrative capability')).toBeVisible();
  await expect(page.getByText('Local preview · draft.json · Not published')).toBeVisible();
  await page.goto('/proposals/sample/other');
  await expect(page.getByText('Synthetic sample')).toBeVisible();
  await page.goto('/proposals/sample/review');
  await expect(page.getByRole('heading', { name: 'Local working paper' })).toBeVisible();
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json',
    buffer: Buffer.from('{"summary":"Same filename, updated content","sections":[]}') });
  await page.reload();
  await expect(page.getByText('Same filename, updated content')).toBeVisible();
  await file.setInputFiles({ name: 'replacement.json', mimeType: 'application/json',
    buffer: Buffer.from('{"summary":"Replacement draft","sections":[]}') });
  await page.reload();
  await expect(page.getByText('Replacement draft')).toBeVisible();
  await expect(page.getByText('Local preview · replacement.json · Not published')).toBeVisible();
  await page.getByRole('button', { name: 'Reset preview' }).click();
  await expect(page.getByText('Synthetic sample')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Synthetic sample')).toBeVisible();
  expect(requests.every(method => method === 'GET')).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('limestreet:proposal-preview:/proposals/sample/review'))).toBeNull();
});

test('blocked browser storage surfaces an explicit temporary-preview warning', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Storage blocked', 'QuotaExceededError'); };
  });
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content: { summary: 'Synthetic sample', sections: [] },
  } }));
  await page.goto('/proposals/sample/review');
  await page.getByLabel('Local proposal JSON file').setInputFiles({ name: 'draft.json', mimeType: 'application/json',
    buffer: Buffer.from('{"summary":"Temporary draft","sections":[]}') });
  await expect(page.getByText('Temporary draft', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('could not be saved in browser storage');
  await page.reload();
  await expect(page.getByText('Synthetic sample')).toBeVisible();
});

test('invalid saved previews are rejected and can be replaced with a valid file', async ({ page }) => {
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content: { summary: 'Synthetic sample', sections: [] },
  } }));
  await page.goto('/proposals/sample/review');
  await page.evaluate(() => localStorage.setItem('limestreet:proposal-preview:/proposals/sample/review',
    JSON.stringify({ fileName: 'invalid.json', content: { summary: 'Invalid saved draft', sections: [{}] } })));
  await page.reload();
  await expect(page.getByRole('status')).toContainText('saved local preview is invalid');
  await expect(page.getByText('Synthetic sample')).toBeVisible();
  await page.getByLabel('Local proposal JSON file').setInputFiles({ name: 'valid.json', mimeType: 'application/json',
    buffer: Buffer.from('{"summary":"Recovered preview","sections":[]}') });
  await page.reload();
  await expect(page.getByText('Recovered preview')).toBeVisible();
});

test('local preview rejects malformed, invalid and oversized files without replacing content', async ({ page }) => {
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content: { summary: 'Synthetic sample', sections: [] },
  } }));
  await page.goto('/proposals/sample/review');
  const file = page.getByLabel('Local proposal JSON file');
  for (const [content, message] of [
    ['{', 'The selected file is not valid JSON.'],
    ['{"summary":"Invalid","sections":[{"title":"Missing body"}]}', 'The selected file is not a valid proposal document.'],
    ['{"summary":"Invalid","sections":[{"title":"Test","body":"Test","groups":[{"title":"Invalid","items":[1]}]}]}', 'The selected file is not a valid proposal document.'],
    [' '.repeat(64 * 1024 + 1), 'Choose a JSON file smaller than 64 KB.'],
  ]) {
    await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(content) });
    await expect(page.getByRole('status')).toContainText(message);
    await expect(page.getByText('Synthetic sample')).toBeVisible();
  }
});

test('roadmap Gantt retains timing, work types and milestones across desktop, mobile and print', async ({ page }) => {
  const roadmap = {
    milestones: [{ month: 3, title: '90-day demonstration' }],
    lanes: [
      { title: 'Platform Excellence', description: 'Reliable foundations', icon: 'foundation',
        bars: [
          { title: 'Engineering patterns', description: 'Reusable testing and deployment', icon: 'architecture', category: 'foundation', start: 1, end: 4 },
          { title: 'Parallel controls', description: 'Controls alongside delivery', icon: 'verified_user', category: 'foundation', start: 3, end: 6 },
          { title: 'Later optimisation', description: 'Measured improvement', icon: 'speed', category: 'foundation', start: 7, end: 12 },
        ] },
      { title: 'Delivery Acceleration', description: 'Prioritised finance backlog', icon: 'fast_forward',
        bars: [{ title: 'First outcomes', description: 'Clear agreed priorities', icon: 'task_alt', category: 'backlog', start: 1, end: 3 }] },
      { title: 'Legacy Modernisation', description: 'Reusable migration', icon: 'sync_alt',
        bars: [{ title: 'Migration pilot', description: 'Validate controls', icon: 'science', category: 'modernisation', start: 4, end: 6 }] },
      { title: 'Innovation & Value', description: 'Native AI opportunities', icon: 'auto_awesome',
        bars: [{ title: 'AI experiment', description: 'Human oversight', icon: 'psychology', category: 'innovation', start: 7, end: 12,
          details: 'Run a controlled experiment', activities: ['Review with finance owners'], outcomes: ['Evidence of value'] }] },
    ],
  };
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: true, content: { summary: 'Synthetic sample', sections: [] },
  } }));
  await page.goto('/proposals/sample/review');
  const file = page.getByLabel('Local proposal JSON file');
  const content = { format: 'discussion', title: 'Sample roadmap', summary: 'Indicative',
    sections: [{ title: '12-Month Delivery Roadmap', body: 'For discussion', roadmap }] };
  await file.setInputFiles({ name: 'roadmap.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) });
  const chart = page.getByRole('group', { name: 'Indicative 12-month delivery Gantt chart' });
  await expect(chart.locator('.roadmap-lane')).toHaveCount(4);
  await expect(chart.locator('.roadmap-toolbar')).toContainText('Months 1–12');
  await expect(chart.locator('.roadmap-toolbar .roadmap-legend li')).toHaveCount(4);
  const widths = await page.evaluate(() => [document.querySelector('.roadmap').getBoundingClientRect().width,
    document.querySelector('main').getBoundingClientRect().width]);
  expect(widths[0]).toBeGreaterThan(widths[1]);
  const fullscreen = chart.getByRole('button', { name: 'Full screen' });
  await fullscreen.click();
  await expect(chart.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement?.classList.contains('roadmap'))).toBe(true);
  await chart.getByRole('button', { name: 'Exit full screen' }).click();
  await expect(fullscreen).toBeVisible();
  await expect(chart.getByText('90-day demonstration', { exact: false })).toBeVisible();
  await expect(chart.locator('.roadmap-bar').first()).toHaveCSS('grid-column-start', '1');
  await expect(chart.locator('.roadmap-bar').first()).toHaveCSS('grid-column-end', '5');
  await expect(chart.locator('.roadmap-bar').nth(1)).toHaveCSS('grid-row-start', '2');
  await expect(chart.locator('.roadmap-bar').nth(2)).toHaveCSS('grid-row-start', '1');
  await expect(chart.locator('[data-category="innovation"].roadmap-bar')).toBeVisible();
  await expect(chart.locator('[data-category="innovation"].roadmap-bar p')).toBeVisible();
  await chart.locator('[data-category="innovation"].roadmap-bar').click();
  const details = page.getByRole('dialog', { name: 'AI experiment' });
  await expect(details).toContainText('Human oversight');
  await expect(details).toContainText('Run a controlled experiment');
  await expect(details.getByRole('heading', { name: 'What we will do' })).toBeVisible();
  await expect(details.getByRole('heading', { name: 'What you get' })).toBeVisible();
  await expect(details).toContainText('Review with finance owners');
  await expect(details).toContainText('Evidence of value');
  await expect(details).toContainText('Months 7–12');
  await expect(details).toContainText('Innovation & Value');
  await expect(details).toContainText('Innovation & adoption');
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(chart.locator('[data-category="innovation"].roadmap-bar').getByText('Months 7–12')).toBeVisible();
  await expect(chart.locator('.roadmap-track').first()).toHaveCSS('display', 'flex');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.emulateMedia({ media: 'print' });
  await expect(chart.locator('.roadmap-track').first()).toHaveCSS('display', 'grid');
  await expect(chart.locator('.roadmap-axis')).toBeVisible();
  roadmap.lanes[0].bars[0].start = 13;
  await file.setInputFiles({ name: 'invalid-roadmap.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) });
  await expect(page.getByRole('status')).toContainText('not a valid proposal document');
  await expect(chart.getByText('Engineering patterns')).toBeVisible();
});
