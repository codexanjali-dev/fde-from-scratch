import { test, expect, seedProgress } from './fixtures.js';
import { diagnosticQuestions } from '../../src/data/diagnostic.js';
import { questionBank } from '../../src/data/questionBank.js';

test.beforeEach(async ({ page }) => {
  await seedProgress(page, { fde_role: 'mid', fde_onboarded: true });
});

test('labs hub lists all seven labs', async ({ page }) => {
  await page.goto('#/labs');
  await expect(page.locator('.lab-tile')).toHaveCount(7);
});

test('diagnostic can be completed with the keyboard', async ({ page }) => {
  await page.goto('#/labs/diagnostic');
  await expect(page.locator('.quiz')).toBeVisible();
  const total = 15;
  for (let i = 1; i <= total; i++) {
    await expect(page.locator('.quiz-top')).toContainText(`QUESTION ${String(i).padStart(2, '0')}`);
    await page.keyboard.press(String((i % 3) + 1));
  }
  await page.click('[data-action="quiz-finish"]');
  await expect(page.locator('.radar')).toBeVisible();
  await expect(page.locator('main')).toContainText('Close the gap');
  expect(await page.evaluate(() => localStorage.getItem('fde_diag_done'))).toBe('true');

  const tile = page.locator('.lab-tile[href="#/labs/diagnostic"]');
  await page.goto('#/labs');
  await expect(tile).toContainText('View results');
  await tile.click();
  await page.click('[data-action="quiz-reset"]');
  await page.goto('#/labs');
  await expect(tile).toContainText(`0/${total} answered`);
  await expect(tile).toContainText('Continue');
  await tile.click();
  await expect(page.locator('.quiz-top')).toContainText('QUESTION 01');
  await page.keyboard.press('1');
  await page.goto('#/labs');
  await expect(tile).toContainText(`1/${total} answered`);
  await expect(tile).toContainText('Continue');
});

test('one repeated answer key cannot achieve a perfect diagnostic score', async ({ page }) => {
  await page.goto('#/labs/diagnostic');
  for (let i = 1; i <= diagnosticQuestions.length; i++) {
    await expect(page.locator('.quiz-top')).toContainText(`QUESTION ${String(i).padStart(2, '0')}`);
    await page.keyboard.press('3');
  }
  await page.click('[data-action="quiz-finish"]');
  await expect(page.locator('.score-big')).toBeVisible();
  const displayedScore = Number((await page.locator('.score-big').textContent()).split('/')[0]);
  expect(displayedScore).toBeLessThan(85);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fde_quiz_answers'))))
    .toEqual(Object.fromEntries(diagnosticQuestions.map((q) => [q.id, q.options[2].score])));
});

test('equal pillar scores show as balanced, without a Focus chip or gap panel', async ({ page }) => {
  // The shared seedProgress() runs first and only seeds once, so set the answers directly.
  const answers = Object.fromEntries(diagnosticQuestions.map((q) => [q.id, 5]));
  await page.addInitScript((a) => {
    localStorage.setItem('fde_quiz_answers', JSON.stringify(a));
    localStorage.setItem('fde_diag_done', 'true');
  }, answers);
  await page.goto('#/labs/diagnostic');
  await expect(page.locator('.radar')).toBeVisible();
  await expect(page.locator('main')).toContainText('Balanced across all areas');
  await expect(page.locator('main')).not.toContainText('Focus:');
  await expect(page.locator('main')).not.toContainText('Close the gap');
  await expect(page.locator('main')).not.toContainText('Strength:');
  await expect(page.locator('main')).toContainText('even, strong profile');
});

test('field simulator runs to a graded debrief', async ({ page }) => {
  await page.goto('#/labs/simulator');
  await page.locator('.sim-card').first().click();
  for (let s = 0; s < 10 && !(await page.locator('.grade').count()); s++) {
    await page.locator('[data-action="sim-pick"]').nth(1).click();
    await page.click('[data-action="sim-next"]');
  }
  await expect(page.locator('.grade')).toHaveText(/^[ABCD]$/);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fde_sims'))).length)).toBe(1);
});

