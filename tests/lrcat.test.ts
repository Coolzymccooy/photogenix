import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { indexByFileName, matchPhoto, readLightroomCatalog, toColorTag } from '../services/catalog/lrcat';

const BASE_SCHEMA = `
CREATE TABLE AgLibraryRootFolder (id_local INTEGER PRIMARY KEY, absolutePath TEXT, name TEXT);
CREATE TABLE AgLibraryFolder (id_local INTEGER PRIMARY KEY, pathFromRoot TEXT, rootFolder INTEGER);
CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName TEXT, extension TEXT, folder INTEGER);
CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile INTEGER, rating REAL, colorLabels TEXT,
  pick REAL, masterImage INTEGER, captureTime TEXT);
CREATE TABLE AgLibraryKeyword (id_local INTEGER PRIMARY KEY, name TEXT, parent INTEGER);
CREATE TABLE AgLibraryKeywordImage (id_local INTEGER PRIMARY KEY, image INTEGER, tag INTEGER);
INSERT INTO AgLibraryRootFolder VALUES (1, '/Users/me/Pictures/', 'Pictures');
INSERT INTO AgLibraryFolder VALUES (1, '2026/wedding/', 1);
INSERT INTO AgLibraryFile VALUES
  (1, 'IMG_0001', 'CR3', 1), (2, 'IMG_0002', 'NEF', 1), (3, 'IMG_0003', 'jpg', 1), (4, 'IMG_0004', 'jpg', 1),
  (5, 'IMG_0005', 'jpg', 1), (6, 'IMG_0006', 'jpg', 1), (7, 'IMG_0007', 'jpg', 1), (8, 'IMG_0008', 'jpg', 1);
INSERT INTO Adobe_images (id_local, rootFile, rating, colorLabels, pick, masterImage) VALUES
  (10, 1, 5, 'Red', 1, NULL),
  (11, 2, 3, 'yellow', -1, NULL),
  (12, 3, NULL, 'Green', 0, NULL),
  (13, 4, 1, 'BLUE', 0, NULL),
  (14, 5, NULL, 'Purple', 0, NULL),
  (15, 6, NULL, 'To Delete', 0, NULL),
  (16, 7, NULL, '', 0, NULL),
  (17, 1, 1, 'Blue', -1, 10),
  (18, 8, 2, 'Orange', 0, NULL);
INSERT INTO AgLibraryKeyword VALUES (1, NULL, NULL), (2, 'wedding', 1), (3, 'bride', 2), (4, 'church', 1);
INSERT INTO AgLibraryKeywordImage VALUES (1, 10, 2), (2, 10, 3), (3, 10, 1), (4, 11, 4), (5, 17, 4);
`;

const IPTC_SCHEMA = `
CREATE TABLE AgLibraryIPTC (id_local INTEGER PRIMARY KEY, image INTEGER, caption TEXT, copyright TEXT);
INSERT INTO AgLibraryIPTC VALUES (1, 10, 'First kiss', '(c) 2026 Studio'), (2, 11, '  ', NULL);
CREATE TABLE AgInternedIptcCreator (id_local INTEGER PRIMARY KEY, value TEXT);
CREATE TABLE AgHarvestedIptcMetadata (id_local INTEGER PRIMARY KEY, image INTEGER, creatorDataRef INTEGER);
INSERT INTO AgInternedIptcCreator VALUES (1, 'Jane Photographer');
INSERT INTO AgHarvestedIptcMetadata VALUES (1, 10, 1);
`;

async function buildDb(sql: string): Promise<Uint8Array> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  try {
    db.run(sql);
    return db.export();
  } finally {
    db.close();
  }
}

async function readFixture(sql: string) {
  const cat = await readLightroomCatalog(await buildDb(sql));
  const byName = new Map(cat.photos.map((p) => [`${p.baseName}.${p.extension}`, p]));
  return { cat, byName };
}

