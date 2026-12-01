const form = document.querySelector('#notes-form');
const input = document.querySelector('#note');
const status = document.querySelector('#status');
const list = document.querySelector('#notes');
const submit = form.querySelector('button');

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

void loadNotes();
