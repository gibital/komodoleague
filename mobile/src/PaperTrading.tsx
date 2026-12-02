import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import Slider from '@react-native-community/slider';
import CreatureView from './CreatureView';

type Entry = { id: string; tournamentId: string; startsAtMs: number; endsAtMs: number; allocations: { mint: string; basisPoints: number }[]; portfolio: null | { selectedMints: string[]; balances: Record<string, string> } };
type Quote = { snapshotId: string; outputUnits: string; expiresAtMs: number; feeBps: number; inputMint: string; outputMint: string; inputUnits: string };
type Standing = { rank: number; owner: string; returnBps: string };
type Winner = { rank: number; wallet: string; commitmentSha256: string; evolution: { traits: string[] } };
type Creature = { input: { snapshots: { time: number; valueCents: number }[] }; evolution: { version: number; returnBps: number; volatilityBps: number; maxDrawdownBps: number; traits: string[] } };
type Schedule = { id: string; dueAtMs: number; expiresAtMs: number; status: string; inputMint: string; outputMint: string; inputUnits: string; minOutputUnits: string };
type Strategy = { id: string; status: string; inputMint: string; outputMint: string; inputUnits: string; spentUnits: string; maxInputUnits: string; tradeCount: number; maxTrades: number; expiresAtMs: number };
type Rebalance = { snapshotId: string; requestId: string; digest: string; expiresAtMs: number; targets: { mint: string; basisPoints: number }[]; projectedBalances: Record<string, string>; plannedTrades: { id: string; inputMint: string; outputMint: string; inputUnits: string; outputUnits: string; feeBps: number }[] };
const names: Record<string, string> = { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC', So11111111111111111111111111111111111111112: 'SOL', SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3: 'SKR' };
function symbol(mint: string) { return names[mint] || `${mint.slice(0, 4)}…${mint.slice(-4)}`; }
function units(value: string): string | null {
  const match = /^(\d{1,20})(?:\.(\d{0,6}))?$/.exec(value.trim());
  if (!match) return null;
  const result = BigInt(match[1]) * 1000000n + BigInt((match[2] || '').padEnd(6, '0'));
  return result > 0n ? result.toString() : null;
}
function format(value: string) {
  const n = BigInt(value), whole = n / 1000000n, fraction = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
function formatReturn(value: string) {
  const n = BigInt(value), abs = n < 0n ? -n : n;
  return `${n < 0n ? '-' : '+'}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}%`;
}
function priceE18(value: string): string | null {
  const match = /^(\d{1,11})(?:\.(\d{0,18}))?$/.exec(value.trim());
  if (!match) return null;
  const result = BigInt(match[1]) * 10n ** 18n + BigInt((match[2] || '').padEnd(18, '0'));
  return result > 0n && result < 10n ** 29n ? result.toString() : null;
}
export default function PaperTrading({ apiUrl, token }: { apiUrl: string; token: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [inputMint, setInputMint] = useState('');
  const [outputMint, setOutputMint] = useState('');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [standings, setStandings] = useState<Standing[] | null>(null);
  const [winners, setWinners] = useState<Winner[] | null>(null);
  const [creature, setCreature] = useState<Creature | null>(null);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [delayMinutes, setDelayMinutes] = useState(5);
  const [targetPrice, setTargetPrice] = useState('');
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [rebalance, setRebalance] = useState<Rebalance | null>(null);
  async function call(path: string, body?: unknown) {
    const response = await fetch(`${apiUrl}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const json = await response.json();
    if (!response.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Request failed.');
    return json;
  }
  async function refresh() {
    setBusy(true); setStatus('Loading entries…'); setQuote(null); setCreature(null); setStandings(null); setWinners(null); setSchedules([]); setStrategies([]); setRebalance(null);
    try { const data = await call('/v1/entries'); setEntries(data.entries); setEntry(null); setStatus(data.entries.length ? 'Choose an entry.' : 'No entries yet.'); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Could not load entries.'); }
    finally { setBusy(false); }
  }
  function selectEntry(value: Entry) {
    setEntry(value); setQuote(null); setStandings(null); setWinners(null); setCreature(null); setSchedules([]); setStrategies([]); setRebalance(null); setStatus('');
    setWeights(Object.fromEntries(value.allocations.map(item => [item.mint, item.basisPoints])));
    setInputMint(value.portfolio?.selectedMints[0] || ''); setOutputMint(value.portfolio?.selectedMints[1] || ''); setAmount('');
  }
  async function loadCreature() {
    if (!entry) return;
    setBusy(true); setStatus('Loading recorded evolution…');
    try {
      const data = await call(`/v1/creatures/${encodeURIComponent(entry.id)}`);
      if (data.mode !== 'paper' || !Array.isArray(data.evolution?.traits) || !Array.isArray(data.input?.snapshots)) throw new Error('Invalid creature data.');
      setCreature(data); setStatus('');
    } catch { setCreature(null); setStatus('Creature data is not available yet.'); }
    finally { setBusy(false); }
  }
  async function loadLeaderboard() {
    if (!entry) return;
    setBusy(true); setStatus('Loading historical leaderboard…');
    try {
      const data = await call(`/v1/leaderboards/${encodeURIComponent(entry.tournamentId)}`);
      if (data.mode !== 'paper' || !Array.isArray(data.standings)) throw new Error('Invalid leaderboard response.');
      setStandings(data.standings); setStatus('');
    } catch { setStandings(null); setStatus('Leaderboard is not available yet.'); }
    finally { setBusy(false); }
  }
  async function loadWinners() {
    if (!entry) return;
    setBusy(true); setStatus('Loading frozen winner traits…');
    try {
      const data = await call(`/v1/leaderboards/${encodeURIComponent(entry.tournamentId)}/winners`);
      if (data.mode !== 'paper' || !Array.isArray(data.artifacts) || !data.artifacts.every((item: Winner) => typeof item.wallet === 'string' && typeof item.commitmentSha256 === 'string' && Array.isArray(item.evolution?.traits))) throw new Error('Invalid winner data.');
      setWinners(data.artifacts); setStatus('');
    } catch { setWinners(null); setStatus('Frozen winner traits are not available yet.'); }
    finally { setBusy(false); }
  }
  async function getQuote() {
    const inputUnits = units(amount);
    if (!entry || !inputUnits || !inputMint || !outputMint || inputMint === outputMint) { setStatus('Enter an amount and select two different tokens.'); return; }
    setBusy(true); setQuote(null); setStatus('Getting simulated quote…');
    try {
      const data = await call('/v1/paper/quote', { entryId: entry.id, inputMint, outputMint, inputUnits });
      if (data.mode !== 'paper' || typeof data.snapshotId !== 'string' || typeof data.outputUnits !== 'string' || typeof data.expiresAtMs !== 'number' || typeof data.feeBps !== 'number') throw new Error('Invalid quote response.');
      setQuote({ snapshotId: data.snapshotId, outputUnits: data.outputUnits, expiresAtMs: data.expiresAtMs, feeBps: data.feeBps, inputMint, outputMint, inputUnits }); setStatus('Review the simulated quote below.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Quote unavailable.'); }
    finally { setBusy(false); }
  }
  async function trade() {
    if (!entry || !quote) return;
    if (Date.now() >= quote.expiresAtMs) { setQuote(null); setStatus('Quote expired. Request another.'); return; }
    setBusy(true); setStatus('Executing simulated trade…');
    try {
      const data = await call('/v1/paper/trade', { entryId: entry.id, snapshotId: quote.snapshotId, order: { id: Crypto.randomUUID(), inputMint: quote.inputMint, outputMint: quote.outputMint, inputUnits: quote.inputUnits, minOutputUnits: quote.outputUnits } });
      if (data.mode !== 'paper' || !data.entry?.portfolio) throw new Error('Invalid trade response.');
      setEntry(data.entry); setEntries(current => current.map(e => e.id === data.entry.id ? data.entry : e)); setQuote(null); setStatus('Simulated trade recorded.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Trade unavailable.'); }
    finally { setBusy(false); }
  }
  async function loadSchedules() {
    if (!entry) return;
    setBusy(true);
    try { const data = await call(`/v1/paper/schedules?entryId=${encodeURIComponent(entry.id)}`); if (!Array.isArray(data.schedules)) throw new Error(); setSchedules(data.schedules); setStatus(''); }
    catch { setStatus('Could not load schedules.'); }
    finally { setBusy(false); }
  }
  async function createSchedule() {
    if (!entry || !quote) return;
    const now = Date.now(), dueAtMs = now + delayMinutes * 60000, expiresAtMs = Math.min(dueAtMs + 3600000, entry.endsAtMs);
    if (now >= quote.expiresAtMs || dueAtMs >= expiresAtMs) { setQuote(null); setStatus('Quote expired or schedule falls outside the tournament.'); return; }
    setBusy(true);
    try {
      const data = await call('/v1/paper/schedules', { entryId: entry.id, inputMint: quote.inputMint, outputMint: quote.outputMint, inputUnits: quote.inputUnits, minOutputUnits: quote.outputUnits, dueAtMs, expiresAtMs });
      if (data.mode !== 'paper' || !data.schedule?.id) throw new Error();
      setSchedules(current => [data.schedule, ...current]); setQuote(null); setStatus('Simulated trade scheduled. It can be cancelled until execution.');
    } catch { setStatus('Could not schedule this paper trade.'); }
    finally { setBusy(false); }
  }
  async function cancelSchedule(id: string) {
    setBusy(true);
    try { const data = await call('/v1/paper/schedules/cancel', { id }); setSchedules(current => current.map(item => item.id === id ? data.schedule : item)); setStatus('Scheduled trade cancelled.'); }
    catch { setStatus('Could not cancel this schedule; it may have already executed.'); }
    finally { setBusy(false); }
  }
  async function createStrategy() {
    if (!entry || !quote) return;
    const target = priceE18(targetPrice);
    if (!target || Date.now() >= quote.expiresAtMs) { setStatus('Enter a valid positive USD price and request a fresh quote.'); return; }
    setBusy(true);
    try {
      const data = await call('/v1/paper/strategies', { entryId: entry.id, inputMint: quote.inputMint, outputMint: quote.outputMint, inputUnits: quote.inputUnits, minOutputUnits: quote.outputUnits, maxInputUnits: (BigInt(quote.inputUnits) * 3n).toString(), maxTrades: 3, intervalMs: 3600000, expiresAtMs: entry.endsAtMs, rule: { op: 'price', mint: quote.outputMint, comparator: 'lte', priceUsdE18: target } });
      if (data.mode !== 'paper' || !data.strategy?.id) throw new Error();
      setStrategies(current => [data.strategy, ...current]); setQuote(null); setStatus('Paper strategy enabled. You can cancel it at any time.');
    } catch { setStatus('Could not enable the paper strategy. Check the entry and remaining tournament time.'); }
    finally { setBusy(false); }
  }
  async function loadStrategies() {
    if (!entry) return;
    setBusy(true);
    try { const data = await call(`/v1/paper/strategies?entryId=${encodeURIComponent(entry.id)}`); if (!Array.isArray(data.strategies)) throw new Error(); setStrategies(data.strategies); setStatus(''); }
    catch { setStatus('Could not load strategies.'); }
    finally { setBusy(false); }
  }
  async function cancelStrategy(id: string) {
    setBusy(true);
    try { const data = await call('/v1/paper/strategies/cancel', { id }); setStrategies(current => current.map(item => item.id === id ? data.strategy : item)); setStatus('Paper strategy cancelled.'); }
    catch { setStatus('Could not cancel this strategy; refresh its status.'); }
    finally { setBusy(false); }
  }
  async function previewRebalance() {
    if (!entry?.portfolio) return;
    const targets = entry.portfolio.selectedMints.map(mint => ({ mint, basisPoints: weights[mint] ?? 0 }));
    if (targets.reduce((sum, item) => sum + item.basisPoints, 0) !== 10000) { setStatus('Target allocations must total 100%.'); return; }
    setBusy(true); setRebalance(null); setStatus('Calculating paper rebalance…');
    try {
      const data = await call('/v1/paper/rebalance/preview', { entryId: entry.id, targets });
      if (data.mode !== 'paper' || typeof data.snapshotId !== 'string' || typeof data.requestId !== 'string' || typeof data.digest !== 'string' || typeof data.expiresAtMs !== 'number' || !Array.isArray(data.plannedTrades)) throw new Error();
      setRebalance({ ...data, targets }); setStatus('Review the projected paper trades.');
    } catch { setStatus('Rebalance preview unavailable. Check price freshness and allocations.'); }
    finally { setBusy(false); }
  }
  async function commitRebalance() {
    if (!entry || !rebalance) return;
    if (Date.now() >= rebalance.expiresAtMs) { setRebalance(null); setStatus('Preview expired. Request a new one.'); return; }
    setBusy(true);
    try {
      const data = await call('/v1/paper/rebalance/commit', { entryId: entry.id, snapshotId: rebalance.snapshotId, requestId: rebalance.requestId, digest: rebalance.digest, targets: rebalance.targets });
      if (data.mode !== 'paper' || !data.entry?.portfolio) throw new Error();
      setEntry(data.entry); setEntries(current => current.map(item => item.id === data.entry.id ? data.entry : item)); setRebalance(null); setStatus('Paper rebalance recorded.');
    } catch { setRebalance(null); setStatus('Rebalance could not be applied. Refresh the entry and preview again.'); }
    finally { setBusy(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Paper trading</Text><Text style={styles.copy}>Simulated balances only. No tokens move on-chain.</Text>
    <TouchableOpacity accessibilityRole="button" onPress={refresh} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Load my entries</Text></TouchableOpacity>
    {entries.map(item => <TouchableOpacity accessibilityRole="button" key={item.id} disabled={busy} onPress={() => selectEntry(item)} style={styles.option}><Text style={styles.text}>{item.tournamentId} · {item.portfolio ? 'Activated' : 'Pending start'}</Text></TouchableOpacity>)}
    {entry?.portfolio && <>
      <Text style={styles.heading}>Balances</Text>{entry.portfolio.selectedMints.map(mint => <Text key={mint} style={styles.copy}>{symbol(mint)} · {format(entry.portfolio!.balances[mint])} ({mint.slice(0, 8)}…)</Text>)}
      <Text style={styles.heading}>Rebalance allocations</Text><Text style={styles.copy}>Sliders start at your original targets. Adjust them to total 100%, then review the simulated trades; fees and rounding may leave small differences from the targets.</Text>
      {entry.portfolio.selectedMints.map(mint => <View key={mint}><Text style={styles.copy}>{symbol(mint)} · {((weights[mint] ?? 0) / 100).toFixed(2)}%</Text><Slider accessibilityLabel={`${symbol(mint)} target allocation`} disabled={busy} minimumValue={0} maximumValue={10000} step={1} value={weights[mint] ?? 0} minimumTrackTintColor="#c1ee97" maximumTrackTintColor="#536b58" onValueChange={value => { setWeights(current => ({ ...current, [mint]: value })); setRebalance(null); }} /></View>)}
      <Text style={styles.copy}>Target total: {(Object.values(weights).reduce((sum, value) => sum + value, 0) / 100).toFixed(2)}%</Text>
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => { const cash = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'; const others = Object.entries(weights).filter(([mint]) => mint !== cash).reduce((sum, [, value]) => sum + value, 0); if (others > 10000) { setStatus('Other targets exceed 100%.'); return; } setWeights(current => ({ ...current, [cash]: 10000 - others })); setRebalance(null); }} style={styles.button}><Text style={styles.buttonText}>Set USDC to remainder</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" onPress={previewRebalance} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Preview paper rebalance</Text></TouchableOpacity>
      {rebalance && <><Text style={styles.copy}>{rebalance.plannedTrades.length ? 'Projected paper trades (0.30% fee per trade):' : 'No trades are needed at this precision.'}</Text>{rebalance.plannedTrades.map(item => <Text style={styles.copy} key={item.id}>Sell {format(item.inputUnits)} {symbol(item.inputMint)} → {format(item.outputUnits)} {symbol(item.outputMint)}</Text>)}<Text style={styles.copy}>Preview expires {new Date(rebalance.expiresAtMs).toLocaleTimeString()}. Projected balances:</Text>{entry.portfolio.selectedMints.map(mint => <Text style={styles.copy} key={mint}>{symbol(mint)} · {format(rebalance.projectedBalances[mint])}</Text>)}<TouchableOpacity accessibilityRole="button" onPress={commitRebalance} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Confirm paper rebalance</Text></TouchableOpacity></>}
      <Text style={styles.heading}>Sell</Text><View style={styles.wrap}>{entry.portfolio.selectedMints.map(mint => <TouchableOpacity key={mint} disabled={busy} onPress={() => { setInputMint(mint); setQuote(null); }} style={[styles.chip, inputMint === mint && styles.active]}><Text style={inputMint === mint ? styles.buttonText : styles.text}>{symbol(mint)}</Text></TouchableOpacity>)}</View>
      <Text style={styles.heading}>Buy</Text><View style={styles.wrap}>{entry.portfolio.selectedMints.map(mint => <TouchableOpacity key={mint} disabled={busy} onPress={() => { setOutputMint(mint); setQuote(null); }} style={[styles.chip, outputMint === mint && styles.active]}><Text style={outputMint === mint ? styles.buttonText : styles.text}>{symbol(mint)}</Text></TouchableOpacity>)}</View>
      <TextInput accessibilityLabel="Amount to sell" editable={!busy} value={amount} onChangeText={v => { setAmount(v); setQuote(null); }} keyboardType="decimal-pad" placeholder="Amount to sell" placeholderTextColor="#82978b" style={styles.input} />
      <TouchableOpacity accessibilityRole="button" onPress={getQuote} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Get paper quote</Text></TouchableOpacity>
      {quote && <><Text style={styles.copy}>Receive {format(quote.outputUnits)} {symbol(quote.outputMint)} · fee {(quote.feeBps / 100).toFixed(2)}% · expires {new Date(quote.expiresAtMs).toLocaleTimeString()}</Text><TouchableOpacity accessibilityRole="button" onPress={trade} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Confirm simulated trade</Text></TouchableOpacity><Text style={styles.heading}>Or schedule this trade</Text><Text style={styles.copy}>The quoted output becomes the minimum. The worker retries for up to one hour; the schedule expires if it cannot execute.</Text><View style={styles.wrap}>{[5, 60].map(minutes => <TouchableOpacity key={minutes} disabled={busy} onPress={() => setDelayMinutes(minutes)} style={[styles.chip, delayMinutes === minutes && styles.active]}><Text style={delayMinutes === minutes ? styles.buttonText : styles.text}>{minutes === 5 ? 'In 5 minutes' : 'In 1 hour'}</Text></TouchableOpacity>)}</View><TouchableOpacity accessibilityRole="button" onPress={createSchedule} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Schedule simulated trade</Text></TouchableOpacity></>}
      <TouchableOpacity accessibilityRole="button" onPress={loadSchedules} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Load scheduled trades</Text></TouchableOpacity>
      {schedules.map(job => <View key={job.id} style={styles.option}><Text style={styles.text}>{format(job.inputUnits)} {symbol(job.inputMint)} → minimum {format(job.minOutputUnits)} {symbol(job.outputMint)}</Text><Text style={styles.copy}>{job.status} · {new Date(job.dueAtMs).toLocaleString()}</Text>{job.status === 'pending' && <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => cancelSchedule(job.id)}><Text style={styles.copy}>Cancel schedule</Text></TouchableOpacity>}</View>)}
      {quote && <><Text style={styles.heading}>Or automate a price rule</Text><Text style={styles.copy}>Buy {symbol(quote.outputMint)} when its USD price is at or below your threshold. Checks hourly; at most three trades. Each trade spends {format(quote.inputUnits)} {symbol(quote.inputMint)} and requires at least {format(quote.outputUnits)} {symbol(quote.outputMint)}. Stops at tournament end.</Text><TextInput accessibilityLabel="Maximum buy token price in US dollars" editable={!busy} value={targetPrice} onChangeText={setTargetPrice} keyboardType="decimal-pad" placeholder="Maximum price in USD" placeholderTextColor="#82978b" style={styles.input} /><TouchableOpacity accessibilityRole="button" onPress={createStrategy} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Enable paper strategy</Text></TouchableOpacity></>}
      <TouchableOpacity accessibilityRole="button" onPress={loadStrategies} disabled={busy} style={styles.button}><Text style={styles.buttonText}>Load paper strategies</Text></TouchableOpacity>
      {strategies.map(job => <View key={job.id} style={styles.option}><Text style={styles.text}>{symbol(job.inputMint)} → {symbol(job.outputMint)} · {job.status}</Text><Text style={styles.copy}>Trades {job.tradeCount}/{job.maxTrades} · spent {format(job.spentUnits)} / {format(job.maxInputUnits)} {symbol(job.inputMint)}</Text>{job.status === 'active' && <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => cancelStrategy(job.id)}><Text style={styles.copy}>Cancel strategy</Text></TouchableOpacity>}</View>)}
    </>}
    {entry && !entry.portfolio && <Text style={styles.copy}>This entry has not been activated. A start snapshot is required.</Text>}
    {entry?.portfolio && <TouchableOpacity accessibilityRole="button" onPress={loadCreature} disabled={busy} style={styles.button}><Text style={styles.buttonText}>View my Komodo</Text></TouchableOpacity>}
    {creature && <><CreatureView hatched traits={creature.evolution.traits} /><Text style={styles.heading}>Recorded evolution · v{creature.evolution.version}</Text><Text style={styles.copy}>{creature.input.snapshots.length} recorded snapshot(s) · Return {(creature.evolution.returnBps / 100).toFixed(2)}% · Maximum drawdown {(creature.evolution.maxDrawdownBps / 100).toFixed(2)}%</Text><Text style={styles.copy}>{creature.evolution.traits.length ? creature.evolution.traits.join(' · ') : 'No mutations unlocked yet.'}</Text></>}
    {entry && <TouchableOpacity accessibilityRole="button" onPress={loadLeaderboard} disabled={busy} style={styles.button}><Text style={styles.buttonText}>View historical leaderboard</Text></TouchableOpacity>}
    {standings && <><Text style={styles.heading}>Final standings · simulated</Text>{standings.slice(0, 10).map(row => <Text key={row.owner} style={styles.copy}>#{row.rank} · {row.owner.slice(0, 6)}…{row.owner.slice(-4)} · {formatReturn(row.returnBps)}</Text>)}</>}
    {entry && <TouchableOpacity accessibilityRole="button" onPress={loadWinners} disabled={busy} style={styles.button}><Text style={styles.buttonText}>View frozen winner traits</Text></TouchableOpacity>}
    {winners && <><Text style={styles.heading}>Winner traits · simulated</Text><Text style={styles.copy}>Traits are frozen for later rendering. No NFT has been minted.</Text>{winners.map(winner => <View key={winner.wallet}><Text style={styles.text}>#{winner.rank} · {winner.wallet.slice(0, 6)}…{winner.wallet.slice(-4)}</Text><Text style={styles.copy}>{winner.evolution.traits.join(' · ') || 'Base appearance'}</Text><Text style={styles.copy}>Record: {winner.commitmentSha256.slice(0, 16)}…</Text></View>)}</>}
    {!!status && <Text style={styles.copy}>{status}</Text>}
  </View>;
}
const styles = StyleSheet.create({ card: { backgroundColor: '#152720', borderColor: '#30473a', borderWidth: 1, borderRadius: 20, padding: 20, marginTop: 30 }, title: { color: '#f3f5e7', fontWeight: '800', fontSize: 20 }, copy: { color: '#a6b9a8', fontSize: 12, lineHeight: 19, marginTop: 9 }, heading: { color: '#d8ecd0', fontWeight: '700', marginTop: 16 }, button: { backgroundColor: '#c1ee97', borderRadius: 10, padding: 12, marginTop: 14, alignSelf: 'flex-start' }, buttonText: { color: '#132018', fontWeight: '700' }, option: { paddingVertical: 12, borderBottomWidth: 1, borderColor: '#34483d' }, text: { color: '#e1eddf', fontSize: 12 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }, chip: { borderWidth: 1, borderColor: '#536b58', borderRadius: 10, padding: 9 }, active: { backgroundColor: '#c1ee97' }, input: { borderColor: '#536b58', borderWidth: 1, borderRadius: 10, color: '#f2f4e9', padding: 12, marginTop: 14 } });