describe('readLightroomCatalog', () => {
  it('reads rating, label, pick, keywords and IPTC per master photo', async () => {
    const { cat, byName } = await readFixture(BASE_SCHEMA + IPTC_SCHEMA);
    expect(cat.photos).toHaveLength(8);
    expect(byName.get('IMG_0001.CR3')).toEqual({
      baseName: 'IMG_0001',
      extension: 'CR3',
      folderPath: '/Users/me/Pictures/2026/wedding/',
      meta: {
        rating: 5,
        colorTag: 'red',
        pick: 'pick',
        keywords: ['bride', 'wedding'],
        caption: 'First kiss',
        creator: 'Jane Photographer',
        copyright: '(c) 2026 Studio',
      },
    });
    expect(byName.get('IMG_0002.NEF')?.meta).toEqual({
      rating: 3,
      colorTag: 'yellow',
      pick: 'reject',
      keywords: ['church'],
    });
  });

  it('maps every colour label case-insensitively and drops custom labels', async () => {
    const { byName } = await readFixture(BASE_SCHEMA);
    expect(byName.get('IMG_0003.jpg')?.meta.colorTag).toBe('green');
    expect(byName.get('IMG_0004.jpg')?.meta.colorTag).toBe('blue');
    expect(byName.get('IMG_0005.jpg')?.meta.colorTag).toBe('purple');
    expect(byName.get('IMG_0008.jpg')?.meta.colorTag).toBe('orange');
    expect(byName.get('IMG_0006.jpg')?.meta.colorTag).toBeUndefined();
    expect(['red', 'orange', 'yellow', 'green', 'blue', 'pink', 'purple'].map((c) => toColorTag(c.toUpperCase())))
      .toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'pink', 'purple']);
  });

  it('returns empty metadata for a photo with none set', async () => {
    const { byName } = await readFixture(BASE_SCHEMA);
    expect(byName.get('IMG_0007.jpg')?.meta).toEqual({});
  });

  it('skips virtual copies so the master keeps its own metadata', async () => {
    const { cat } = await readFixture(BASE_SCHEMA);
    const copies = cat.photos.filter((p) => p.baseName === 'IMG_0001');
    expect(copies).toHaveLength(1);
    expect(copies[0].meta.rating).toBe(5);
  });

  it('works on an older schema without IPTC tables or optional columns', async () => {
    const old = BASE_SCHEMA.replace('pick REAL, masterImage INTEGER', 'legacyA REAL, legacyB INTEGER')
      .replace('(id_local, rootFile, rating, colorLabels, pick, masterImage)', '(id_local, rootFile, rating, colorLabels, legacyA, legacyB)');
    const { cat, byName } = await readFixture(old);
    expect(cat.photos).toHaveLength(9);
    expect(byName.get('IMG_0001.CR3')?.meta.caption).toBeUndefined();
    expect(byName.get('IMG_0001.CR3')?.meta.pick).toBeUndefined();
    expect(byName.get('IMG_0002.NEF')?.meta.rating).toBe(3);
  });

  it('works without folder or keyword tables', async () => {
    const minimal = `
      CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName TEXT, extension TEXT, folder INTEGER);
      CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile INTEGER, rating REAL);
      INSERT INTO AgLibraryFile VALUES (1, 'DSC_1', 'ARW', 1);
      INSERT INTO Adobe_images VALUES (1, 1, 4);`;
    const { cat } = await readFixture(minimal);
    expect(cat.photos).toEqual([{ baseName: 'DSC_1', extension: 'ARW', folderPath: '', meta: { rating: 4 } }]);
  });

  it('throws "Not a Lightroom catalog" for another SQLite database', async () => {
    const bytes = await buildDb('CREATE TABLE notes (id INTEGER, body TEXT);');
    await expect(readLightroomCatalog(bytes)).rejects.toThrow('Not a Lightroom catalog');
  });

  it('throws a clear error for bytes that are not SQLite', async () => {
    const junk = new Uint8Array(4096).map((_, i) => (i * 37 + 11) % 256);
    await expect(readLightroomCatalog(junk)).rejects.toThrow(/Could not open the catalog as a SQLite database/);
  });

  it('does not mutate the input bytes', async () => {
    const bytes = await buildDb(BASE_SCHEMA);
    const before = Array.from(bytes);
    await readLightroomCatalog(bytes);
    expect(Array.from(bytes)).toEqual(before);
  });
});

describe('matchPhoto', () => {
  it('matches case-insensitively, by path, and by basename fallback', async () => {
    const { cat } = await readFixture(BASE_SCHEMA);
    const index = indexByFileName(cat);
    expect(matchPhoto(index, 'img_0001.cr3')?.extension).toBe('CR3');
    expect(matchPhoto(index, 'C:\\exports\\IMG_0002.nef')?.baseName).toBe('IMG_0002');
    expect(matchPhoto(index, 'IMG_0001.jpg')?.meta.rating).toBe(5);
    expect(matchPhoto(index, 'IMG_9999.jpg')).toBeUndefined();
    expect(matchPhoto(index, '')).toBeUndefined();
  });

  it('prefers an exact file name over a basename fallback', () => {
    const photo = (extension: string, rating: number) => ({
      baseName: 'IMG_1', extension, folderPath: '', meta: { rating },
    });
    const index = indexByFileName({ photos: [photo('CR3', 1), photo('JPG', 2)] });
    expect(matchPhoto(index, 'img_1.jpg')?.meta.rating).toBe(2);
    expect(matchPhoto(index, 'img_1.tif')?.meta.rating).toBe(1);
  });
});
