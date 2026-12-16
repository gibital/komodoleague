// Jupiter Swap v2 /build adapter. A quote can supply only a direct venue and
// pool accounts. The vault constructs the CPI and always uses its own custody.
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { PublicKey } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = local('@solana/spl-token');
const seats = require('./seats.cjs');
const { JUPITER, EVENT, ORCA, WHIRLPOOL } = seats;
const routeTag = Buffer.from([229, 23, 203, 151, 122, 227, 173, 42]);
const routeV2Tag = Buffer.from([187, 100, 250, 204, 49, 196, 175, 20]);
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const max = (1n << 64n) - 1n;
function check(ok) {
  if (!ok) throw Error('Unsupported Jupiter route');
}
function units(s) {
  check(typeof s === 'string' && /^[1-9][0-9]{0,19}$/.test(s) && BigInt(s) <= max);
  return BigInt(s);
}
function decode(build, { seat, input, output, amount, inputProgram = TOKEN_PROGRAM_ID, outputProgram = TOKEN_PROGRAM_ID }) {
  const token2022 = [inputProgram, outputProgram].some(p => p.equals(TOKEN_2022_PROGRAM_ID));
  check([inputProgram, outputProgram].every(p => p.equals(TOKEN_PROGRAM_ID) || p.equals(TOKEN_2022_PROGRAM_ID)));
  const ix = build.swapInstruction;
  check(
    ix?.programId === JUPITER.toString() &&
      Array.isArray(ix.accounts) &&
      ix.accounts.length <= 26 &&
      typeof ix.data === 'string' &&
      ix.data.length <= 80,
  );
  const bytes = Buffer.from(ix.data, 'base64');
  check(bytes.toString('base64') === ix.data);
  const v2 = bytes.subarray(0, 8).equals(routeV2Tag);
  check(v2 || bytes.subarray(0, 8).equals(routeTag));
  const start = v2 ? 30 : 8;
  check(bytes.length >= 35 && bytes.readUInt32LE(start) === 1);
  let at = start + 4;
  const kind = bytes[at++];
  check([3, 17, 47].includes(kind) && (!token2022 || kind === 47));
  const direction = kind === 3 ? 0 : bytes[at++];
  check(direction === 0 || direction === 1);
  const aToB = Boolean(direction);
  if (kind === 47) check(bytes[at++] === 0);
  if (v2) {
    check(bytes.readUInt16LE(at) === 10000);
    at += 2;
  } else check(bytes[at++] === 100);
  check(bytes[at++] === 0 && bytes[at++] === 1 && bytes.length === at + (v2 ? 0 : 19));
  const terms = v2 ? 8 : at;
  const received = units(build.outAmount);
  check(
    bytes.readBigUInt64LE(terms) === amount &&
      bytes.readBigUInt64LE(terms + 8) === received &&
      bytes.readUInt16LE(terms + 16) === 100,
  );
  check(bytes.subarray(terms + 18, terms + (v2 ? 22 : 19)).every((b) => b === 0));
  check(
    build.swapMode === 'ExactIn' &&
      build.slippageBps === 100 &&
      build.inputMint === input.toString() &&
      build.outputMint === output.toString() &&
      units(build.inAmount) === amount &&
      !input.equals(output),
  );
  check(Array.isArray(build.routePlan) && build.routePlan.length === 1);
  const step = build.routePlan[0],
    info = step.swapInfo;
  check(
    (step.bps ?? step.percent * 100) === 10000 &&
      !step.candidateSwaps &&
      info.inputMint === build.inputMint &&
      info.outputMint === build.outputMint &&
      info.inAmount === build.inAmount &&
      info.outAmount === build.outAmount,
  );
  const minimum = units(build.otherAmountThreshold);
  check(minimum >= (received * 99n) / 100n && minimum <= received);
  const impact = build.priceImpactPct;
  check(
    typeof impact === 'string' && /^-?\d+(\.\d+)?$/.test(impact) && Math.abs(Number(impact)) <= 0.02,
  );
  const keys = ix.accounts.map((a) => {
    check(
      typeof a.pubkey === 'string' &&
        typeof a.isSigner === 'boolean' &&
        typeof a.isWritable === 'boolean' &&
        (!a.isSigner || a.pubkey === seat.toString()),
    );
    return new PublicKey(a.pubkey);
  });
  check(ix.accounts[v2 ? 0 : 1]?.isSigner);
  const source = getAssociatedTokenAddressSync(input, seat, true, inputProgram);
  const destination = seats.asset(seat, output);
  const destATA = getAssociatedTokenAddressSync(output, seat, true, outputProgram);
  const dest = keys[v2 ? 2 : 3],
    optional = keys[v2 ? 7 : 4];
  check(dest.equals(destination) || (dest.equals(destATA) && optional.equals(destination)));
  check(optional.equals(JUPITER) || optional.equals(destination));
  const prefix = v2
    ? [seat, source, dest, input, output, inputProgram, outputProgram, optional, EVENT, JUPITER]
    : [TOKEN_PROGRAM_ID, seat, source, dest, optional, output, token2022 ? TOKEN_2022_PROGRAM_ID : JUPITER, EVENT, JUPITER];
  check(prefix.every((k, i) => k.equals(keys[i])));
  const accounts = keys.slice(prefix.length);
  const pool = new PublicKey(info.ammKey);
  const venue = kind === 3 ? ORCA : WHIRLPOOL;
  const [left, right, mintA, mintB] = aToB
    ? [source, dest, input, output]
    : [dest, source, output, input];
  // Account positions follow the Jupiter DEX interfaces IDL. Only variable
  // market accounts survive. The source ATA is replaced with the seat PDA.
  const layout =
    kind === 3
      ? [venue, TOKEN_PROGRAM_ID, pool, null, seat, source, null, null, dest, null, null]
      : kind === 17
        ? [venue, TOKEN_PROGRAM_ID, seat, pool, left, null, right, null, null, null, null, null]
        : [
            venue,
            aToB ? inputProgram : outputProgram,
            aToB ? outputProgram : inputProgram,
            memo,
            seat,
            pool,
            mintA,
            mintB,
            left,
            null,
            right,
            null,
            null,
            null,
            null,
            null,
          ];
  check(accounts.length === layout.length && layout.every((k, i) => !k || k.equals(accounts[i])));
  const extra = accounts.filter((_, i) => !layout[i]);
  check(
    extra.every(
      (k) =>
        ![seat, source, destination, destATA, seats.asset(seat, input), JUPITER, seats.VAULT].some((x) =>
          x.equals(k),
        ),
    ),
  );
  if (kind === 47) extra.push(memo);
  return {
    route: { input, output, pool, venue, extra, kind, v2, aToB, token2022 },
    received,
    minimum: minimum > received - received / 100n ? minimum : received - received / 100n,
  };
}
// Network access is explicit. No RPC, signing or execution endpoints. Local
// rooms never submit player addresses to Jupiter. Use a captured transport in tests.
async function buildSwap(request, { transport, apiKey, maxAccounts = 24, impactLimit = 0.02 }) {
  const { seat, input, output, amount, signer, generation = 0n } = request;
  check(typeof amount === 'bigint' && amount > 0n && amount <= max && !input.equals(output));
  const url = new URL('https://api.jup.ag/swap/v2/build');
  url.search = new URLSearchParams({
    inputMint: input.toString(),
    outputMint: output.toString(),
    amount: String(amount),
    taker: seat.toString(),
    destinationTokenAccount: seats.asset(seat, output).toString(),
    wrapAndUnwrapSol: 'false',
    dynamicSwap: 'false',
    dexes: 'Orca V2,Whirlpool',
    slippageBps: '100',
    maxAccounts: String(maxAccounts),
  }).toString();
  const response = await transport(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: apiKey ? { 'x-api-key': apiKey } : {},
  });
  if (!response.ok) {
    if (response.status === 400) {
      const error = (await response.json().catch(() => null))?.error;
      if (error === 'No routes found' || error === 'Insufficient liquidity') throw Error(error);
    }
    throw Error('Jupiter quote unavailable');
  }
  const body = await response.json();
  if (impactLimit < 0.02 && Math.abs(Number(body.priceImpactPct)) > impactLimit) throw Error('Price impact too high');
  const { route, received, minimum } = decode(body, request);
  // Never return raw instructions, setup/cleanup, lookup tables or a fee payer.
  return {
    instruction: seats.swap(signer, seat, route, amount, minimum, generation),
    received,
    minimum,
    pool: route.pool,
    venue: route.venue,
  };
}
module.exports = { buildSwap };
