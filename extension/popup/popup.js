import { loadSettings, saveSettings, resetSettings } from '../lib/settings.js';
import { mountControls } from '../lib/controls.js';
import { hydrateIcons } from '../lib/icons.js';

const $ = (id) => document.getElementById(id);

hydrateIcons();

// Seiten, auf denen Chrome keine Erweiterungen zulässt
const RESTRICTED = /^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source|data):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i;

let settings = await loadSettings();
// Sofort speichern: Das Popup kann sich jederzeit schließen (Fokusverlust).
let saving = Promise.resolve();
const save = () => (saving = saveSettings(settings));

const controls = mountControls($('settings'), settings, { context: 'popup', onChange: save });

function showError(text) {
  $('error-text').textContent = text;
  $('error').hidden = !text;
  document.body.classList.toggle('has-error', !!text);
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

// Auf geschützten Seiten gleich erklären, warum nichts geht (statt erst nach dem Klick)
activeTab().then((tab) => {
  if (tab?.url && RESTRICTED.test(tab.url)) {
    showError('Auf dieser Seite sind Erweiterungen nicht erlaubt (z. B. chrome://-Seiten oder der Web Store).');
    $('pick').disabled = true;
    $('selector-form').querySelector('button').disabled = true;
  }
});