test('a poor debrief goes through the choices and claims no skills', async ({ page }) => {
  await page.goto('#/labs/simulator/sim_airgap_bank');
  const picked = [];
  for (const n of [0, 1, 1]) {
    const choice = page.locator('[data-action="sim-pick"]').nth(n);
    picked.push(await choice.locator('span').last().textContent());
    await choice.click();
    await page.click('[data-action="sim-next"]');
  }
  await expect(page.locator('.grade')).toHaveText('D');
  const recap = page.getByRole('region', { name: 'Your choices' }).getByRole('listitem');
  await expect(recap).toHaveCount(3);
  for (const [i, text] of picked.entries()) await expect(recap.nth(i)).toContainText(text);
  await expect(recap.first()).toContainText('The New Policy · Costly call');
  await expect(recap.first()).toContainText('you have taught the security team that your project routes around them');
  await expect(page.locator('#app')).toContainText('Skills this mission tests');
  await expect(page.locator('#app')).not.toContainText(/demonstrated/i);

  await page.getByRole('button', { name: 'Run again' }).click();
  await page.locator('[data-action="sim-pick"]').nth(1).click();
  await expect(page.locator('.feedback')).toHaveCount(1);
});

test('the scope-creep simulation loads by deep link', async ({ page }) => {
  await page.goto('#/labs/simulator/sim_scope_creep');
  await expect(page.locator('h1')).toContainText('Scope Ambush');
});

