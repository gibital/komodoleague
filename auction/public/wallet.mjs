// Discover Wallet Standard providers without requesting access on page load.
const providers = new Set();
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());
export function watchProviders(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const api = {
  register(...wallets) {
    for (const wallet of wallets) providers.add(wallet);
    notify();
    return () => {
      wallets.forEach((wallet) => providers.delete(wallet));
      notify();
    };
  },
};
window.addEventListener('wallet-standard:register-wallet', (event) => event.detail(api));
window.dispatchEvent(new window.CustomEvent('wallet-standard:app-ready', { detail: api }));

export function standard(wallet) {
  const features = wallet.features;
  return {
    name: wallet.name.trim(),
    disconnect: () => features['standard:disconnect']?.disconnect(),
    authorized: address => wallet.accounts?.some(a => a.address === address),
    watch: (address,onChange) => features['standard:events']?.on('change', ({ accounts }) => {
      if (accounts && !accounts.some(a => a.address === address)) onChange();
    }),
    canSign: !!features['solana:signTransaction']?.signTransaction &&
      features['solana:signTransaction'].supportedTransactionVersions?.includes(0) &&
      (!wallet.chains || wallet.chains.includes('solana:devnet')),
    async connect(signed = false) {
      const { accounts } = await features['standard:connect'].connect();
      if (!accounts.length) throw Error('Connection canceled.');
      const account = accounts.find((a) => a.features.includes('solana:signMessage') && (!signed ||
        (a.features.includes('solana:signTransaction') && a.chains.includes('solana:devnet'))));
      if (signed && (!account || !this.canSign)) {
        const userMessage = 'Select a Solana devnet account with version 0 transaction signing, then try again.';
        throw Object.assign(Error(userMessage),{userMessage});
      }
      if (!account) throw Error('Select a Solana account that supports message signing.');
      return {
        address: account.address,
        async signTransaction(wire) {
          if (!signed || !wallet.accounts.some(a=>a.address===account.address))
            throw Error('Reconnect your bidding wallet.');
          const [result] = await features['solana:signTransaction'].signTransaction({
            account, chain:'solana:devnet', transaction:wire.slice(),
          });
          const bytes = result?.signedTransaction;
          if (!(bytes instanceof Uint8Array) || bytes.length !== wire.length || bytes[0] !== 1 ||
              !wire.subarray(65).every((v,i)=>bytes[i+65]===v))
            throw Error('Wallet returned a different transaction. Nothing was submitted.');
          if (!wallet.accounts.some(a=>a.address===account.address))
            throw Error('Wallet changed during approval. Nothing was submitted.');
          return bytes;
        },
        async sign(message) {
          const [result] = await features['solana:signMessage'].signMessage({ account, message });
          return result.signature;
        },
        watch: onChange => this.watch(account.address,onChange),
      };
    },
  };
}

function injected(name, provider) {
  return {
    name,
    disconnect: () => provider.disconnect?.(),
    authorized: address => provider.publicKey?.toString() === address,
    watch(address,onChange) {
      const changed = key => { if (key?.toString() !== address) onChange(); };
      provider.on?.('accountChanged',changed);
      provider.on?.('disconnect',onChange);
      return () => {
        provider.off?.('accountChanged',changed);
        provider.off?.('disconnect',onChange);
      };
    },
    async connect() {
      const result = await provider.connect();
      const address = (result?.publicKey ?? provider.publicKey)?.toString();
      if (!address) throw Error('Unlock and select your Solana account.');
      return {
        address,
        async sign(message) {
          const result = await provider.signMessage(message, 'utf8');
          return result.signature ?? result;
        },
        watch: onChange => this.watch(address,onChange),
      };
    },
  };
}

export function wallets() {
  const options = new Map();
  for (const wallet of providers) {
    if (!wallet?.features?.['standard:connect']?.connect || !wallet.features['solana:signMessage']?.signMessage ||
        typeof wallet.name !== 'string' || !wallet.name.trim()) continue;
    const provider = standard(wallet);
    const key = provider.name.toLowerCase();
    if (!options.has(key) || provider.canSign) options.set(key,provider);
  }
  for (const [name, provider] of [
    ['Solflare', window.solflare],
    ['Backpack', window.backpack?.solana ?? window.backpack],
    ['Phantom', window.phantom?.solana],
  ]) {
    if (provider?.connect && provider.signMessage && !options.has(name.toLowerCase()))
      options.set(name.toLowerCase(),injected(name, provider));
  }
  return [...options.values()];
}
