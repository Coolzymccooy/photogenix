/**
 * Read an Adobe Lightroom Classic catalog (.lrcat, SQLite) and return the photographer's metadata per photo:
 * rating, colour label, pick/reject, keywords, caption, creator and copyright.
 *
 * The catalog schema changes between Lightroom versions, so every optional table and column is checked
 * (sqlite_master / PRAGMA table_info) and skipped when missing. Only `Adobe_images` and `AgLibraryFile`
 * are required. Virtual copies (`Adobe_images.masterImage` set) are skipped: they share the master's file,
 * so only the master's metadata is returned for that file.
 */
import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import type { ColorTag } from '../library';
import type { PortableMetadata } from './types';

export interface LightroomPhoto {
  readonly baseName: string;
  readonly extension: string;
  readonly folderPath: string;
  readonly meta: PortableMetadata;
}

export interface LightroomCatalog {
  readonly photos: readonly LightroomPhoto[];
}

export interface ReadCatalogOptions {
  /** Maps a sql.js file name (sql-wasm.wasm) to its URL. Needed in the browser; Node resolves it itself. */
  readonly locateWasm?: (file: string) => string;
}

type Row = Readonly<Record<string, SqlValue>>;

const NOT_LIGHTROOM = 'Not a Lightroom catalog';
const COLOR_TAGS: readonly ColorTag[] = ['red', 'orange', 'yellow', 'green', 'blue', 'pink', 'purple'];

let sqlPromise: Promise<SqlJsStatic> | undefined;

function loadSql(locateWasm?: (file: string) => string): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const config = locateWasm ? { locateFile: locateWasm } : undefined;
    sqlPromise = initSqlJs(config).catch((err: unknown) => {
      sqlPromise = undefined;
      throw new Error(`Could not load the SQLite engine: ${errorText(err)}`);
    });
  }
  return sqlPromise;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function queryRows(db: Database, sql: string): readonly Row[] {
  const results = db.exec(sql);
  if (results.length === 0) return [];
  const { columns, values } = results[0];
  return values.map((value) => Object.fromEntries(columns.map((col, i) => [col, value[i]])));
}

function listTables(db: Database): ReadonlySet<string> {
  const rows = queryRows(db, "SELECT name FROM sqlite_master WHERE type = 'table'");
  return new Set(rows.map((r) => String(r.name)));
}

function tableColumns(db: Database, tables: ReadonlySet<string>, table: string): ReadonlySet<string> {
  if (!tables.has(table)) return new Set();
  return new Set(queryRows(db, `PRAGMA table_info("${table}")`).map((r) => String(r.name)));
}

function asText(value: SqlValue | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

function asNumber(value: SqlValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function toColorTag(label: string | undefined): ColorTag | undefined {
  const key = label?.trim().toLowerCase();
  return COLOR_TAGS.find((tag) => tag === key);
}

function toRating(value: SqlValue | undefined): number | undefined {
  const n = asNumber(value);
  return n === undefined ? undefined : Math.min(5, Math.max(0, Math.round(n)));
}

function toPick(value: SqlValue | undefined): 'pick' | 'reject' | undefined {
  const n = asNumber(value);
  if (n === undefined) return undefined;
  if (n > 0) return 'pick';
  return n < 0 ? 'reject' : undefined;
}

function joinPath(root: string | undefined, rel: string | undefined): string {
  if (!root) return rel ?? '';
  if (!rel) return root;
  return root.endsWith('/') || root.endsWith('\\') ? root + rel : `${root}/${rel}`;
}

/** The main query: one row per master image with its file, folder and rating/label/pick columns. */
function buildPhotoQuery(db: Database, tables: ReadonlySet<string>): string {
  const img = tableColumns(db, tables, 'Adobe_images');
  const folder = tableColumns(db, tables, 'AgLibraryFolder');
  const root = tableColumns(db, tables, 'AgLibraryRootFolder');
  const hasFolder = folder.has('id_local') && folder.has('pathFromRoot');
  const hasRoot = hasFolder && folder.has('rootFolder') && root.has('absolutePath');
  const optional = (col: string): string => (img.has(col) ? `i.${col}` : 'NULL');
  const select = [
    'i.id_local AS id',
    'f.baseName AS baseName',
    'f.extension AS extension',
    `${hasFolder ? 'fo.pathFromRoot' : 'NULL'} AS pathFromRoot`,
    `${hasRoot ? 'r.absolutePath' : 'NULL'} AS absolutePath`,
    `${optional('rating')} AS rating`,
    `${optional('colorLabels')} AS colorLabels`,
    `${optional('pick')} AS pick`,
  ];
  const joins = [
    'JOIN AgLibraryFile f ON f.id_local = i.rootFile',
    hasFolder ? 'LEFT JOIN AgLibraryFolder fo ON fo.id_local = f.folder' : '',
    hasRoot ? 'LEFT JOIN AgLibraryRootFolder r ON r.id_local = fo.rootFolder' : '',
  ];
  const where = img.has('masterImage') ? 'WHERE i.masterImage IS NULL' : '';
  return `SELECT ${select.join(', ')} FROM Adobe_images i ${joins.join(' ')} ${where} ORDER BY i.id_local`;
}

function readKeywords(db: Database, tables: ReadonlySet<string>): ReadonlyMap<number, readonly string[]> {
  const link = tableColumns(db, tables, 'AgLibraryKeywordImage');
  const kw = tableColumns(db, tables, 'AgLibraryKeyword');
  if (!link.has('image') || !link.has('tag') || !kw.has('name')) return new Map();
  const rows = queryRows(
    db,
    `SELECT ki.image AS image, k.name AS name FROM AgLibraryKeywordImage ki
     JOIN AgLibraryKeyword k ON k.id_local = ki.tag
     WHERE k.name IS NOT NULL ORDER BY ki.image, k.name`,
  );
  const byImage = new Map<number, string[]>();
  for (const row of rows) {
    const name = asText(row.name);
    const image = asNumber(row.image);
    if (name === undefined || image === undefined) continue;
    const list = byImage.get(image) ?? [];
    if (!list.includes(name)) byImage.set(image, [...list, name]);
  }
  return byImage;
}

interface Descriptive {
  readonly caption?: string;
  readonly creator?: string;
  readonly copyright?: string;
}

function readIptc(db: Database, tables: ReadonlySet<string>): ReadonlyMap<number, Descriptive> {
  const iptc = tableColumns(db, tables, 'AgLibraryIPTC');
  const harvested = tableColumns(db, tables, 'AgHarvestedIptcMetadata');
  const creators = tableColumns(db, tables, 'AgInternedIptcCreator');
  const result = new Map<number, Descriptive>();
  const merge = (image: number, extra: Descriptive): void => {
    const defined = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined));
    result.set(image, { ...result.get(image), ...defined });
  };
  if (iptc.has('image')) {
    const col = (name: string): string => (iptc.has(name) ? name : 'NULL');
    const sql = `SELECT image, ${col('caption')} AS caption, ${col('copyright')} AS copyright,
      ${col('creator')} AS creator FROM AgLibraryIPTC`;
    for (const row of queryRows(db, sql)) {
      const image = asNumber(row.image);
      if (image === undefined) continue;
      merge(image, { caption: asText(row.caption), copyright: asText(row.copyright), creator: asText(row.creator) });
    }
  }
  if (harvested.has('image') && harvested.has('creatorDataRef') && creators.has('value')) {
    const sql = `SELECT h.image AS image, c.value AS creator FROM AgHarvestedIptcMetadata h
      JOIN AgInternedIptcCreator c ON c.id_local = h.creatorDataRef`;
    for (const row of queryRows(db, sql)) {
      const image = asNumber(row.image);
      const creator = asText(row.creator);
      if (image !== undefined && creator !== undefined && !result.get(image)?.creator) merge(image, { creator });
    }
  }
  return result;
}