test.describe('question bank', () => {
  test('category deep link filters the list', async ({ page }) => {
    await page.goto(`#/labs/questions?c=${encodeURIComponent('Enterprise AI & LLMs')}`);
    const cats = await page.locator('.q-card .chip-blue').allTextContents();
    expect(cats.length).toBeGreaterThan(0);
    expect(new Set(cats)).toEqual(new Set(['Enterprise AI & LLMs']));
  });

  test('the level filter combines with the category, and a deep link clears it', async ({ page }) => {
    await page.goto('#/labs/questions');
    const all = await page.locator('.q-card').count();
    const levels = page.getByRole('group', { name: 'Filter by level' });
    const chips = async () => new Set(await page.locator('.q-card .chip-mono:nth-child(3)').allTextContents());
    const entry = levels.getByRole('button', { name: 'Entry / Mid' });
    await entry.click();
    await expect(entry).toHaveAttribute('aria-pressed', 'true');
    await expect(entry).toBeFocused();
    expect(await chips()).toEqual(new Set(['All Levels', 'Entry / Mid']));
    const count = await page.locator('.q-card').count();
    expect(count).toBeLessThan(all);
    await expect(page.locator('#qStatus')).toHaveText(`${count} questions`);

    await page.getByRole('button', { name: 'Linux & Systems Diagnostics' }).click();
    expect(await chips()).toEqual(new Set(['Entry / Mid']));
    await levels.getByRole('button', { name: 'Mid / Senior' }).click();
    expect(await chips()).toEqual(new Set(['Mid / Senior']));

    await page.goto(`#/labs/questions?c=${encodeURIComponent('Live Coding / Algo Patterns')}`);
    await expect(levels.getByRole('button', { name: 'Any level' })).toHaveAttribute('aria-pressed', 'true');
    expect(await chips()).toEqual(new Set(['All Levels', 'Entry / Mid']));
  });

  test('unknown category deep link falls back to All', async ({ page }) => {
    await page.goto('#/labs/questions?c=Nope');
    await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('.q-card').count()).toBeGreaterThan(1);
    await expect(page.locator('.empty')).toHaveCount(0);
  });

  test('a journey practice link clears the previous question search', async ({ page }) => {
    await page.goto('#/labs/questions');
    const search = page.getByRole('searchbox', { name: 'Search questions' });
    await search.fill('rate limiter');
    await expect(page.locator('.q-card')).toHaveCount(1);
    await page.goto('#/journey');
    await page.getByRole('button', { name: 'Expand all' }).click();
    await page.getByRole('link', { name: 'Practice data systems questions' }).first().click();

    await expect(page.getByRole('button', { name: 'Distributed Systems & Lakehouse' })).toHaveAttribute('aria-pressed', 'true');
    await expect(search).toHaveValue('');
    await expect(page.locator('.q-card')).toHaveCount(3);
    await search.fill('spark');
    await expect(page.locator('.q-card')).toHaveCount(1);
    await expect(page.locator('.q-card')).toContainText('Diagnosing a skewed Spark join');
  });

  test('search filters and keeps focus while typing', async ({ page }) => {
    await page.goto('#/labs/questions');
    await page.fill('#qSearch', 'spark');
    await expect(page.locator('.q-card')).toHaveCount(1);
    await expect(page.locator('#qSearch')).toBeFocused();
  });

  test('search input is rendered as text, not HTML', async ({ page }) => {
    await page.goto('#/labs/questions');
    await page.fill('#qSearch', '<img src=x onerror=window.__xss=1>');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    await expect(page.locator('#app img[src="x"]')).toHaveCount(0);
  });

  test('SQL questions show sample data, a query and its result', async ({ page }) => {
    await page.goto(`#/labs/questions?c=${encodeURIComponent('SQL & Data Wrangling')}`);
    await expect(page.locator('.q-card')).toHaveCount(6);
    const card = page.locator('.q-card', { hasText: 'The NOT IN that returns nothing' });
    await card.locator('summary').click();
    await expect(card.locator('.q-code').first()).toContainText('INSERT INTO tickets VALUES (10, 1), (11, NULL);');
    await expect(card.locator('.q-code').last()).toHaveText('name\nNorth Clinic\nDelta Mills');
    await expect(page.locator('.q-card', { hasText: 'Read the plan of a slow lookup' }).locator('.q-code')).toHaveCount(4);
  });

  test('marking a question practiced keeps the card open', async ({ page }) => {
    await page.goto('#/labs/questions');
    await page.locator('.q-card summary').first().click();
    await page.locator('[data-action="toggle-practiced"]').first().click();
    await expect(page.locator('.q-card').first()).toHaveAttribute('open', '');
  });

  test('the not practiced filter combines with category, level and search', async ({ page }) => {
    await page.goto('#/labs/questions');
    const filter = page.getByRole('button', { name: 'Not practiced' });
    const cards = page.locator('.q-card');
    const total = questionBank.length;
    const first = cards.first();
    const firstId = await first.getAttribute('data-qid');
    await first.locator('summary').click();
    await first.locator('[data-action="toggle-practiced"]').click();
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(cards).toHaveCount(total - 1);
    await expect(page.locator('#qStatus')).toHaveText(`${total - 1} questions`);
    await expect(page.locator(`details[data-qid="${firstId}"]`)).toHaveCount(0);

    const levels = page.getByRole('group', { name: 'Filter by level' });
    await levels.getByRole('button', { name: 'Entry / Mid' }).click();
    const entry = questionBank.filter((q) => q.id !== firstId && (q.level === 'Entry / Mid' || q.level === 'All Levels'));
    await expect(cards).toHaveCount(entry.length);

    await levels.getByRole('button', { name: 'Any level' }).click();
    await page.getByRole('button', { name: 'The Decomp', exact: true }).click();
    const decomp = questionBank.filter((q) => q.id !== firstId && q.category === 'The Decomp');
    await expect(cards).toHaveCount(decomp.length);

    await page.fill('#qSearch', 'spark');
    await expect(page.locator('.q-card .chip-accent')).toHaveCount(0);

    await page.goto(`#/labs/questions?c=${encodeURIComponent('Enterprise AI & LLMs')}`);
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    await filter.click();
    const linkedId = questionBank.find((q) => q.category === 'Enterprise AI & LLMs' && q.id !== firstId).id;
    await page.goto(`#/labs/questions?q=${linkedId}`);
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator(`details[data-qid="${linkedId}"]`)).toHaveAttribute('open', '');
  });

  test('marking a card practiced under the filter updates the count and keeps focus nearby', async ({ page }) => {
    await page.goto('#/labs/questions');
    const filter = page.getByRole('button', { name: 'Not practiced' });
    const cards = page.locator('.q-card');
    const total = questionBank.length;
    await filter.click();
    await expect(cards).toHaveCount(total);
    const nextId = await cards.nth(2).getAttribute('data-qid');
    await cards.nth(1).locator('summary').click();
    await cards.nth(1).locator('[data-action="toggle-practiced"]').click();
    await expect(cards).toHaveCount(total - 1);
    await expect(page.locator('#qStatus')).toHaveText(`${total - 1} questions`);
    await expect(page.locator(`details[data-qid="${nextId}"] summary`)).toBeFocused();

    await page.fill('#qSearch', 'rate limiter');
    await expect(cards).toHaveCount(1);
    await cards.first().locator('summary').click();
    await cards.first().locator('[data-action="toggle-practiced"]').click();
    await expect(cards).toHaveCount(0);
    await expect(page.locator('#qStatus')).toHaveText('No questions match');
    await expect(page.getByRole('searchbox', { name: 'Search questions' })).toBeFocused();
  });
});

