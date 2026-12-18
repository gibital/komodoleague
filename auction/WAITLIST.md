# Beta waitlist

Open `/waitlist` on the demo server. This page works independently of wallet login, auction cookies and seasons. Email is verified. The X handle and optional Solana public address are self-reported. They must never be used as proof of identity or as authorization to access a seat.

## Configuration

The hosted site hides the signup links and shows a coming-soon page until the volume and SMTP variables are configured. Local development keeps the form visible for review. A missing mail transport or database prevents new signups.

Install dependencies with `npm ci --prefix auction` using Node 24. Set the five mail variables in the repository root's ignored `.env` locally, or as Railway service variables in production. See [the example](../.env.example). Use a dedicated sender authorized by the mail provider, with an app token. Use port 587 with STARTTLS or 465 with implicit TLS. Disable link rewriting for confirmation messages so the URL fragment survives intact.

Run `node auction/waitlist-mail.cjs` from the repository root to test the connection and authentication without sending a message. Restart the server after configuration changes. Local links go back to the local browser host, so open them on that machine. Public confirmation links always go to `https://komodoleague.com/waitlist`.

Local storage is in ignored `artifacts/beta-waitlist`. The public deployment needs a persistent [Railway volume](https://docs.railway.com/volumes) mounted at `/data` with a private, writable `beta-waitlist` subdirectory for the node user. Use one replica. If the volume is root-owned, set `RAILWAY_RUN_UID=0` with the demo Dockerfile. Its startup command prepares that subdirectory and drops privileges before starting Node. Enable backups on the volume. Keep exports private and outside the repo.

## Confirmation and operations

Before storing a request or sending mail, the server converts international domain names to ASCII and screens them against the pinned `disposable-email-domains` list and its wildcard entries. Refresh that dependency periodically. The list can miss new providers. An MX check requires at least one mail exchanger. Domains without an MX record and domains declaring a null MX are rejected.

The server sends only the domain to DNS. Concurrent requests share the lookup, with up to three tries per nameserver within a three-second total deadline. It caches up to 1,000 definite answers for ten minutes. Temporary failures prompt a retry and are never cached. The confirmation link still verifies access to the individual inbox.

The initial request sends a single-use link. Opening the link requires a second, explicit confirmation. The server keeps only the token hash. Links expire after 24 hours. Pending rows are cleaned on use and hourly while the database is open. A matching confirmation inserts one record per normalized email and deletes all pending links for that email. Confirmed details cannot be changed via the public form.

Requests are limited to 12 per client per five minutes and three messages to one address per 24 hours, spaced at least a minute apart. Mail delivery failures can be retried. The server does not expose the list, send beta invitations automatically, or use the entries in the game.

On the host with the database mounted, use the following commands after the first signup request.

- `node auction/waitlist.cjs count` prints the number of confirmed addresses.
- `node auction/waitlist.cjs export` writes confirmed entries as JSON lines to standard output, including request and confirmation times in Unix seconds. Redirect to a private destination.
- `node auction/waitlist.cjs remove` reads one email address from standard input until EOF and removes pending and confirmed entries for that address.

Run `node --test auction/waitlist.test.cjs` to exercise a disposable database and captured mail. These tests never send an email.
