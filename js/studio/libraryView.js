// My Grooves tab: list, search, folders, per-groove actions, import, backup.
//
// The controller (app.js) owns which groove is open in the editor; this view
// talks to it through the callbacks passed to createLibraryView.

import {
  ALL,
  NO_FOLDER,
  NEW_GROOVE_QUERY,
  createRecord,
  createSongRecord,
  isSong,
  duplicateRecord,
  renameRecord,
  moveRecord,
  summarize,
  filterRecords,
  folderCounts,
  grooveQueryFromLink,
  makeBackup,
  backupFileName,
  parseBackup,
  mergeBackup,
} from './library.js';
import { shareOrDownload, downloadFile } from './files.js';

const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

/**
 * @param {Object} deps
 * @param {*} deps.store                  Groove store (storage.js).
 * @param {() => string|null} deps.currentId  Id of the groove open in the editor.
 * @param {(record: Object) => void} deps.open        Open a groove in the editor.
 * @param {(record: Object) => void} deps.practice    Open a groove in Practice.
 * @param {(record: Object) => void} deps.openSong    Open a song in the song editor.
 * @param {(record: Object) => Promise<void>} deps.exportPdf  Export a groove or song as a PDF.
 * @param {(record: Object) => void} deps.updated     A record changed (e.g. the open one was renamed).
 * @param {(id: string) => Promise<void>} deps.deleted  A record was deleted.
 * @param {() => Promise<void>} deps.beforeRead  Flush pending editor saves.
 * @param {(message: string) => void} deps.toast
 * @param {(query: string) => string} deps.shareUrl
 */