function toPhoto(row: Row, keywords: readonly string[] | undefined, iptc: Descriptive | undefined): LightroomPhoto {
  const meta: PortableMetadata = Object.fromEntries(
    Object.entries({
      rating: toRating(row.rating),
      colorTag: toColorTag(asText(row.colorLabels)),
      pick: toPick(row.pick),
      keywords: keywords && keywords.length > 0 ? keywords : undefined,
      caption: iptc?.caption,
      creator: iptc?.creator,
      copyright: iptc?.copyright,
    }).filter(([, v]) => v !== undefined),
  );
  return {
    baseName: asText(row.baseName) ?? '',
    extension: asText(row.extension) ?? '',
    folderPath: joinPath(asText(row.absolutePath), asText(row.pathFromRoot)),
    meta,
  };
}

function openDatabase(SQL: SqlJsStatic, bytes: Uint8Array): { db: Database; tables: ReadonlySet<string> } {
  let db: Database | undefined;
  try {
    db = new SQL.Database(bytes);
    return { db, tables: listTables(db) };
  } catch (err) {
    db?.close();
    throw new Error(`Could not open the catalog as a SQLite database: ${errorText(err)}`);
  }
}

function readPhotos(db: Database, tables: ReadonlySet<string>): readonly LightroomPhoto[] {
  const keywords = readKeywords(db, tables);
  const iptc = readIptc(db, tables);
  return queryRows(db, buildPhotoQuery(db, tables))
    .filter((row) => asText(row.baseName) !== undefined)
    .map((row) => {
      const id = asNumber(row.id) ?? -1;
      return toPhoto(row, keywords.get(id), iptc.get(id));
    });
}

export async function readLightroomCatalog(
  bytes: Uint8Array,
  opts?: ReadCatalogOptions,
): Promise<LightroomCatalog> {
  const SQL = await loadSql(opts?.locateWasm);
  // sql.js may take ownership of the buffer; hand it a copy so the caller's bytes are never touched.
  const { db, tables } = openDatabase(SQL, new Uint8Array(bytes));
  try {
    if (!tables.has('Adobe_images') || !tables.has('AgLibraryFile')) throw new Error(NOT_LIGHTROOM);
    return { photos: readPhotos(db, tables) };
  } finally {
    db.close();
  }
}

function fileKey(baseName: string, extension: string): string {
  return (extension ? `${baseName}.${extension}` : baseName).toLowerCase();
}

/** Index for matching imported files: key = lowercased "basename.ext"; also a basename-only fallback key. */
export function indexByFileName(cat: LightroomCatalog): ReadonlyMap<string, LightroomPhoto> {
  const full = cat.photos.map((p) => [fileKey(p.baseName, p.extension), p] as const);
  const byBase = cat.photos.map((p) => [p.baseName.toLowerCase(), p] as const);
  const index = new Map<string, LightroomPhoto>();
  // Full names win over basename fallbacks; within each kind the first catalog entry wins.
  for (const [key, photo] of [...full, ...byBase]) {
    if (!index.has(key)) index.set(key, photo);
  }
  return index;
}

export function matchPhoto(index: ReadonlyMap<string, LightroomPhoto>, fileName: string): LightroomPhoto | undefined {
  const name = fileName.split(/[\\/]/).pop()?.trim().toLowerCase() ?? '';
  if (name === '') return undefined;
  const exact = index.get(name);
  if (exact) return exact;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? index.get(name.slice(0, dot)) : undefined;
}
