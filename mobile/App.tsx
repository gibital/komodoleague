import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ImageBackground, Linking, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { minimumAllocationCents, parsePercentage, validatePortfolio } from './src/portfolio';
import { beginConnection, beginMessageSigning, finishConnection, finishMessageSigning, type PendingConnection, type WalletConnection } from './src/solflare';
import PaperTrading from './src/PaperTrading';
import CreatureView from './src/CreatureView';
import VaultInspector from './src/VaultInspector';
import HistoryArchive from './src/HistoryArchive';

const brackets = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
const mutationPreviews = [
  { label: 'Base', traits: [] },
  { label: 'Jade', traits: ['palette:teal', 'pattern:mosaic', 'armor:jade'] },
  { label: 'Storm', traits: ['palette:indigo', 'pattern:rippled', 'spines:lightning'] },
  { label: 'Obsidian', traits: ['palette:slate', 'pattern:veined', 'skin:obsidian-fissures', 'mark:scar'] },
  { label: 'Crown', traits: ['palette:saffron', 'pattern:banded', 'crest:crown', 'tail:fan'] },
];
type Token = { mint: string; symbol: string; name: string };
type Tournament = { id: string; bracketUsdc: number; startsAtMs: number; endsAtMs: number; mode: 'paper'; demo?: boolean };
type Readiness = { checkedAtMs: number; ready: boolean; prices: { mint: string; status: string; timestampKind: string; observedAtMs: number | null }[]; selectionKey: string };
const defaultTokens: Token[] = [
  { symbol: 'USDC', name: 'USD Coin', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { symbol: 'SOL', name: 'Wrapped SOL', mint: 'So11111111111111111111111111111111111111112' },
  { symbol: 'SKR', name: 'Seeker', mint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3' },
];
const marketUrl = process.env.EXPO_PUBLIC_MARKET_API_URL || 'http://127.0.0.1:3001';

export default function App() {
  const [bracket, setBracket] = useState(250);
  const [rounds, setRounds] = useState<Tournament[]>([]);
  const [demoRound, setDemoRound] = useState(false);
  const [hatchPreview, setHatchPreview] = useState(false);
  const [mutationPreview, setMutationPreview] = useState(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Token[]>([]);
  const [selectedTokens, setSelectedTokens] = useState<Token[]>(defaultTokens);
  const [percentages, setPercentages] = useState<Record<string, string>>({ [defaultTokens[0].mint]: '34', [defaultTokens[1].mint]: '33', [defaultTokens[2].mint]: '33' });
  const [searchStatus, setSearchStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingWallet = useRef<PendingConnection | null>(null);
  const pendingSignature = useRef<{ state: string; challengeId: string; wallet: WalletConnection; generation: number } | null>(null);
  const authToken = useRef<string | null>(null);
  const authGeneration = useRef(0);
  const authExpiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wallet, setWallet] = useState<WalletConnection | null>(null);
  const [walletStatus, setWalletStatus] = useState('');
  const [entryStatus, setEntryStatus] = useState('');
  const [entering, setEntering] = useState(false);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [readinessStatus, setReadinessStatus] = useState('');
  const [checkingPrices, setCheckingPrices] = useState(false);
  useEffect(() => {
    let active = true;
    fetch(`${marketUrl}/v1/tournaments`).then(response => { if (!response.ok) throw new Error(); return response.json(); }).then(data => {
      if (active && Array.isArray(data.tournaments)) setRounds(data.tournaments.filter((item: Tournament) => item.mode === 'paper' && typeof item.id === 'string' && Number.isSafeInteger(item.bracketUsdc) && Number.isSafeInteger(item.startsAtMs) && Number.isSafeInteger(item.endsAtMs)));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const signing = pendingSignature.current;
      if (signing && url.startsWith('komodo://wallet/sign/')) {
        pendingSignature.current = null;
        try {
          const signature = finishMessageSigning(url, signing.wallet, signing.state);
          setWalletStatus('Verifying wallet ownership…');
          fetch(`${marketUrl}/v1/auth/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: signing.challengeId, signature }) })
            .then(async response => { if (!response.ok) throw new Error('Verification failed'); return response.json(); })
            .then(result => {
              if (authGeneration.current !== signing.generation) return;
              if (result.wallet !== signing.wallet.publicKey || typeof result.token !== 'string' || typeof result.expiresAtMs !== 'number' || result.expiresAtMs <= Date.now()) throw new Error('Invalid session');
              authToken.current = result.token; setWalletStatus('Wallet ownership verified · Devnet');
              authExpiryTimer.current = setTimeout(() => { authToken.current = null; setWalletStatus('Wallet verification expired. Verify again.'); }, Math.min(result.expiresAtMs - Date.now(), 3600000));
            })
            .catch(() => { if (authGeneration.current === signing.generation) { authToken.current = null; setWalletStatus('Wallet verification failed. Try again.'); } });
        } catch { setWalletStatus('Signing failed or was cancelled. Try again.'); }
        return;
      }
      const pending = pendingWallet.current;
      if (!pending || !url.startsWith('komodo://wallet/connect/')) return;
      try {
        const connected = finishConnection(url, pending);
        setWallet(connected);
        setWalletStatus('Connected on devnet · Ownership not yet verified');
      } catch {
        setWalletStatus('Wallet connection failed or was cancelled. Try again.');
      } finally { pendingWallet.current = null; }
    });
    return () => { subscription.remove(); if (authExpiryTimer.current) clearTimeout(authExpiryTimer.current); };
  }, []);
  async function connectWallet() {
    try {
      setWallet(null);
      authGeneration.current++;
      if (authExpiryTimer.current) clearTimeout(authExpiryTimer.current);
      authToken.current = null;
      pendingSignature.current = null;
      const entropy = Crypto.getRandomBytes(48);
      const state = Array.from(entropy.slice(32), value => value.toString(16).padStart(2, '0')).join('');
      const { pending, url } = beginConnection(entropy.slice(0, 32), state);
      pendingWallet.current = pending;
      setWalletStatus('Continue in Solflare…');
      await Linking.openURL(url);
    } catch {
      pendingWallet.current = null;
      setWalletStatus('Unable to open Solflare. Check that it is installed and try again.');
    }
  }
  async function verifyWallet() {
    if (!wallet) return;
    const generation = ++authGeneration.current;
    try {
      authToken.current = null;
      if (authExpiryTimer.current) clearTimeout(authExpiryTimer.current);
      setWalletStatus('Preparing a wallet verification request…');
      const response = await fetch(`${marketUrl}/v1/auth/challenge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wallet: wallet.publicKey }) });
      if (!response.ok) throw new Error('Challenge unavailable');
      const challenge = await response.json();
      if (generation !== authGeneration.current) return;
      if (typeof challenge.id !== 'string' || typeof challenge.message !== 'string') throw new Error('Invalid challenge');
      const entropy = Crypto.getRandomBytes(40);
      const state = Array.from(entropy.slice(24), value => value.toString(16).padStart(2, '0')).join('');
      const url = beginMessageSigning(wallet, challenge.message, entropy.slice(0, 24), state);
      pendingSignature.current = { state, challengeId: challenge.id, wallet, generation };
      setWalletStatus('Approve the sign-in message in Solflare…');
      await Linking.openURL(url);
    } catch { if (generation === authGeneration.current) { pendingSignature.current = null; setWalletStatus('Unable to start wallet verification. Check the API connection.'); } }
  }
  async function searchTokens() {
    if (query.trim().length < 2) { setSearchStatus('Enter at least two characters.'); return; }
    setBusy(true);
    setSearchStatus('Searching CoinGecko…');
    try {
      const response = await fetch(`${marketUrl}/v1/tokens/search?q=${encodeURIComponent(query.trim())}`);
      if (!response.ok) throw new Error('Search failed');
      const body = await response.json();
      if (!Array.isArray(body.tokens)) throw new Error('Invalid response');
      setResults(body.tokens);
      setSearchStatus(body.tokens.length ? '' : 'No tokens found.');
    } catch {
      setResults([]);
      setSearchStatus('Market data unavailable. Check the market API connection.');
    } finally { setBusy(false); }
  }
  function toggleToken(token: Token) {
    setSelectedTokens(current => current.some(item => item.mint === token.mint)
      ? current.filter(item => item.mint !== token.mint)
      : current.length < 100 ? [...current, token] : current);
  }
  const parsed = selectedTokens.map(token => ({ id: token.mint, basisPoints: parsePercentage(percentages[token.mint] ?? '') }));
  const invalidInput = parsed.some(item => item.basisPoints === null);
  const portfolioErrors = invalidInput ? ['Enter a percentage from 0 to 100 with at most two decimal places for each token.'] : validatePortfolio(bracket * 100, parsed.map(item => ({ id: item.id, basisPoints: item.basisPoints! })));
  if (!selectedTokens.some(token => token.mint === defaultTokens[0].mint)) portfolioErrors.push('Include USDC in the starting portfolio.');
  const totalBasisPoints = parsed.reduce((sum, item) => sum + (item.basisPoints ?? 0), 0);
  const selectedRound = rounds.find(item => item.bracketUsdc === bracket && !!item.demo === demoRound);
  const selectionKey = selectedTokens.map(item => item.mint).sort().join(',');
  async function checkPrices() {
    if (!authToken.current) { setReadinessStatus('Verify your wallet before checking prices.'); return; }
    const key = selectionKey;
    setCheckingPrices(true); setReadiness(null); setReadinessStatus('Checking CoinGecko prices…');
    try {
      const response = await fetch(`${marketUrl}/v1/paper/price-readiness`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken.current}` }, body: JSON.stringify({ mints: selectedTokens.map(token => token.mint) }) });
      const body = await response.json();
      if (!response.ok || body.mode !== 'paper' || typeof body.ready !== 'boolean' || !Array.isArray(body.prices)) throw new Error();
      setReadiness({ ...body, selectionKey: key }); setReadinessStatus('');
    } catch { setReadinessStatus('Price check unavailable. Check your selection and API connection.'); }
    finally { setCheckingPrices(false); }
  }
  async function registerEntry() {
    if (!authToken.current) { setEntryStatus('Verify your wallet before registering.'); return; }
    if (portfolioErrors.length) { setEntryStatus('Fix the allocation before registering.'); return; }
    if (demoRound && (!selectedRound || Date.now() >= selectedRound.startsAtMs)) { setEntryStatus('The demo registration window has closed.'); return; }
    setEntering(true); setEntryStatus('Registering simulated entry…');
    try {
      const response = await fetch(`${marketUrl}/v1/entries`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken.current}` }, body: JSON.stringify({ bracketUsdc: bracket, ...(selectedRound ? { tournamentId: selectedRound.id } : {}), allocations: parsed.map(item => ({ mint: item.id, basisPoints: item.basisPoints })) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Registration failed.');
      if (body.mode !== 'paper' || typeof body.entry?.id !== 'string') throw new Error('Invalid registration response.');
      setEntryStatus(`Simulated ${demoRound ? 'demo' : 'monthly'} entry registered. No funds have been deposited.`);
    } catch (error) { setEntryStatus(error instanceof Error ? error.message : 'Registration failed.'); }
    finally { setEntering(false); }
  }
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}><Text style={styles.wordmark}>KOMODO</Text><Text style={styles.badge}>DEVNET · PROTOTYPE</Text></View>
        <Text style={styles.eyebrow}>THE LONG GAME</Text>
        <Text style={styles.title}>Your portfolio.{"\n"}Your creature.</Text>
        <Text style={styles.copy}>Build a portfolio, enter the arena and watch your Komodo evolve with every move.</Text>
        <ImageBackground source={require('./assets/komodo-arena-concept.png')} resizeMode="cover" imageStyle={styles.artImage} style={styles.artwork} accessible accessibilityLabel="Concept art of an armored Komodo dragon on a volcanic island">
          <View style={styles.artCaption}><Text style={styles.artEyebrow}>THE WORLD OF KOMODO</Text><Text style={styles.artCopy}>Concept art · Your creature begins as an egg</Text></View>
        </ImageBackground>
        <TouchableOpacity accessibilityRole="button" onPress={connectWallet} style={styles.connectButton}><Text style={styles.selectedText}>{wallet ? 'Reconnect Solflare' : 'Connect Solflare'}</Text></TouchableOpacity>
        {!!wallet && <Text style={styles.walletAddress}>{wallet.publicKey}</Text>}
        {!!walletStatus && <Text style={styles.walletStatus}>{walletStatus}</Text>}
        {!!wallet && <TouchableOpacity accessibilityRole="button" onPress={verifyWallet} style={styles.verifyButton}><Text style={styles.tokenAction}>Verify wallet ownership</Text></TouchableOpacity>}
        {!!wallet && <VaultInspector key={wallet.publicKey} wallet={wallet.publicKey} />}
        <View style={styles.hero}>
          <CreatureView hatched={hatchPreview} traits={hatchPreview ? mutationPreviews[mutationPreview].traits : []} />
          <Text style={styles.heroLabel}>{hatchPreview ? 'HATCHLING PREVIEW' : 'A NEW LIFE AWAITS'}</Text>
          <Text style={styles.heroCopy}>An early 3D concept. Your Komodo will hatch when the challenge begins.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => setHatchPreview(current => !current)} style={styles.verifyButton}><Text style={styles.tokenAction}>{hatchPreview ? 'View egg' : 'Preview hatchling'}</Text></TouchableOpacity>
          {hatchPreview && <><Text style={styles.heroCopy}>Explore example mutations</Text><View style={styles.brackets}>{mutationPreviews.map((preview, index) => <TouchableOpacity key={preview.label} accessibilityRole="button" accessibilityState={{ selected: mutationPreview === index }} onPress={() => setMutationPreview(index)} style={[styles.bracket, mutationPreview === index && styles.selected]}><Text style={[styles.bracketText, mutationPreview === index && styles.selectedText]}>{preview.label}</Text></TouchableOpacity>)}</View></>}
        </View>
        <View style={[styles.row, { marginTop: 32 }]}><Text style={styles.section}>Choose your bracket</Text><Text style={styles.muted}>TEST USDC</Text></View>
        <Text style={styles.copy}>Pick your starting capital for the monthly challenge.</Text>
        {rounds.some(item => item.demo && Date.now() < item.startsAtMs) && <View style={styles.brackets}><TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: !demoRound }} onPress={() => setDemoRound(false)} style={[styles.bracket, !demoRound && styles.selected]}><Text style={[styles.bracketText, !demoRound && styles.selectedText]}>Monthly</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: demoRound }} onPress={() => setDemoRound(true)} style={[styles.bracket, demoRound && styles.selected]}><Text style={[styles.bracketText, demoRound && styles.selectedText]}>Short paper demo</Text></TouchableOpacity></View>}
        <View style={styles.brackets}>{brackets.map(value => <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: bracket === value }} onPress={() => setBracket(value)} style={[styles.bracket, bracket === value && styles.selected]}><Text style={[styles.bracketText, bracket === value && styles.selectedText]}>${value.toLocaleString('en-US')}</Text></TouchableOpacity>)}</View>
        <View style={styles.summary}><Text style={styles.summaryTitle}>YOUR STARTING LINE</Text><View style={styles.row}><Text style={styles.summaryValue}>${bracket.toLocaleString('en-US')}</Text><Text style={styles.muted}>TEST USDC</Text></View><Text style={styles.summaryCopy}>A minimum of ${(minimumAllocationCents(bracket * 100) / 100).toFixed(2)} per selected token is proposed. Final rules are subject to confirmation.</Text></View>
        <View style={[styles.row, { marginTop: 36 }]}><Text style={styles.section}>Explore tokens</Text><Text style={styles.muted}>{selectedTokens.length} / 100</Text></View>
        <Text style={styles.copy}>Discover Solana pools. Market data reflects mainnet; devnet trading is not available yet.</Text>
        <View style={styles.searchRow}><TextInput value={query} onChangeText={setQuery} onSubmitEditing={searchTokens} placeholder="Token name, symbol or mint" placeholderTextColor="#82978b" autoCapitalize="none" style={styles.input} accessibilityLabel="Search tokens" /><TouchableOpacity accessibilityRole="button" onPress={searchTokens} disabled={busy} style={styles.searchButton}><Text style={styles.selectedText}>{busy ? '…' : 'Search'}</Text></TouchableOpacity></View>
        {!!searchStatus && <Text style={styles.copy}>{searchStatus}</Text>}
        {results.map(token => <TouchableOpacity key={token.mint} accessibilityRole="button" accessibilityState={{ selected: selectedTokens.some(item => item.mint === token.mint) }} onPress={() => toggleToken(token)} style={styles.token}><View style={{ flex: 1 }}><Text style={styles.tokenName}>{token.symbol} · {token.name}</Text><Text style={styles.tokenMint} numberOfLines={1}>{token.mint}</Text></View><Text style={styles.tokenAction}>{selectedTokens.some(item => item.mint === token.mint) ? 'Added' : '+ Add'}</Text></TouchableOpacity>)}
        <View style={[styles.row, { marginTop: 30 }]}><Text style={styles.section}>Starting allocation</Text><Text style={styles.muted}>{(totalBasisPoints / 100).toFixed(2)}%</Text></View>
        <Text style={styles.copy}>Draft only · Mainnet identities are used for market discovery. Devnet asset mapping is not yet configured.</Text>
        {selectedTokens.map(token => <View key={token.mint} style={styles.token}><View style={{ flex: 1 }}><Text style={styles.tokenName}>{token.symbol} · {token.name}</Text><Text style={styles.tokenMint} numberOfLines={1}>{token.mint}</Text></View><TextInput accessibilityLabel={`${token.symbol} allocation percentage`} keyboardType="decimal-pad" value={percentages[token.mint] ?? ''} onChangeText={value => setPercentages(current => ({ ...current, [token.mint]: value }))} placeholder="0" placeholderTextColor="#82978b" style={styles.allocationInput} /><Text style={styles.muted}>%</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove ${token.symbol}`} onPress={() => toggleToken(token)}><Text style={styles.tokenAction}>Remove</Text></TouchableOpacity></View>)}
        <Text style={portfolioErrors.length ? styles.validationError : styles.validationSuccess}>{portfolioErrors.length ? portfolioErrors.join('\n') : 'Allocation valid for this bracket.'}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={checkPrices} disabled={checkingPrices} style={styles.verifyButton}><Text style={styles.tokenAction}>{checkingPrices ? 'Checking prices…' : 'Check paper price readiness'}</Text></TouchableOpacity>
        {!!readinessStatus && <Text style={styles.copy}>{readinessStatus}</Text>}
        {readiness && readiness.selectionKey === selectionKey && <><Text style={readiness.ready ? styles.validationSuccess : styles.validationError}>{readiness.ready ? 'All selected prices currently meet the freshness check.' : 'Some selected prices do not meet the freshness check.'}</Text><Text style={styles.summaryCopy}>Checked {new Date(readiness.checkedAtMs).toLocaleTimeString()}. SOL and USDC use aggregate coin prices; other tokens use on-chain pool prices. Prices can change before the tournament starts.</Text>{readiness.prices.filter(item => item.status !== 'fresh').map(item => <Text key={item.mint} style={styles.copy}>{selectedTokens.find(token => token.mint === item.mint)?.symbol || item.mint.slice(0, 8)} · {item.status.replace(/-/g, ' ')}{item.observedAtMs !== null ? ` · ${item.timestampKind === 'aggregate-update' ? 'price updated' : 'last trade'} ${new Date(item.observedAtMs).toLocaleString()}` : ''}</Text>)}</>}
        <TouchableOpacity accessibilityRole="button" onPress={registerEntry} disabled={entering} style={styles.connectButton}><Text style={styles.selectedText}>{entering ? 'Registering…' : 'Register simulated entry'}</Text></TouchableOpacity>
        <Text style={styles.summaryCopy}>{selectedRound ? `${demoRound ? 'Short paper demo' : 'Monthly paper tournament'} · Starts ${new Date(selectedRound.startsAtMs).toLocaleString()} · Ends ${new Date(selectedRound.endsAtMs).toLocaleString()}` : 'Next calendar month, UTC'} · No funds are locked</Text>
        {!!entryStatus && <Text style={styles.walletStatus}>{entryStatus}</Text>}
        {!!authToken.current && <PaperTrading apiUrl={marketUrl} token={authToken.current} />}
        <HistoryArchive apiUrl={marketUrl} />
        <Text style={styles.attribution}>Market data provided by CoinGecko</Text>
        <Text style={styles.notice}>Prototype only · Real trades, on-chain vaults and NFTs are not yet available.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0a1110' }, content: { padding: 24, paddingBottom: 48 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 54 }, wordmark: { color: '#f2f4e9', fontSize: 19, fontWeight: '900', letterSpacing: 4 }, badge: { color: '#b0e58a', fontSize: 9, letterSpacing: 1, fontWeight: '700', borderWidth: 1, borderColor: '#416648', borderRadius: 20, paddingVertical: 7, paddingHorizontal: 10 },
  eyebrow: { color: '#b1df86', fontSize: 10, fontWeight: '800', letterSpacing: 3, marginBottom: 14 }, title: { color: '#f3f3e9', fontSize: 39, lineHeight: 44, letterSpacing: -1.4, fontWeight: '800' }, copy: { color: '#a1b2a8', fontSize: 14, lineHeight: 22, marginTop: 12 },
  artwork: { width: '100%', height: 390, marginTop: 24, justifyContent: 'flex-end', overflow: 'hidden', borderRadius: 22, borderWidth: 1, borderColor: '#34483d', backgroundColor: '#152720' }, artImage: { borderRadius: 21 }, artCaption: { backgroundColor: 'rgba(10,17,16,0.83)', paddingHorizontal: 18, paddingVertical: 13 }, artEyebrow: { color: '#c1ee97', fontSize: 9, letterSpacing: 2, fontWeight: '800' }, artCopy: { color: '#e2e9d9', fontSize: 12, marginTop: 5 },
  hero: { marginTop: 28, backgroundColor: '#152720', borderWidth: 1, borderColor: '#30473a', borderRadius: 24, alignItems: 'center', padding: 24, overflow: 'hidden' }, orbit: { height: 146, width: 146, borderRadius: 73, backgroundColor: '#293f2c', borderWidth: 1, borderColor: '#567653', alignItems: 'center', justifyContent: 'center' }, egg: { color: '#c0dc9f', fontSize: 92 }, heroLabel: { color: '#d8ecd0', fontSize: 10, letterSpacing: 2.5, fontWeight: '800', marginTop: 23 }, heroCopy: { color: '#a9bda9', textAlign: 'center', lineHeight: 20, marginTop: 9 }, placeholder: { color: '#81998a', fontSize: 10, marginTop: 18 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, section: { color: '#f4f5ea', fontSize: 21, fontWeight: '700' }, muted: { color: '#8fa59a', fontSize: 10, fontWeight: '800', letterSpacing: 1 }, brackets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 18 }, bracket: { paddingVertical: 12, paddingHorizontal: 15, borderRadius: 12, borderWidth: 1, borderColor: '#34483d', backgroundColor: '#132019' }, selected: { backgroundColor: '#c1ee97', borderColor: '#c1ee97' }, bracketText: { color: '#d5e0d3', fontWeight: '700', fontSize: 13 }, selectedText: { color: '#132018' }, summary: { marginTop: 22, backgroundColor: '#1a2a20', borderRadius: 18, padding: 20 }, summaryTitle: { color: '#b6dc9d', fontSize: 10, fontWeight: '800', letterSpacing: 2, marginBottom: 14 }, summaryValue: { color: '#f3f5e7', fontSize: 29, fontWeight: '800' }, summaryCopy: { color: '#a6b9a8', fontSize: 12, lineHeight: 19, marginTop: 12 }, notice: { color: '#87988f', fontSize: 11, lineHeight: 17, marginTop: 24 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 18 }, input: { flex: 1, color: '#f2f4e9', borderColor: '#34483d', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 }, searchButton: { backgroundColor: '#c1ee97', borderRadius: 12, justifyContent: 'center', paddingHorizontal: 16 }, token: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderColor: '#2c4035' }, tokenName: { color: '#e1eddf', fontWeight: '700' }, tokenMint: { color: '#879b8d', fontSize: 10, marginTop: 4 }, tokenAction: { color: '#c1ee97', fontWeight: '700' }, attribution: { color: '#81998a', fontSize: 10, marginTop: 14 },
  connectButton: { alignSelf: 'flex-start', backgroundColor: '#c1ee97', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 18, marginTop: 22 }, walletAddress: { color: '#d8ecd0', fontSize: 10, marginTop: 10 }, walletStatus: { color: '#9db5a3', fontSize: 11, marginTop: 8 },
  verifyButton: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 6 },
  allocationInput: { width: 70, color: '#f2f4e9', borderColor: '#34483d', borderWidth: 1, borderRadius: 10, padding: 9, textAlign: 'right' }, validationError: { color: '#e9b39d', fontSize: 12, lineHeight: 19, marginTop: 12 }, validationSuccess: { color: '#c1ee97', fontSize: 12, marginTop: 12 },
});
