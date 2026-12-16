# Confidential auction prototype

## What the program checks

Each wallet prefunds an auction account once with an amount it chooses, independently of its bids. Native SOL funding is public. A public deposit can hint at the bid amount, especially when a wallet funds exactly one bid. The program keeps SOL in this account until settlement or timeout. The escrow statistic includes final maxima plus referral credits, excluding the rest of the submission fees. Unreserved funds remain available to bid on other eggs in this auction.

The browser runs the Rust prover as WebAssembly. For a bid or raise of d ticks, it encrypts d under the season reader's ElGamal key. The Solana native proof verifier checks two statements.

- A grouped ciphertext validity proof certifies an encrypted amount under the reader key.
- A batched range proof certifies that d minus one and the remaining available balance after the additional fee each fit an unsigned 32-bit integer. The auction checks both commitments against the encrypted amount and the wallet's current balance commitment. A wallet cannot reuse the same balance across two seats.

The auction adds each encrypted increase to both its egg reservation and the global ciphertext. The public daily figure requires a native zero-ciphertext proof that subtracting the proposed total from the aggregate yields encrypted zero. The program checks the proof against its actual state and enforces at least 24 hours and three contributing wallets between publications. The rehearsal advances the chain clock faster. The website retains the prior value and timestamp if the threshold is missed. Final volume counts each maximum once, including losing bids.

## Daily prize calculation

Every 24 hours the local rehearsal computes the prize if the auction closed at that instant. There is no wallet or egg minimum for this calculation. The escrow rule above is independent. The website displays separate timestamps, repeats the same prize when no submissions changed and flags failed updates. It replaces the provisional figure with the program’s final prize at settlement. Each minute represents a day in the 15-minute rehearsal.

The browser shares each bid increment and its Pedersen opening with degree-one polynomials over the Ristretto scalar field. It encrypts one evaluation to each worker using a sealed box. Before accepting a submission the local verifier checks each share commitment against the lock statement’s commitment plus the worker index times the slope commitment. This binds the shared increment to the funded amount. The program verifies its existing proofs and has no MPC instruction.

