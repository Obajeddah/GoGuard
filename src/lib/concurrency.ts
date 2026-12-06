/**
 * Run an async task over a list with a fixed number of workers.
 *
 * The delivery loops used to await every recipient one at a time, so one slow
 * mail or push endpoint held up every later family. This keeps a small number
 * of sends in flight without opening hundreds of sockets at once.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const size = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 1));
  const results = new Array<R>(items.length);
  let next = 0;

  const worker = async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]!, index);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, () => worker()),
  );
  return results;
}
