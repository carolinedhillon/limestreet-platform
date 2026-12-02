import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

const schema = JSON.parse(readFileSync(
  new URL('../packages/application-manifest/schema.json', import.meta.url), 'utf8',
));
const source = readFileSync(
  new URL('../examples/discussion-studio/limestreet.yaml', import.meta.url), 'utf8',
);
const validate = new Ajv2020({ allErrors: true }).compile(schema);

test('manifest schema declares all three profiles', () => {
  assert.deepEqual(schema.properties.spec.properties.profile.enum, ['experience', 'business', 'intelligent']);
});

test('Discussion Studio manifest satisfies the complete v1alpha1 schema', () => {
  assert.equal(validate(parse(source)), true, JSON.stringify(validate.errors));
});

test('manifest schema rejects invalid versions, metadata, profiles, and presentation', () => {
  const manifest = parse(source);
  manifest.apiVersion = 'limestreet.io/v2';
  manifest.metadata.id = 'Invalid ID';
  delete manifest.metadata.name;
  manifest.spec.profile = 'unknown';
  manifest.spec.presentation = ['standalone', 'standalone'];
  manifest.spec.unexpected = true;

  assert.equal(validate(manifest), false);
  const errors = validate.errors.map(({ instancePath, keyword }) => [instancePath, keyword]);
  for (const issue of [
    ['/apiVersion', 'const'],
    ['/metadata', 'required'],
    ['/metadata/id', 'pattern'],
    ['/spec/profile', 'enum'],
    ['/spec/presentation', 'uniqueItems'],
    ['/spec', 'additionalProperties'],
  ]) {
    assert.ok(errors.some(error => error[0] === issue[0] && error[1] === issue[1]), issue.join(' '));
  }
});

test('manifest YAML rejects duplicate keys', () => {
  assert.throws(() => parse(source + '\nkind: Application\n'), { code: "DUPLICATE_KEY" });
});

test('independent reference page exists', () => {
  const html = readFileSync(new URL('../examples/discussion-studio/index.html', import.meta.url), 'utf8');
  assert.match(html, /Discussion Studio/);
});
