const form = document.querySelector('#notes-form');
const input = document.querySelector('#note');
const status = document.querySelector('#status');
const list = document.querySelector('#notes');
const submit = form.querySelector('button');
const account = document.querySelector('#session-actions');
const role = document.querySelector('#session-role');
const signIn = document.querySelector('#sign-in');
const signOut = document.querySelector('#sign-out');
const notesSection = document.querySelector('#notes-section');

function showStatus(message, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

async function loadNotes() {
  try {
    const response = await fetch('/api/notes');
    if (!response.ok) throw new Error();
    const notes = await response.json();
    const items = notes.map(note => {
      const item = document.createElement('li');
      item.textContent = note.body;
      return item;
    });
    if (!items.length) {
      const empty = document.createElement('li');
      empty.textContent = 'No notes yet.';
      items.push(empty);
    }
    list.replaceChildren(...items);
    return true;
  } catch {
    showStatus('Could not load notes. Try refreshing the page.', true);
    return false;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  showStatus('Saving note…');
  try {
    const response = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: input.value }),
    });
    if (!response.ok) {
      const error = await response.json();
      showStatus(error.message ?? 'Could not save the note.', true);
      return;
    }
    form.reset();
    if (await loadNotes()) showStatus('Note saved.');
  } catch {
    showStatus('Could not confirm the save. Refresh before trying again.', true);
  } finally {
    submit.disabled = false;
  }
});

async function loadSession() {
  try {
    const response = await fetch('/api/auth/session');
    if (!response.ok) throw new Error();
    const session = await response.json();
    account.hidden = session.mode !== 'oidc';
    signIn.hidden = session.signedIn;
    signOut.hidden = !session.signedIn;
    role.textContent = session.role === 'editor' ? 'Editor' : session.role === 'reader' ? 'Reader' : '';
    if (!session.signedIn) {
      showStatus('Sign in to see notes.');
    } else if (!session.role) {
      showStatus('Your account has no Business app role.', true);
    } else {
      notesSection.hidden = false;
      form.hidden = session.role !== 'editor';
      await loadNotes();
    }
  } catch {
    showStatus('Could not check your access. Try refreshing the page.', true);
  }
}

signOut.addEventListener('click', async () => {
  signOut.disabled = true;
  try {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (!response.ok) throw new Error();
    window.location.replace('/');
  } catch {
    showStatus('Could not sign out. Try again.', true);
    signOut.disabled = false;
  }
});

void loadSession();
