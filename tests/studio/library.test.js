import {
  SCHEMA_VERSION,
  NEW_GROOVE_QUERY,
  ALL,
  NO_FOLDER,
  newId,
  createRecord,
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
} from '../../js/studio/library.js';
import { DEFAULT_GROOVE_QUERY, parseGroove } from '../../js/studio/grooveModel.js';
import { createMemoryStore } from '../../js/studio/storage.js';

const rec = (name, updatedAt, folder = null, query = DEFAULT_GROOVE_QUERY) =>
  createRecord(query, { name, folder, now: updatedAt });

describe('library records', () => {
  it('creates a versioned record named after the groove title', () => {
    const r = createRecord(DEFAULT_GROOVE_QUERY, { now: 1000 });
    expect(r).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      name: 'Basic Rock Beat',
      folder: null,
      query: DEFAULT_GROOVE_QUERY,
      createdAt: 1000,
      updatedAt: 1000,
    });
    expect(typeof r.id).toBe('string');
  });

  it('gives every record a distinct id', () => {
    expect(new Set(Array.from({ length: 50 }, newId)).size).toBe(50);
  });

  it('names untitled grooves, trims names and empty folders', () => {
    const r = createRecord('?TimeSig=4/4&Div=8', { folder: '  ' });
    expect(r.name).toBe('Untitled groove');
    expect(r.folder).toBeNull();
    expect(createRecord(NEW_GROOVE_QUERY).name).toBe('New groove');
  });

  it('duplicates with a new id and a "(copy)" name, same notes and folder', () => {
    const original = rec('Tom Fill', 1, 'Fills');
    const copy = duplicateRecord(original, 2);
    expect(copy.id).not.toBe(original.id);
    expect(copy).toMatchObject({ name: 'Tom Fill (copy)', folder: 'Fills', query: original.query });
  });

  it('rename also updates the title inside the groove link', () => {
    const renamed = renameRecord(rec('Basic Rock Beat', 1), '  Lesson 02 ', 5);
    expect(renamed).toMatchObject({ name: 'Lesson 02', updatedAt: 5 });
    expect(parseGroove(renamed.query).title).toBe('Lesson 02');
    // the notes are untouched
    expect(new URLSearchParams(renamed.query).get('S')).toBe('|--o---o-|');
  });

  it('moves between folders and out of them', () => {
    const r = moveRecord(rec('A', 1), 'Ronnie – Lessons', 2);
    expect(r.folder).toBe('Ronnie – Lessons');
    expect(moveRecord(r, '').folder).toBeNull();
  });

  it('summarizes tempo, measures and time signature', () => {
    expect(summarize(rec('A', 1))).toBe('80 BPM · 1 measure · 4/4');
    // 6/8 counts dotted quarters: Tempo=90 (quarters) is 60 beats a minute
    const q = '?TimeSig=6/8&Div=8&Tempo=90&Measures=2&H=|xxxxxx|xxxxxx|';
    expect(summarize(rec('B', 1, null, q))).toBe('60 BPM (♩.) · 2 measures · 6/8');
  });
});

describe('library list', () => {
  const records = [
    rec('Lesson 01 – Rock Beat', 30, 'Ronnie'),
    rec('Tom Fill 01', 50, 'Fills'),
    rec('Basic Rock Beat', 10),
    rec('Lesson 02', 40, 'Ronnie'),
  ];

  it('lists most recently edited first', () => {
    expect(filterRecords(records).map((r) => r.name)).toEqual([
      'Tom Fill 01',
      'Lesson 02',
      'Lesson 01 – Rock Beat',
      'Basic Rock Beat',
    ]);
  });

  it('searches names and folders, case-insensitively', () => {
    expect(filterRecords(records, { search: 'rock' }).map((r) => r.name)).toEqual([
      'Lesson 01 – Rock Beat',
      'Basic Rock Beat',
    ]);
    expect(filterRecords(records, { search: 'RONNIE' })).toHaveLength(2);
  });

  it('filters by folder, or to grooves in no folder', () => {
    expect(filterRecords(records, { folder: 'Ronnie' }).map((r) => r.name)).toEqual([
      'Lesson 02',
      'Lesson 01 – Rock Beat',
    ]);
    expect(filterRecords(records, { folder: NO_FOLDER }).map((r) => r.name)).toEqual([
      'Basic Rock Beat',
    ]);
    expect(filterRecords(records, { folder: ALL })).toHaveLength(4);
  });

  it('counts grooves per folder', () => {
    expect(folderCounts(records)).toEqual([
      { name: 'Fills', count: 1 },
      { name: 'Ronnie', count: 2 },
    ]);
  });
});

