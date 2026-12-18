const { Resolver } = require('node:dns/promises');
const { domainToASCII } = require('node:url');
const disposable = new Set(require('disposable-email-domains'));
const wildcard = new Set(require('disposable-email-domains/wildcard.json'));

const noMail = new Set(['ENOTFOUND', 'ENODATA', 'EBADNAME']);
const answerLimit = 1000;
const lifetime = 600; // server clock uses seconds

function normalizeEmail(value) {
  const parts = value.trim().toLowerCase().split('@');
  if (parts.length !== 2) return;
  const [local, name] = parts;
  if (local.length > 64 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) return;
  // Reject URL delimiters, escapes and whitespace before IDNA conversion.
  if (!/^[\p{L}\p{M}\p{N}.\u3002\uff0e\uff61-]+$/u.test(name)) return;
  const domain = domainToASCII(name);
  const labels = domain.split('.');
  if (labels.length < 2 || labels.at(-1).length < 2 || /^\d+$/.test(labels.at(-1)) ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return;
  const email = local + '@' + domain;
  if (email.length <= 254) return email;
}

async function resolveMail(domain) {
  const resolver = new Resolver({ timeout: 1000, tries: 3, maxTimeout: 1000 });
  // Bound total wait even if several nameservers are configured.
  const limit = setTimeout(() => resolver.cancel(), 3000);
  try {
    return await resolver.resolveMx(domain);
  } finally {
    clearTimeout(limit);
  }
}

function createDomainCheck(clock, resolveMx = resolveMail) {
  const cache = new Map();
  const pending = new Map();
  async function lookup(domain) {
    let accepts;
    try {
      const records = await resolveMx(domain);
      // A null MX can be represented by an empty exchange or a root dot.
      accepts = records.some(({ exchange }) => exchange && exchange !== '.');
    } catch (error) {
      if (!noMail.has(error.code)) return 'unknown';
      accepts = false;
    }
    const answer = accepts ? 'accepts' : 'refuses';
    cache.delete(domain);
    if (cache.size >= answerLimit) cache.delete(cache.keys().next().value);
    cache.set(domain, { answer, until: clock() + lifetime });
    return answer;
  }
  return async domain => {
    if (disposable.has(domain)) return 'disposable';
    const labels = domain.split('.');
    for (let i = 0; i < labels.length - 1; i++)
      if (wildcard.has(labels.slice(i).join('.'))) return 'disposable';
    const cached = cache.get(domain);
    if (cached && cached.until > clock()) return cached.answer;
    if (!pending.has(domain)) {
      if (pending.size >= 100) return 'unknown';
      pending.set(domain, lookup(domain).finally(() => pending.delete(domain)));
    }
    return pending.get(domain);
  };
}

module.exports = { normalizeEmail, createDomainCheck };
