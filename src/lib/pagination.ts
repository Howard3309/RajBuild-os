export const PAGE_SIZE = 25;

export type PageQuery = Record<string, string | string[] | undefined>;
export type Page<T> = { rows: T[]; page: number; total: number };
type RangeReader<T> = (start: number, end: number) => PromiseLike<{
  data: T[] | null;
  count: number | null;
  error: { code: string } | null;
  status: number;
}>;

export function pageNumber(value: PageQuery[string]) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page * PAGE_SIZE) ? page : 1;
}

// PostgREST may cap a response below the requested range. Continue at the
// actual offset returned. Callers must order by a stable unique key last.
async function readRange<T>(read: RangeReader<T>, offset: number, limit?: number): Promise<Page<T>> {
  const rows: T[] = [];
  let total = 0;
  do {
    const start = offset + rows.length;
    const end = limit === undefined ? start + 499 : offset + limit - 1;
    const result = await read(start, end);
    // A saved URL can outlive rows or refer to another workspace's page.
    if (offset && !rows.length && result.status === 416) return readRange(read, 0, limit);
    if (result.error || !result.data || result.count === null) throw new Error("Could not load register");
    total = result.count;
    if (offset && !rows.length && offset >= total) return readRange(read, 0, limit);
    if (!result.data.length && start < total) throw new Error("Incomplete register response");
    rows.push(...result.data);
  } while (offset + rows.length < total && (limit === undefined || rows.length < limit));
  return { rows, total, page: offset / PAGE_SIZE + 1 };
}

export function registerPage<T>(value: PageQuery[string], read: RangeReader<T>) {
  return readRange(read, (pageNumber(value) - 1) * PAGE_SIZE, PAGE_SIZE);
}

// Only for lightweight lookup options, independent of the visible register page.
export async function allOptions<T>(read: RangeReader<T>) {
  return (await readRange(read, 0)).rows;
}
