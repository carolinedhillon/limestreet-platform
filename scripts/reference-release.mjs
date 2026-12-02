import { createHash } from 'node:crypto';

export function requireCommit(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{40}$/.test(value)) {
    throw new Error('Expected a full Git commit SHA');
  }
  return value;
}

export function previewPath(commit) {
  return 'preview/' + requireCommit(commit) + '/index.html';
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function validateArtifact(release, page) {
  if (release?.schemaVersion !== 1 || release.applicationId !== 'discussion-studio' ||
      release.files?.['index.html']?.sha256 !== sha256(page)) {
    throw new Error('Discussion Studio release metadata does not match the page');
  }
  return requireCommit(release.sourceCommit);
}

export function nextPointer(pointer, action, commit) {
  if (pointer) {
    requireCommit(pointer.current);
    if (pointer.previous !== null) requireCommit(pointer.previous);
  }
  if (action === 'rollback') {
    if (!pointer?.previous) throw new Error('There is no previous release');
    return { current: pointer.previous, previous: pointer.current };
  }
  if (action !== 'promote') throw new Error('Invalid pointer action');
  requireCommit(commit);
  if (pointer?.current === commit) return pointer;
  return { current: commit, previous: pointer?.current ?? null };
}

export function pointerPage(commit) {
  const path = previewPath(commit);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=/${path}">
<title>Discussion Studio</title>
<p><a href="/${path}">Open Discussion Studio</a></p>
</html>
`;
}
