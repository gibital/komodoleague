import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { clusterApiUrl, Connection, PublicKey } from '@solana/web3.js';
import { readVaultInspection } from './vaultContext';

type Inspection = Awaited<ReturnType<typeof readVaultInspection>>;
const labels: Record<string, string> = {
  'not-entered': 'No vault entry for this wallet',
  draft: 'Draft exists; not funded',
  'cancel-draft': 'Registration closed; draft remains unfunded',
  'registration-closed': 'Registration is closed',
  locked: 'Test USDC is locked during the tournament',
  'withdraw-available': 'The program permits withdrawal at this time',
};
function chainDate(seconds: bigint) {
  const ms = seconds * 1000n;
  if (ms > 8640000000000000n) return 'Invalid timestamp';
  return new Date(Number(ms)).toUTCString();
}
export default function VaultInspector({ wallet }: { wallet: string }) {
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<Inspection | null>(null);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current++; }, []);
  async function inspect() {
    const raw = id.trim();
    if (!/^(0|[1-9][0-9]{0,19})$/.test(raw) || BigInt(raw) > 0xffffffffffffffffn) { setMessage('Enter a valid numeric tournament ID.'); setResult(null); return; }
    const request = ++requestId.current;
    setBusy(true); setResult(null); setMessage('Checking Solana devnet…');
    try {
      const rpc = new Connection(clusterApiUrl('devnet'), 'confirmed');
      const checked = await readVaultInspection(rpc, new PublicKey(wallet), BigInt(raw));
      if (request !== requestId.current) return;
      setResult(checked); setMessage('');
    } catch (error) {
      if (request !== requestId.current) return;
      const reason = error instanceof Error ? error.message : '';
      setMessage(reason === 'Vault program is not deployed' ? 'The prototype vault program is not deployed on devnet yet.' : reason === 'Tournament is not configured' ? 'No devnet tournament exists for this ID.' : 'Could not verify this tournament. Check the ID and connection.');
    } finally { if (request === requestId.current) setBusy(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Devnet vault inspection</Text>
    <Text style={styles.copy}>Read-only · This checks an on-chain numeric tournament ID. Paper entries have separate IDs and do not deposit funds.</Text>
    <TextInput accessibilityLabel="Devnet tournament ID" value={id} onChangeText={value => { setId(value); setResult(null); setMessage(''); }} keyboardType="number-pad" placeholder="Tournament ID" placeholderTextColor="#82978b" editable={!busy} style={styles.input} />
    <TouchableOpacity accessibilityRole="button" onPress={inspect} disabled={busy} style={styles.button}><Text style={styles.buttonText}>{busy ? 'Checking…' : 'Inspect vault'}</Text></TouchableOpacity>
    {!!message && <Text style={styles.copy}>{message}</Text>}
    {result && <><Text style={styles.heading}>{labels[result.status]}</Text><Text style={styles.copy}>Bracket: {result.tournament.bracketUsdc.toLocaleString('en-US')} test USDC</Text><Text style={styles.copy}>Start: {chainDate(result.tournament.startsAt)}</Text><Text style={styles.copy}>End: {chainDate(result.tournament.endsAt)}</Text><Text style={styles.copy}>Chain time: {chainDate(result.chainTime)} · confirmed slot {result.slot}</Text>{result.entry && <><Text style={styles.copy}>Recorded assets: {result.entry.allocations.length}</Text>{result.entry.allocations.map(item => <Text key={item.mint.toBase58()} style={styles.asset}>{item.mint.toBase58()} · {(item.basisPoints / 100).toFixed(2)}%</Text>)}</>}<Text style={styles.copy}>This is a point-in-time read, not a transaction confirmation. Refresh before taking any action.</Text></>}
  </View>;
}
const styles = StyleSheet.create({
  card: { marginTop: 28, borderWidth: 1, borderColor: '#34483d', borderRadius: 18, padding: 18, backgroundColor: '#132019' },
  title: { color: '#f3f5e7', fontWeight: '800', fontSize: 18 }, heading: { color: '#c1ee97', fontWeight: '700', marginTop: 14 },
  copy: { color: '#a6b9a8', fontSize: 12, lineHeight: 19, marginTop: 9 }, asset: { color: '#a6b9a8', fontSize: 10, lineHeight: 17, marginTop: 4 },
  input: { color: '#f2f4e9', borderColor: '#34483d', borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 14 },
  button: { backgroundColor: '#c1ee97', borderRadius: 10, padding: 11, marginTop: 12, alignSelf: 'flex-start' }, buttonText: { color: '#132018', fontWeight: '700' },
});