test('studying a case and setting a target playbook', async ({ page }) => {
  await page.goto('#/labs/cases/cs_ontology');
  await expect(page.locator('.entity').first()).toBeVisible();
  await page.goto('#/playbooks/databricks');
  await page.click('[data-action="set-target"]');
  await expect(page.locator('[data-action="set-target"]')).toContainText('Your target');
  expect(await page.evaluate(() => localStorage.getItem('fde_target'))).toBe('"databricks"');
});

test('projects that need customer files link to their starter', async ({ page }) => {
  for (const id of ['p-explorer', 'p-ingest']) {
    await page.goto(`#/labs/projects/${id}`);
    await expect(page.getByRole('link', { name: 'Get the starter' })).toHaveAttribute('href', `https://github.com/mchittineni/fde-from-scratch/tree/main/starter/${id}`);
  }
  await page.goto('#/labs/projects/p-rag');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Get the starter' })).toHaveCount(0);
});

test('portfolio project ships when every criterion is met', async ({ page }) => {
  await page.goto('#/labs/projects');
  expect(await page.locator('.case-card').count()).toBeGreaterThanOrEqual(10);
  await page.goto('#/labs/projects/p-explorer');
  const criteria = page.locator('label.task');
  const n = await criteria.count();
  for (let i = 0; i < n; i++) await criteria.nth(i).click();
  await expect(page.locator('main')).toContainText('Shipped');
});

