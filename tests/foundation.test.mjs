import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('manifest schema declares all three profiles',()=>{const s=JSON.parse(readFileSync('packages/application-manifest/schema.json','utf8')); assert.deepEqual(s.properties.spec.properties.profile.enum,['experience','business','intelligent']);});
test('independent reference page exists',()=>assert.match(readFileSync('examples/discussion-studio/index.html','utf8'),/Discussion Studio/));
