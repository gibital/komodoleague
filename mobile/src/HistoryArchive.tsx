import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import CreatureView from './CreatureView';

type Round = { id: string; bracketUsdc: number; endsAtMs: number };
type Standing = { rank: number; owner: string; returnBps: string };
type Winner = { rank: number; wallet: string; commitmentSha256: string; evolution: { traits: string[] } };
function formatReturn(value: string) {
  const n = BigInt(value), abs = n < 0n ? -n : n;
  return `${n < 0n ? '-' : '+'}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}%`;
}
async function getJson(url: string) { const response = await fetch(url); if (!response.ok) throw new Error('Unavailable'); return response.json(); }
export default function HistoryArchive({ apiUrl }: { apiUrl: string }) {
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [active, setActive] = useState<Round | null>(null);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [winners, setWinners] = useState<Winner[] | null>(null);
  const [winner, setWinner] = useState<Winner | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function load(append = false) {
    if (append && !cursor) return;
    setBusy(true); setMessage('Loading archive…');
    if (!append) { setActive(null); setWinner(null); setRounds(null); }
    try {
      const data = await getJson(`${apiUrl}/v1/leaderboards${append ? `?before=${encodeURIComponent(cursor!)}` : ''}`);
      if (data.mode !== 'paper' || !Array.isArray(data.tournaments) || !(data.nextCursor === null || typeof data.nextCursor === 'string') || !data.tournaments.every((item: Round) => typeof item.id === 'string' && Number.isSafeInteger(item.bracketUsdc) && Number.isSafeInteger(item.endsAtMs))) throw new Error();
      setRounds(current => append ? [...(current || []), ...data.tournaments] : data.tournaments); setCursor(data.nextCursor); setMessage(data.tournaments.length ? '' : 'No settled paper tournaments yet.');
    } catch { setMessage('Archive unavailable. Check the API connection.'); }
    finally { setBusy(false); }
  }
  async function open(round: Round) {
    setBusy(true); setMessage('Loading standings…'); setActive(null); setWinner(null); setWinners(null);
    try {
      const path = `${apiUrl}/v1/leaderboards/${encodeURIComponent(round.id)}`;
      const board = await getJson(path);
      if (board.mode !== 'paper' || !Array.isArray(board.standings) || !board.standings.every((row: Standing) => Number.isSafeInteger(row.rank) && typeof row.owner === 'string' && typeof row.returnBps === 'string' && /^-?\d+$/.test(row.returnBps))) throw new Error();
      const response = await fetch(`${path}/winners`);
      if (response.status === 404) setWinners(null);
      else {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.mode !== 'paper' || !Array.isArray(data.artifacts) || !data.artifacts.every((item: Winner) => Number.isSafeInteger(item.rank) && typeof item.wallet === 'string' && typeof item.commitmentSha256 === 'string' && Array.isArray(item.evolution?.traits) && item.evolution.traits.every((trait: unknown) => typeof trait === 'string'))) throw new Error();
        setWinners(data.artifacts);
      }
      setActive(round); setStandings(board.standings); setMessage('');
    } catch { setMessage('Standings unavailable. Try again.'); }
    finally { setBusy(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Hall of Komodos</Text><Text style={styles.copy}>Historical paper tournaments · simulated performance</Text>
    <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => load()} style={styles.button}><Text style={styles.buttonText}>Load archive</Text></TouchableOpacity>
    {rounds?.map(round => <TouchableOpacity key={round.id} accessibilityRole="button" disabled={busy} onPress={() => open(round)} style={styles.row}><Text style={styles.text}>{round.id}</Text><Text style={styles.copy}>{round.bracketUsdc.toLocaleString('en-US')} test USDC · ended {new Date(round.endsAtMs).toLocaleDateString()}</Text></TouchableOpacity>)}
    {!!cursor && <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => load(true)} style={styles.button}><Text style={styles.buttonText}>Load older tournaments</Text></TouchableOpacity>}
    {active && <><Text style={styles.heading}>{active.id} · final standings</Text>{standings.slice(0, 25).map(row => <Text key={row.owner} style={styles.copy}>#{row.rank} · {row.owner.slice(0, 6)}…{row.owner.slice(-4)} · {formatReturn(row.returnBps)}</Text>)}{standings.length > 25 && <Text style={styles.copy}>Showing the top 25 of {standings.length} entries.</Text>}
      <Text style={styles.heading}>Winner creatures</Text><Text style={styles.copy}>Frozen traits shown with the current prototype renderer. No NFT has been minted.</Text>
      {winners === null ? <Text style={styles.copy}>Winner traits are not available yet.</Text> : winners.map(item => <TouchableOpacity key={item.wallet} accessibilityRole="button" accessibilityState={{ selected: winner?.wallet === item.wallet }} disabled={busy} onPress={() => setWinner(item)} style={styles.row}><Text style={styles.text}>#{item.rank} · {item.wallet.slice(0, 6)}…{item.wallet.slice(-4)}</Text></TouchableOpacity>)}
      {winner && <><CreatureView hatched traits={winner.evolution.traits} /><Text style={styles.copy}>{winner.evolution.traits.join(' · ') || 'Base appearance'}</Text><Text style={styles.copy}>Record: {winner.commitmentSha256.slice(0, 16)}…</Text></>}
    </>}
    {!!message && <Text style={styles.copy}>{message}</Text>}
  </View>;
}
const styles = StyleSheet.create({
  card: { marginTop: 30, backgroundColor: '#132019', borderWidth: 1, borderColor: '#34483d', borderRadius: 18, padding: 18 },
  title: { color: '#f3f5e7', fontSize: 19, fontWeight: '800' }, heading: { color: '#d8ecd0', fontSize: 15, fontWeight: '700', marginTop: 18 },
  copy: { color: '#a6b9a8', fontSize: 12, lineHeight: 19, marginTop: 7 }, text: { color: '#e1eddf', fontWeight: '700', fontSize: 13 },
  button: { alignSelf: 'flex-start', backgroundColor: '#c1ee97', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, marginTop: 14 }, buttonText: { color: '#132018', fontWeight: '700' },
  row: { borderBottomColor: '#34483d', borderBottomWidth: 1, paddingVertical: 12 },
});
