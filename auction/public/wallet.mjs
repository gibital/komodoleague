// Discover Wallet Standard providers without requesting access on page load.
const providers = new Set();
const api = {
  register(...wallets) {
    for (const wallet of wallets) providers.add(wallet);
    return () => wallets.forEach((wallet) => providers.delete(wallet));
  },
};
window.addEventListener('wallet-standard:register-wallet', (event) => event.detail(api));
window.dispatchEvent(new window.CustomEvent('wallet-standard:app-ready', { detail: api }));

function standard(wallet) {
  const features = wallet.features;
  return {
    name: wallet.name,
    async connect() {
      const { accounts } = await features['standard:connect'].connect();
      const account = accounts.find((a) => a.features.includes('solana:signMessage'));
      if (!account) throw Error('Select a Solana account that supports message signing.');
      return {
        address: account.address,
        async sign(message) {
          const [result] = await features['solana:signMessage'].signMessage({ account, message });
          return result.signature;
        },
        watch(onChange) {
          return features['standard:events']?.on('change', ({ accounts }) => {
            if (accounts && accounts[0]?.address !== account.address) onChange();
          });
        },
      };
    },
  };
}

function injected(name, provider) {
  return {
    name,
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
        watch(onChange) {
          const changed = (key) => {
            if (key?.toString() !== address) onChange();
          };
          provider.on?.('accountChanged', changed);
          provider.on?.('disconnect', onChange);
          return () => {
            provider.off?.('accountChanged', changed);
            provider.off?.('disconnect', onChange);
          };
        },
      };
    },
  };
}

export function wallets() {
  const options = [...providers]
    .filter((wallet) => wallet.features['standard:connect'] && wallet.features['solana:signMessage'])
    .map(standard);
  for (const [name, provider] of [
    ['Solflare', window.solflare],
    ['Phantom', window.phantom?.solana],
  ]) {
    if (provider?.connect && provider.signMessage && !options.some((option) => option.name === name))
      options.push(injected(name, provider));
  }
  return options.sort((a, b) => Number(b.name === 'Solflare') - Number(a.name === 'Solflare'));
}
