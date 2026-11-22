import { loadSettings, saveSettings, resetSettings } from '../lib/settings.js';
import { mountControls } from '../lib/controls.js';

const $ = (id) => document.getElementById(id);
const errorBox = $('error');

let settings = await loadSettings();
// Sofort speichern: Das Popup kann sich jederzeit schließen (Fokusverlust).
let saving = Promise.resolve();
const save = () => (saving = saveSettings(settings));

const controls = mountControls($('settings'), settings, {
  context: 'popup',
  onChange: save,
});

function showError(text) {
  errorBox.textContent = text;
  errorBox.hidden = !text;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function run(message) {
  showError('');
  await saving;
  const tab = await activeTab();
  if (!tab) return showError('Kein aktiver Tab gefunden.');
  const res = await chrome.runtime.sendMessage({ ...message, tabId: tab.id });
  if (res?.ok) window.close();
  else showError(res?.error || 'Unbekannter Fehler.');
}

$('pick').addEventListener('click', () => run({ type: 'webshot:start-picker' }));

$('selector-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const selector = $('selector').value.trim();
  if (!selector) return showError('Bitte einen CSS-Selektor eingeben.');
  chrome.storage.session?.set({ lastSelector: selector }).catch(() => {});
  run({ type: 'webshot:capture-selector', selector });
});

$('history').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('editor/editor.html') });
  window.close();
});

$('reset').addEventListener('click', async () => {
  settings = await resetSettings();
  controls.setSettings(settings);
});

$('shortcuts').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// Tastenkürzel anzeigen
chrome.commands.getAll().then((cmds) => {
  const sc = cmds.find((c) => c.name === 'start-picker')?.shortcut;
  if (sc) {
    $('shortcut').textContent = sc;
    $('shortcut').hidden = false;
  }
});

// Zuletzt verwendeten Selektor vorbelegen
chrome.storage.session
  ?.get('lastSelector')
  .then(({ lastSelector }) => lastSelector && ($('selector').value = lastSelector))
  .catch(() => {});
