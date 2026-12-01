import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validateSubmission } from '../apps/control-api/dist/execution.js';

test('execution accepts only versioned typed verification tasks', () => {
  const submission = validateSubmission({
    applicationId: 'discussion-studio',
    type: 'reference-release.verify',
    version: 1,
    input: {
      previewUrl: 'https://stlsreference70cfukw.z35.web.core.windows.net/preview/test/index.html',
      expectedSha256: 'a'.repeat(64),
    },
  });
  assert.equal(submission.applicationId, 'discussion-studio');
  assert.equal(submission.version, 1);

  assert.throws(
    () => validateSubmission({
      applicationId: 'discussion-studio',
      type: 'shell',
      version: 1,
      input: { command: 'rm -rf /' },
    }),
    BadRequestException,
  );
  assert.throws(
    () => validateSubmission({
      applicationId: 'discussion-studio',
      type: 'reference-release.verify',
      version: 2,
      input: {},
    }),
    BadRequestException,
  );
});
