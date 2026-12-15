// Only the server sees the verifier, client secret and short-lived access token.
const { randomBytes, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseEnv } = require('node:util');

function settings() {
  let env = {};
  try {
    env = parseEnv(readFileSync(join(__dirname, '../.env'), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return {
    clientId: process.env.X_CLIENT_ID ?? env.X_CLIENT_ID,
    secret: process.env.X_CLIENT_SECRET ?? env.X_CLIENT_SECRET,
  };
}

const random = () => randomBytes(32).toString('base64url');
const callback = '/auth/x/callback';

function createX({ clientId, secret, transport = fetch, clock = Date.now } = settings()) {
  const pending = new Map();
  const enabled = Boolean(clientId && secret);
  function cancel(player) {
    pending.delete(player.xState);
    delete player.xState;
  }
  function begin(room, user, origin) {
    if (!enabled) throw Error('X sign-in unavailable');
    for (const [key, flow] of pending) if (flow.expiry <= clock()) pending.delete(key);
    const player = room.players.get(user);
    cancel(player);
    const state = random(),
      verifier = random(),
      redirect = origin + callback;
    player.xState = state;
    pending.set(state, {
      room: room.id,
      user,
      origin,
      verifier,
      redirect,
      expiry: clock() + 5 * 60 * 1000,
    });
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirect,
      scope: 'tweet.read users.read',
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    return 'https://x.com/i/oauth2/authorize?' + query;
  }
  async function finish(params, user, origin, rooms) {
    const state = params.get('state'),
      flow = pending.get(state);
    if (!flow || flow.user !== user || flow.origin !== origin) return null;
    pending.delete(state);
    const room = rooms.get(flow.room),
      player = room?.players.get(user);
    if (!player || player.xState !== state) return null;
    const back = '/?season=' + room.id + '&x=';
    const active = () =>
      player.xState === state &&
      flow.expiry > clock() &&
      !room.results &&
      room.clock() + room.offset < room.close;
    try {
      if (!active()) return back + 'expired';
      if (params.has('error')) return back + 'cancelled';
      const code = params.get('code');
      if (!code || code.length > 2048 || params.getAll('code').length !== 1) return back + 'failed';
      const opts = { redirect: 'error', signal: AbortSignal.timeout(10000) };
      const response = await transport('https://api.x.com/2/oauth2/token', {
        ...opts,
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: flow.redirect,
          code_verifier: flow.verifier,
        }),
      });
      if (!response.ok) return back + 'failed';
      const { access_token: access } = await response.json();
      if (typeof access !== 'string' || !access) return back + 'failed';
      const profile = await transport('https://api.x.com/2/users/me', {
        ...opts,
        headers: { Authorization: 'Bearer ' + access },
      });
      if (!profile.ok) return back + 'failed';
      const { data } = await profile.json();
      if (typeof data?.username !== 'string' || !/^[a-zA-Z0-9_]{1,15}$/.test(data.username))
        return back + 'failed';
      if (!active()) return back + 'expired';
      player.xHandle = data.username;
      return back + 'connected';
    } catch {
      return back + 'failed';
    } finally {
      if (player.xState === state) delete player.xState;
    }
  }
  return { enabled, begin, finish, cancel };
}
module.exports = { createX, callback };