test.describe('decomp drill', () => {
  test('timer counts down, highlights the phase and pauses', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-05T09:00:00') });
    await page.clock.pauseAt(new Date('2026-01-05T09:01:00'));
    await page.goto('#/labs/decomp/d1');
    await expect(page.locator('#drillClock')).toHaveText('45:00');
    await page.click('[data-action="drill-start"]');
    await page.clock.runFor(65_000);
    await expect(page.locator('#drillClock')).toHaveText('43:55');
    await expect(page.locator('[data-phase-row="scope"]')).toHaveClass(/active/);
    await page.clock.runFor(5 * 60_000);
    await expect(page.locator('[data-phase-row="entities"]')).toHaveClass(/active/);

    await page.click('[data-action="drill-pause"]');
    const paused = await page.locator('#drillClock').textContent();
    await page.clock.runFor(60_000);
    await expect(page.locator('#drillClock')).toHaveText(paused);
    await expect(page.locator('[data-action="drill-start"]')).toContainText('Resume');
  });

  test('a running drill restores paused after reload, resumes and resets', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-05T09:00:00') });
    await page.clock.pauseAt(new Date('2026-01-05T09:01:00'));
    await page.goto('#/labs/decomp/d1');
    const clock = page.getByRole('timer');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.runFor(65_000);
    await expect(clock).toHaveText('43:55');

    await page.reload();
    await expect(clock).toHaveText('43:55');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.clock.runFor(60_000);
    await expect(clock).toHaveText('43:55');
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.clock.runFor(30_000);
    await expect(clock).toHaveText('43:25');

    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.reload();
    await expect(clock).toHaveText('45:00');
    await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  });

  test('a paused drill restores independently of another drill', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-05T09:00:00') });
    await page.clock.pauseAt(new Date('2026-01-05T09:01:00'));
    await page.goto('#/labs/decomp/d1');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.runFor(10_000);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.goto('#/labs/decomp/d2');
    await expect(page.getByRole('timer')).toHaveText('45:00');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.runFor(30_000);
    await page.goto('#/labs/decomp/d1');
    await expect(page.getByRole('timer')).toHaveText('44:50');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('timer')).toHaveText('44:50');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.goto('#/labs/decomp/d2');
    await expect(page.getByRole('timer')).toHaveText('44:30');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  });

  test('timer checkpoints do not replace a newer saved drill entry', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-05T09:00:00') });
    await page.clock.pauseAt(new Date('2026-01-05T09:01:00'));
    await page.goto('#/labs/decomp/d1');
    // Simulate another tab saving notes after this tab has loaded its progress.
    await page.evaluate(() => localStorage.setItem('fde_drills', JSON.stringify({
      d1: { notes: { scope: 'A newer note' }, rubric: {}, done: false },
      d2: { notes: { twist: 'Another drill' }, rubric: {}, done: false }
    })));
    const savedDrills = () => page.evaluate(() => JSON.parse(localStorage.getItem('fde_drills')));
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    expect((await savedDrills()).d1).toMatchObject({ notes: { scope: 'A newer note' }, elapsedMs: 0 });
    await page.clock.runFor(10_000);
    await page.getByRole('button', { name: 'Pause' }).click();
    expect((await savedDrills()).d1.elapsedMs).toBe(10_000);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    expect(await savedDrills()).toEqual({
      d1: { notes: { scope: 'A newer note' }, rubric: {}, done: false },
      d2: { notes: { twist: 'Another drill' }, rubric: {}, done: false }
    });
  });

  test('a worked answer appears only after the drill is complete', async ({ page }) => {
    const answer = page.locator('.worked-answer');
    const complete = async (id) => {
      await page.goto(`#/labs/decomp/${id}`);
      await expect(page.locator('#drillClock')).toBeVisible();
      await expect(answer).toHaveCount(0);
      await page.click('[data-action="drill-complete"]');
      await expect(answer).toHaveCount(1);
      await expect(answer).not.toHaveAttribute('open', '');
      await answer.locator('summary').click();
    };
    await complete('d3');
    await expect(answer.locator('dt')).toHaveText(['Operator and metric', 'Entities', 'The ugliest data source', 'First workflow', 'Failure modes', 'What the twist changes']);
    await expect(answer.locator('li')).toHaveCount(3);

    await complete('d4');
    await expect(answer.getByRole('link')).toHaveAttribute('href', '#/labs/cases/cs_fraud_aml');

    await complete('d1');
    await answer.getByRole('link', { name: 'Decomp: Container port congestion' }).click();
    await expect(page.locator('.q-card')).toHaveCount(1);
    await expect(page.locator('.q-card')).toHaveAttribute('open', '');
    await expect(page.locator('.q-card')).toContainText('Find the binding constraint before designing anything');
  });

  test('notes, twist and completion persist across reloads', async ({ page }) => {
    await page.goto('#/labs/decomp/d1');
    await page.fill('textarea[data-note="d1:scope"]', 'Operator is the terminal planner; metric is truck turn time.');
    await page.click('[data-action="drill-twist"]');
    const answer = page.getByRole('textbox', { name: 'Your response to the twist' });
    await answer.fill('Keep the operator workflow but queue offline writes.');
    await page.locator('label.task').first().click();
    await page.click('[data-action="drill-complete"]');
    await expect(page.locator('.toast')).toContainText('Drill complete');
    await page.reload();
    await expect(page.locator('textarea[data-note="d1:scope"]')).toHaveValue(/terminal planner/);
    await expect(answer).toHaveValue('Keep the operator workflow but queue offline writes.');
  });

  test('a completed drill can be unmarked, and the XP goes down', async ({ page }) => {
    await page.goto('#/labs/decomp/d1');
    const button = page.locator('[data-action="drill-complete"]');
    const chip = page.locator('.page-head').getByText('Completed');
    await button.click();
    await expect(button).toHaveText('Completed');
    await expect(chip).toBeVisible();
    await expect(page.locator('#xpPill')).toContainText('· 75 XP');
    await button.click();
    await expect(button).toHaveText('Mark drill complete');
    await expect(button).toBeFocused();
    await expect(chip).toHaveCount(0);
    await expect(page.locator('#xpPill')).toContainText('· 0 XP');
    await expect(page.locator('[data-action="drill-rerun"]')).toHaveCount(0);
    await page.reload();
    await expect(button).toHaveText('Mark drill complete');
  });

  test('Run again gives an empty drill and keeps it completed', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T09:00:00Z') });
    await page.goto('#/labs/decomp/d1');
    const scope = page.locator('textarea[data-note="d1:scope"]');
    await scope.fill('Truck turn time.');
    await page.click('[data-action="drill-twist"]');
    await page.locator('label.task').first().click();
    await page.click('[data-action="drill-start"]');
    await page.clock.runFor(65_000);
    await page.click('[data-action="drill-complete"]');
    await expect(page.locator('#drillClock')).toHaveText(/^43:5/);

    const again = page.getByRole('button', { name: 'Run again' });
    page.once('dialog', (dialog) => dialog.dismiss());
    await again.click();
    await expect(scope).toHaveValue('Truck turn time.');

    page.on('dialog', (dialog) => dialog.accept());
    await again.click();
    const isEmpty = async () => {
      await expect(scope).toHaveValue('');
      await expect(page.locator('input[data-rubric]:checked')).toHaveCount(0);
      await expect(page.locator('[data-action="drill-twist"]')).toBeVisible();
      await expect(page.locator('#drillClock')).toHaveText('45:00');
      await expect(page.locator('[data-action="drill-start"]')).toHaveText('Start');
      await expect(page.locator('[data-action="drill-complete"]')).toHaveText('Completed');
    };
    await isEmpty();
    await expect(again).toBeFocused();
    await page.reload();
    await isEmpty();
  });

  test('prompt list shows all twelve prompts', async ({ page }) => {
    await page.goto('#/labs/decomp');
    expect(await page.locator('.case-card').count()).toBeGreaterThanOrEqual(12);
  });
});