describe('importing Groove Scribe links', () => {
  it('accepts full links from any host, and bare queries', () => {
    const q = '?TimeSig=4/4&Div=16&H=|x-x-|';
    expect(grooveQueryFromLink(`https://www.mikeslessons.com/groove/${q}`)).toBe(q);
    expect(grooveQueryFromLink(`https://example.github.io/GrooveScribe/index.html${q}#top`)).toBe(
      q
    );
    expect(grooveQueryFromLink(`  ${q}  `)).toBe(q);
  });

  it('rejects text that is not a groove link', () => {
    expect(grooveQueryFromLink('hello')).toBeNull();
    expect(grooveQueryFromLink('https://example.com/?q=drums')).toBeNull();
    expect(grooveQueryFromLink('')).toBeNull();
  });
});

describe('backup and restore', () => {
  it('round-trips the whole library through JSON', () => {
    const records = [rec('A', 1, 'F'), rec('B', 2)];
    const text = JSON.stringify(makeBackup(records, Date.UTC(2026, 11, 11)));
    expect(parseBackup(text)).toEqual(records);
  });

  it('keeps per-groove practice settings', () => {
    const practice = { speedUp: true, startBpm: 60, targetBpm: 100 };
    const records = [{ ...rec('A', 1), practice }];
    const text = JSON.stringify(makeBackup(records, 0));
    expect(parseBackup(text)[0].practice).toEqual(practice);
  });

  it('names backup files by date', () => {
    expect(backupFileName(Date.UTC(2026, 11, 11, 12))).toBe('groove-studio-backup-2026-12-11.json');
  });

  it('rejects files that are not backups, with a readable message', () => {
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/);
    expect(() => parseBackup('{"grooves": []}')).toThrow(/not a Groove Studio backup/);
    expect(() =>
      parseBackup(JSON.stringify({ kind: 'groove-studio-backup', schemaVersion: 99, grooves: [] }))
    ).toThrow(/newer version/);
  });

  it('skips damaged entries but keeps the good ones', () => {
    const good = rec('Good', 1);
    const text = JSON.stringify({
      ...makeBackup([good]),
      grooves: [good, { id: 'x' }, { id: 'y', query: 'not a groove' }, null],
    });
    expect(parseBackup(text)).toEqual([good]);
  });

  it('merges: adds new grooves, takes newer copies, never overwrites newer work', () => {
    const a = rec('A', 10);
    const b = rec('B', 10);
    const existing = [a, b];
    const incoming = [
      { ...a, name: 'A (older)', updatedAt: 5 },
      { ...b, name: 'B (newer)', updatedAt: 20 },
      rec('C', 1),
    ];
    const result = mergeBackup(existing, incoming);
    expect(result).toMatchObject({ added: 1, updated: 1, unchanged: 1 });
    expect(result.toPut.map((r) => r.name)).toEqual(['B (newer)', 'C']);
  });
});

describe('memory store', () => {
  it('stores copies, so callers cannot mutate saved records by accident', async () => {
    const store = createMemoryStore();
    const r = rec('A', 1);
    await store.put(r);
    r.name = 'changed';
    expect((await store.get(r.id)).name).toBe('A');
    expect(await store.list()).toHaveLength(1);
    await store.delete(r.id);
    expect(await store.get(r.id)).toBeUndefined();
    expect(store.persistent).toBe(false);
  });
});

describe('song records', () => {
  it('creates, summarizes, renames and duplicates songs', async () => {
    const { createSongRecord, isSong } = await import('../../js/studio/library.js');
    const song = createSongRecord({ name: '  Wonderwall ', now: 1 });
    expect(isSong(song)).toBe(true);
    expect(song).toMatchObject({ kind: 'song', name: 'Wonderwall', folder: null, updatedAt: 1 });
    expect(song.query).toBeUndefined();
    expect(summarize(song)).toBe('Song · 80 BPM · 4/4 · 2 measures');

    expect(renameRecord(song, 'Live version', 2)).toMatchObject({
      name: 'Live version',
      updatedAt: 2,
    });
    const copy = duplicateRecord(song, 3);
    expect(copy).toMatchObject({ kind: 'song', name: 'Wonderwall (copy)' });
    expect(copy.id).not.toBe(song.id);
    expect(copy.song).toEqual(song.song);
    copy.song.tempo = 120;
    expect(song.song.tempo).toBe(80); // a real copy
  });

  it('backs songs up and restores them; unusable songs are skipped', async () => {
    const { createSongRecord } = await import('../../js/studio/library.js');
    const song = createSongRecord({ name: 'Song', now: 5 });
    const broken = { ...createSongRecord({ name: 'Broken', now: 5 }), song: { parts: [] } };
    const records = [rec('A', 1), song, broken];
    const restored = parseBackup(JSON.stringify(makeBackup(records, 0)));
    expect(restored.map((r) => r.name)).toEqual(['A', 'Song']);
    expect(restored[1]).toEqual(song);
  });
});
