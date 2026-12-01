import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import {
  validateAiRequest,
  validateEvaluation,
} from '../apps/control-api/dist/ai-gateway.js';

test('AI gateway rejects malformed requests and unapproved tool names', () => {
  const request = validateAiRequest({
    applicationId: 'discussion-studio',
    modelId: 'deterministic-evaluation',
    prompt: 'Evaluate the release preview.',
    tools: ['reference.verify'],
  });
  assert.equal(request.tools[0], 'reference.verify');

  assert.throws(
    () => validateAiRequest({
      applicationId: 'Discussion Studio',
      modelId: 'deterministic-evaluation',
      prompt: 'A prompt',
      tools: [],
    }),
    BadRequestException,
  );
  assert.throws(
    () => validateAiRequest({
      applicationId: 'discussion-studio',
      modelId: 'deterministic-evaluation',
      prompt: 'A prompt',
      tools: ['rm -rf /'],
    }),
    BadRequestException,
  );
});

test('AI evaluation validates bounded domain fields', () => {
  const evaluation = validateEvaluation({
    applicationId: 'discussion-studio',
    modelId: 'deterministic-evaluation',
    name: 'Release digest',
    prompt: 'Compare the preview SHA-256.',
    expected: 'Deterministic local evaluation',
  });
  assert.equal(evaluation.name, 'Release digest');
  assert.throws(
    () => validateEvaluation({
      applicationId: 'discussion-studio',
      modelId: 'unknown',
      name: '',
      prompt: '',
      expected: '',
    }),
    BadRequestException,
  );
});