export function createLibraryView(deps) {
  const { store, toast } = deps;
  let records = [];
  let folder = ALL;
  let search = '';

  async function refresh() {
    await deps.beforeRead();
    records = await store.list();
    render();
  }

  function render() {
    const folders = folderCounts(records);
    if (folder !== ALL && folder !== NO_FOLDER && !folders.some((f) => f.name === folder)) {
      folder = ALL;
    }
    const unfiled = records.filter((r) => !r.folder).length;
    const chips = [{ value: ALL, label: `All (${records.length})` }];
    for (const f of folders) chips.push({ value: f.name, label: `${f.name} (${f.count})` });
    if (folders.length && unfiled)
      chips.push({ value: NO_FOLDER, label: `No folder (${unfiled})` });
    $('folderChips').innerHTML = chips
      .map(
        (c) =>
          `<button type="button" class="chip" data-folder="${escapeHtml(c.value)}" aria-pressed="${c.value === folder}">${escapeHtml(c.label)}</button>`
      )
      .join('');
    $('folderChips').hidden = folders.length === 0;

    const shown = filterRecords(records, { search, folder });
    const current = deps.currentId();
    let html = shown.map((r) => itemHtml(r, r.id === current)).join('');
    if (!shown.length) {
      html = `<li class="empty">${records.length ? 'No grooves match.' : 'No grooves yet.'}</li>`;
    }
    $('grooveList').innerHTML = html;
  }

  function itemHtml(r, isCurrent) {
    const folderTag = r.folder ? ` · <span class="folder-tag">${escapeHtml(r.folder)}</span>` : '';
    return `
      <li class="groove-item${isCurrent ? ' is-current' : ''}${isSong(r) ? ' is-song' : ''}" data-id="${escapeHtml(r.id)}">
        <button type="button" class="groove-open" data-action="open">
          <span class="groove-name">${escapeHtml(r.name)}</span>
          <span class="groove-meta">${escapeHtml(summarize(r))}${folderTag}</span>
        </button>
        ${isCurrent ? '<span class="badge">Editing</span>' : ''}
        <button type="button" class="icon-btn" data-action="more" aria-label="More actions for ${escapeHtml(r.name)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>
        </button>
      </li>`;
  }

  const find = (id) => records.find((r) => r.id === id);

  async function save(record) {
    await store.put(record);
    deps.updated(record);
    await refresh();
  }

  async function act(action, record) {
    switch (action) {
      case 'open':
        if (isSong(record)) deps.openSong(record);
        else deps.open(record);
        break;
      case 'practice':
        deps.practice(record);
        break;
      case 'rename': {
        const name = prompt('Rename groove', record.name);
        if (name !== null) await save(renameRecord(record, name));
        break;
      }
      case 'duplicate': {
        const copy = duplicateRecord(record);
        await store.put(copy);
        await refresh();
        toast(`Duplicated as “${copy.name}”`);
        break;
      }
      case 'move': {
        const target = prompt('Folder name (leave empty for no folder)', record.folder ?? '');
        if (target !== null) await save(moveRecord(record, target));
        break;
      }
      case 'share':
        await shareText(record.name, deps.shareUrl(record.query));
        break;
      case 'pdf':
        await deps.exportPdf(record);
        break;
      case 'delete':
        if (!confirm(`Delete “${record.name}”? This can’t be undone.`)) return;
        await store.delete(record.id);
        await deps.deleted(record.id);
        await refresh();
        toast('Groove deleted');
        break;
      default:
        break;
    }
  }

  async function shareText(title, url) {
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied');
      }
    } catch {
      // Share sheet dismissed.
    }
  }

  function openActions(record) {
    const sheet = $('grooveActions');
    $('grooveActionsTitle').textContent = record.name;
    // A share link holds one groove; songs travel by backup for now.
    sheet.querySelector('button[value="share"]').hidden = isSong(record);
    sheet.querySelector('button[value="practice"]').hidden = isSong(record); // grooves only
    sheet.dataset.id = record.id;
    sheet.showModal();
  }

  async function newGroove() {
    const record = createRecord(NEW_GROOVE_QUERY, {
      folder: folder !== ALL && folder !== NO_FOLDER ? folder : null,
    });
    await store.put(record);
    deps.open(record);
  }

  async function newSongRecord() {
    const record = createSongRecord({
      folder: folder !== ALL && folder !== NO_FOLDER ? folder : null,
    });
    await store.put(record);
    deps.openSong(record);
  }

  async function importLink() {
    const text = prompt('Paste a Groove Scribe link');
    if (text === null) return;
    const query = grooveQueryFromLink(text);
    if (!query) {
      toast('That doesn’t look like a Groove Scribe link');
      return;
    }
    const record = createRecord(query);
    if (record.name === 'Untitled groove') record.name = 'Imported groove';
    await store.put(record);
    toast(`Imported “${record.name}”`);
    deps.open(record);
  }

  async function backup() {
    await deps.beforeRead();
    const all = await store.list();
    if (!all.length) {
      toast('Nothing to back up yet');
      return;
    }
    const json = JSON.stringify(makeBackup(all), null, 2);
    const name = backupFileName();
    const file = new File([json], name, { type: 'application/json' });
    // iOS: the share sheet offers "Save to Files", AirDrop, Mail, ….
    const result = await shareOrDownload(file);
    if (result === 'shared' || result === 'cancelled') return;
    if (result === 'needs-tap') downloadFile(file);
    toast(`Saved ${all.length} groove${all.length === 1 ? '' : 's'} to ${name}`);
  }

  async function restore(file) {
    let incoming;
    try {
      incoming = parseBackup(await file.text());
    } catch (error) {
      toast(error.message);
      return;
    }
    await deps.beforeRead();
    const { toPut, added, updated, unchanged } = mergeBackup(await store.list(), incoming);
    for (const record of toPut) {
      await store.put(record);
      deps.updated(record);
    }
    await refresh();
    const parts = [`${added} added`];
    if (updated) parts.push(`${updated} updated`);
    if (unchanged) parts.push(`${unchanged} already up to date`);
    toast(`Restored: ${parts.join(', ')}`);
  }

  // ----------------------------------------------------------------- wiring

  $('grooveList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    const item = event.target.closest('.groove-item');
    if (!button || !item) return;
    const record = find(item.dataset.id);
    if (!record) return;
    if (button.dataset.action === 'more') openActions(record);
    else act(button.dataset.action, record);
  });

  $('grooveActions').addEventListener('close', () => {
    const sheet = $('grooveActions');
    const record = find(sheet.dataset.id);
    if (record && sheet.returnValue && sheet.returnValue !== 'cancel')
      act(sheet.returnValue, record);
    sheet.returnValue = '';
  });

  $('folderChips').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    folder = chip.dataset.folder;
    render();
  });

  $('librarySearch').addEventListener('input', (event) => {
    search = event.target.value;
    render();
  });

  $('newGrooveBtn').addEventListener('click', newGroove);
  $('newSongBtn').addEventListener('click', newSongRecord);
  $('importLinkBtn').addEventListener('click', importLink);
  $('backupBtn').addEventListener('click', backup);
  $('restoreBtn').addEventListener('click', () => $('restoreFile').click());
  $('restoreFile').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) await restore(file);
  });

  if (!store.persistent) {
    $('storageWarning').hidden = false;
  }

  return { refresh };
}