test('story bank marks a complete STAR story and saves it', async ({ page }) => {
  await page.goto('#/labs/stories');
  for (const f of ['situation', 'task', 'action', 'result']) {
    await page.fill(`textarea[data-story="s1:${f}"]`, `Example ${f} text that is long enough to count.`);
  }
  await expect(page.locator('[data-story-status="s1"]')).toHaveText('Complete');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fde_stories'))).toContain('Example action');
  await page.reload();
  await expect(page.locator('textarea[data-story="s1:action"]')).toHaveValue(/Example action/);
});

test.describe('when the browser cannot save', () => {
  const notice = (page) => page.locator('#saveNotice');
  const fillStory = async (page) => {
    for (const f of ['situation', 'task', 'action', 'result']) {
      await page.fill(`textarea[data-story="s1:${f}"]`, `Example ${f} text that is long enough to count.`);
    }
  };

  test('a failed save shows one notice that stays until everything is saved', async ({ page }) => {
    await page.addInitScript(() => {
      const real = Storage.prototype.setItem;
      window.full = ['fde_stories', 'fde_stories_awarded'];
      Storage.prototype.setItem = function (key, value) {
        if (window.full.includes(key)) throw new DOMException('full', 'QuotaExceededError');
        return real.call(this, key, value);
      };
      window.noticeChanges = 0;
      document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => { window.noticeChanges += 1; })
        .observe(document.getElementById('saveNotice'), { childList: true, characterData: true, subtree: true }));
    });
    await page.goto('#/labs/stories');
    await expect(notice(page)).toBeEmpty();
    await fillStory(page);
    await expect(notice(page)).toHaveText('Your browser is not saving progress. Copy your notes before you close this tab.');
    await expect(notice(page)).toHaveRole('status');

    // Other saves work, but the story is still not saved. The notice stays on other pages too.
    await page.locator('.tabbar a, .nav-link').filter({ hasText: 'Library', visible: true }).first().click();
    await page.locator('[data-action="toggle-resource"]').first().click();
    await expect(notice(page)).toContainText('not saving');
    await expect(notice(page)).toBeInViewport();
    expect(await page.evaluate(() => window.noticeChanges), 'announced once').toBe(1);

    await page.evaluate(() => { window.full = []; });
    await page.goto('#/labs/stories');
    await page.fill('textarea[data-story="s2:task"]', 'Saved again.');
    await expect(notice(page)).toBeEmpty();
    // What failed before is saved as well.
    expect(await page.evaluate(() => localStorage.getItem('fde_stories'))).toMatch(/Example result.*Saved again\./);
    expect(await page.evaluate(() => localStorage.getItem('fde_stories_awarded'))).toBe('{"s1":true}');
  });

  test('the guide works when storage is blocked, and the notice goes when a later save works', async ({ page }) => {
    await page.addInitScript(() => {
      window.blocked = true;
      const real = Object.getOwnPropertyDescriptor(Window.prototype, 'localStorage') || Object.getOwnPropertyDescriptor(window, 'localStorage');
      Object.defineProperty(window, 'localStorage', { get() {
        if (window.blocked) throw new DOMException('blocked', 'SecurityError');
        return real.get.call(window);
      } });
    });
    await page.goto('#/labs/decomp/d1');
    await expect(page.locator('h1')).toBeVisible();
    await expect(notice(page)).toBeEmpty();
    await page.fill('textarea[data-note="d1:scope"]', 'One');
    await expect(notice(page)).toContainText('not saving');
    await page.evaluate(() => { window.blocked = false; });
    await page.fill('textarea[data-note="d1:scope"]', 'Two');
    await expect(notice(page)).toBeEmpty();
  });

  test('no notice appears when saving works', async ({ page }) => {
    await page.goto('#/labs/stories');
    await fillStory(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('fde_stories'))).toContain('Example result');
    await expect(notice(page)).toBeEmpty();
  });
});

