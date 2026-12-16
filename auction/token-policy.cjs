// Match check_mint in komodo-vault. No opt-in for transfer behavior,
// delegated custody, pausing, scaled balances, or unknown extensions.
function metadataOnly(extensions) {
  return (
    Array.isArray(extensions) &&
    extensions.every((name) => name === 'MetadataPointer' || name === 'TokenMetadata')
  );
}
module.exports = { metadataOnly };
