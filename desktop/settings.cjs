const form = document.querySelector('form');
const note = document.querySelector('[role="status"]');

window.settings.load().then((settings) => {
  for (const name of ['python', 'mediaTools', 'whisperModel', 'googleProject', 'googleCredentials']) form.elements[name].value = settings[name] || '';
  if (settings.hasClaude) form.elements.claudeKey.placeholder = 'Configured';
  if (settings.hasDeepSeek) form.elements.deepseekKey.placeholder = 'Configured';
  if (settings.hasGemini) form.elements.geminiKey.placeholder = 'Configured';
  if (!settings.encrypted) note.textContent = 'No OS encryption service is available. Use environment variables for API keys.';
}).catch((error) => { note.textContent = error.message; });

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  note.textContent = 'Saving settings…';
  try {
    if (await window.settings.save(Object.fromEntries(new FormData(form)))) window.close();
    else note.textContent = 'Settings unchanged.';
  } catch (error) {
    note.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});


const worker = document.querySelector('#worker');
const component = document.querySelector('#worker-component');
window.settings.onSetupProgress((message) => { if (worker.disabled) note.textContent = message; });
worker.addEventListener('click', async () => {
  worker.disabled = true;
  component.disabled = true;
  note.textContent = 'Installing the worker into this app’s data folder…';
  try { note.textContent = await window.settings.setup(component.value); }
  catch (error) { note.textContent = error.message; }
  finally { worker.disabled = false; component.disabled = false; }
});
