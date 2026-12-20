import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export default class SuiteReporter {
  onBegin(_config, suite) {
    this.tests = suite.allTests();
  }

  onEnd(run) {
    const directory = 'apps/control-api/dist/test-reports';
    mkdirSync(directory, { recursive: true });
    const groups = Map.groupBy(this.tests, t => basename(t.location.file, '.spec.mjs'));
    for (const [suite, tests] of groups) {
      const cases = tests.map(test => {
        const result = test.results.at(-1);
        const note = type => test.annotations.find(a => a.type === type)?.description;
        const evidence = result?.attachments.find(a => a.name === 'evidence');
        return {
          title: test.title, area: test.parent.title, steps: note('steps'), expected: note('expected'),
          status: result?.status ?? 'skipped', duration: result?.duration ?? 0,
          actual: result?.attachments.find(a => a.name === 'actual')?.body?.toString(),
          failure: result?.error?.message?.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 900),
          image: evidence?.body?.toString('base64'),
        };
      });
      const report = { environment: process.env.CI ? 'CI' : 'Local', date: new Date().toISOString(),
        commit: process.env.GITHUB_SHA, duration: run.duration, cases };
      const path = join(directory, suite + '.json');
      writeFileSync(path + '.tmp', JSON.stringify(report));
      renameSync(path + '.tmp', path);
    }
  }
}
