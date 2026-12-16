export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// Integer tenths of SOL. Only the bidder's own locally opened receipts inform shortcuts.
export function bidPresets({format, guided, mine}, previous, limit, read) {
  if (limit <= previous) return [];
  let amounts;
  if (previous) {
    // Round each raise up to the next valid tick. Omit unaffordable totals below.
    amounts = [25, 50, 100].map(percent => previous + Math.ceil(previous * percent / 100));
  } else {
    let highest = 0;
    for (const bid of mine) {
      const ticks = read(bid)?.ticks;
      if (Number.isSafeInteger(ticks)) highest = Math.max(highest, ticks);
    }
    if (highest) {
      const base = Math.min(highest, limit);
      amounts = [Math.floor(base / 4), Math.floor(base / 2), base];
    } else {
      amounts = format ? [10, 20, 30] : guided ? [10, 100, 500] : [10, 50, 100];
    }
  }
  return [...new Set(amounts)].filter(ticks => ticks > previous && ticks <= limit);
}
export function parseTicks(value, limit) {
  const match = /^(0|[1-9][0-9]{0,8})(?:[.,]([0-9]))?$/.exec(value.trim());
  if (!match) return null;
  const n = Number(match[1]) * 10 + Number(match[2] || 0);
  return n >= 1 && n <= limit ? n : null;
}
let compiled;
// Supply only private stdin, output and browser entropy to the Rust prover.
// Each invocation has fresh memory. There are no files, environment or network.
export async function proveLock(input, wasm) {
  const module = wasm ?? (await (compiled ??= WebAssembly.compileStreaming(fetch('/prover.wasm'))));
  const source = new TextEncoder().encode(JSON.stringify(input));
  let cursor = 0,
    output = '';
  const view = () => new DataView(instance.exports.memory.buffer);
  const bytes = (p, n) => new Uint8Array(instance.exports.memory.buffer, p, n);
  const store = (p, n) => view().setUint32(p, n, true);
  function io(read, fd, vec, n, actual) {
    let total = 0;
    for (let i = 0; i < n; i++) {
      const p = view().getUint32(vec + i * 8, true),
        size = view().getUint32(vec + i * 8 + 4, true);
      if (read) {
        const slice = source.subarray(cursor, cursor + size);
        bytes(p, slice.length).set(slice);
        cursor += slice.length;
        total += slice.length;
      } else {
        if (fd === 1) output += new TextDecoder().decode(bytes(p, size));
        total += size;
      }
    }
    store(actual, total);
    return 0;
  }
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      random_get(p, n) {
        crypto.getRandomValues(bytes(p, n));
        return 0;
      },
      environ_sizes_get(p, n) {
        store(p, 0);
        store(n, 0);
        return 0;
      },
      environ_get() {
        return 0;
      },
      fd_read: (...args) => io(true, ...args),
      fd_write: (...args) => io(false, ...args),
      proc_exit() {
        throw Error('Unable to prove this bid. Check your available balance.');
      },
    },
  });
  try {
    instance.exports._start();
    return JSON.parse(output);
  } finally {
    source.fill(0);
    new Uint8Array(instance.exports.memory.buffer).fill(0);
  }
}
export async function seal(state, id, ticks, read, wasm) {
  const previous = state.mine.find((x) => x.id === id);
  const wallet = state.latest
    ? read({ digest: state.latest })
    : { free: state.funded, mask: '00'.repeat(32) };
  const old = previous ? read(previous) : { ticks: 0 };
  if (!wallet || !old)
    throw Error('Original browser data required to raise or bid. Existing bids will settle automatically.');
  // Older rehearsal servers have no per-submission fee.
  const fee = state.feeTicks ?? 0;
  const delta = ticks - old.ticks;
  if (!Number.isSafeInteger(delta) || delta <= 0 || delta + fee > wallet.free)
    throw Error('Check your available balance.');
  const { range, validity, mask, shares } = await proveLock(
    {
      op: 'lock',
      season: state.season,
      owner: state.owner,
      id,
      order: previous?.order ?? 0,
      reader: state.reader,
      parties: state.parties,
      free: wallet.free - fee,
      mask: wallet.mask,
      delta,
    },
    wasm,
  );
  const digest = hex(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(range + validity))),
  );
  return {
    record: { digest, mask, ticks, free: wallet.free - delta - fee },
    request: { id, previous: state.latest, range, validity, ...(shares && { shares }) },
  };
}