test('question search covers answers and lists title or prompt matches first', async ({ page }) => {
  await page.goto('#/labs/questions');
  await page.fill('#qSearch', 'schema');
  const cards = page.locator('.q-card');
  await expect(cards.first()).toContainText('The client VP threatens cancellation');
  await expect(cards.first()).not.toContainText('Found in the answer');
  await expect(cards.nth(1)).toContainText('Found in the answer');
});

test('an open hint stays open when the drill page is redrawn', async ({ page }) => {
  await page.goto('#/labs/decomp/d1');
  const hints = page.locator('details.hint');
  await hints.nth(1).locator('summary').click();
  await page.locator('[data-action="drill-start"]').click();
  await expect(hints.nth(1)).toHaveAttribute('open', '');
  await expect(hints.nth(0)).not.toHaveAttribute('open');
});

test('open questions stay open when one is marked practiced', async ({ page }) => {
  await page.goto('#/labs/questions');
  const cards = page.locator('details.q-card');
  await cards.nth(0).locator('summary').click();
  await cards.nth(1).locator('summary').click();
  await cards.nth(1).locator('[data-action="toggle-practiced"]').click();
  await expect(cards.nth(0)).toHaveAttribute('open', '');
  await expect(cards.nth(1)).toHaveAttribute('open', '');
  await expect(cards.nth(2)).not.toHaveAttribute('open');
});