At each boundary three [MPyC](https://github.com/lschoe/mpyc) processes sum their own shares of accepted increments per bid. They compare boosted maxima in contract priority order. They add four units per submission, two per losing credit and one per quarter-tick of capped seat price. One unit here is 0.0125 SOL. They open only the combined result. The web API uses the existing 0.025 SOL units and can represent a half unit. No per-egg fee, rank, leader or runner-up is published by this calculation. A quiet day or an unusually large bid may allow inferences from the total or its change, even without a new bid from the observer.

This is a single-machine rehearsal. All three keys and the existing reader key are under the same operator’s control, including in persisted room files. The local calculation assumes honest execution. Two shares suffice to reconstruct a value. It does not protect against the operator or establish a publicly verifiable prize.

The [Arcis prototype](mpc/encrypted-ixs/src/lib.rs) separately compiles three encrypted instructions for Arcium. They initialize a private accumulator, process each latest bid in egg and priority order and release the aggregate. These circuits are not connected to a deployed program. A devnet integration needs to bind Arcium inputs to the funded commitments, authenticate the complete ordered snapshot and egg boundaries, restrict publication to one complete snapshot per day, check signed callbacks and replace the single-reader settlement path. Publishing partial accumulators or allowing caller-selected subsets could expose individual contributions. The local sealed boxes and Arcium inputs use different encryption formats.

## Who can learn what

The browser retains the bidder's local amounts and opening in site storage. Bid requests contain proofs, three encrypted shares, a commitment to the sharing polynomial’s slope, the egg number, room and previous receipt identifier. Competitors get no rank, top price, runner-up or per-egg count from the website during bidding. On a public chain, observers can see account activity, identities, egg choices, funding and timing. Multiple wallets can belong to one person. Three contributors reduce simple subtraction leaks but cannot guarantee secrecy against collusion, side information or carefully chosen bids.

The operator controls the reader key and **can decrypt individual bids early**. The program rejects early reveals and false openings, but cannot prevent private decryption by the key holder. Snapshot proofs certify a total, not the operator's behavior. A stronger design needs independently controlled threshold decryption and a policy for aggregate-only releases. A domain-separated shift in the range commitment binds the proof to season, wallet, egg and prior order. Tests include a copy attempt by a wallet with an identical starting balance.

After close, any opening must prove the exact amount of the stored ciphertext. A public deployment of this program would reveal all opened bid amounts. After settlement the website publishes each winning wallet and its starting balance, plus the linked X handle if the winner opted in. Only the winner receives the runner-up receipt. A small starting balance or a known fee can let observers infer the winning bid. Linking X can connect a person to multiple seats and the public activity of a wallet. Settlement needs every bid opened. A missing opening at the deadline cancels the entire auction, and anyone can process each settlement so owners can recover funds. The local program activates one practice vault per win. The standings publish the marked portfolio value, percentage return and rank. Starting balances and changes in displayed value can reveal information about simulated positions.

In ordinary practice an optional Solana message signature links a wallet address to the room’s disposable signing key. One-use challenges expire after two minutes and include the address, origin and room. The server authorizes the browser session for an hour. Disconnect invalidates that session and its trade quotes. A bidder who skips sign-in uses the practice wallet tied to the browser cookie. The operator controls the practice signers.

In a wallet sprint, the connected wallet signs the owner transactions. The client builds a v0 message from the chosen action and local season, and the server simulates it on a disposable ledger copy before review. The local service verifies the signature, exact message, login, deadline and one-time ticket. Its synthetic blockhash binds the action to the rehearsal. Only that local execution skips the network lifetime check. Signature verification stays enabled for execution. No network submission path uses these messages.

The first bid funds the local escrow. The operator pays for temporary proof accounts and recovers their rent when the bid commits. The player pays simulated transaction fees and account rent. After settlement the owner can close the escrow account. After trading, closing the paper seat releases collateral and its rent to the owner. Individual bid accounts remain open for receipts. The operator still knows the bid reader secret and decides final rankings. Snapshots contain sensitive local test keys and simulated balances. Never put production keys in that store.

## Leverage ballots

Each local referendum uses a new RSA-OAEP key pair with SHA-256. The browser encrypts a single choice, binding it to the room, winning egg and current revision. The server verifies eligibility, decrypts to validate the choice and saves only the latest envelope per egg. During voting only the authenticated owner can request their receipt. The public response excludes turnout and choices. At the first request on or after the deadline, the room replaces its ballots and key with the final cap and turnout. A one-vote outcome or knowledge of other votes can reveal a choice by inference.

The local operator has the private key in memory and in the private rehearsal snapshot while voting is open. This protects choices from other participants through the app. It provides no protection from a dishonest operator or earlier snapshot copies. Voting is separate from the bid MPC and the Solana programs. There is no independent proof of the tally.

## Referral visibility and payouts

The native aggregate proof certifies the sum of the unboosted bids. The website adds the funded referral count from the season to compute effective total bids. The bidder’s private receipt includes the number of referral credits earned on that egg. A rise in the count reveals that someone they invited submitted a bid or raise. It gives no amount, target egg or rank. The browser combines the credits with its locally stored maximum. Other bidders cannot see those private receipts through the site. Public program accounts would disclose referral relationships, counts and credit timing. A referral link is a room invitation and can be forwarded. A different wallet or browser profile can belong to the same person. Same-account checks cannot prevent that abuse.

The season host is trusted to provide authentic standings after 30 days. The program validates the recipients against the winning wallets and prevents repeat payment. It cannot verify real trading returns. No payout is exposed to web callers.

## Scope

This prototype uses Solana's native proof verifier. It requires no Helius key. [Helius Privacy Rings](https://www.helius.dev/docs/privacy/concepts/architecture) remain a possible separate funding layer. They would require an escrow integration and testing at the public funding boundary. No audit or live deployment has taken place.
