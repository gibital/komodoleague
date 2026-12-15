"""Local three-party MPyC rehearsal. Only the combined prize is opened."""
import json
import socket
import subprocess
import sys
import time


def coordinate(inputs):
    # Private socket pairs instead of TCP listeners. Pass each worker only
    # its own decryption key, ciphertexts and endpoints, all via stdin/fds.
    links = [{} for _ in range(3)]
    for i in range(3):
        for j in range(i):
            links[i][j], links[j][i] = socket.socketpair()
    workers = []
    try:
        for i in range(3):
            fds = {peer: sock.fileno() for peer, sock in links[i].items()}
            inputs[i]["fds"] = fds
            workers.append(subprocess.Popen(
                [sys.executable, "-I", __file__, "-M3", "-I", str(i), "-K64", "--no-log"],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, pass_fds=list(fds.values())))
        for peers in links:
            for sock in peers.values():
                sock.close()
        for worker, data in zip(workers, inputs):
            # Descriptors were inherited before the parent closed its copies.
            worker.stdin.write(json.dumps(data).encode())
            worker.stdin.close()
        deadline = time.monotonic() + 20
        totals = []
        for worker in workers:
            if worker.wait(timeout=max(0, deadline - time.monotonic())):
                raise RuntimeError("prize worker failed")
            totals.append(int(worker.stdout.read()))
        if len(set(totals)) != 1:
            raise RuntimeError("inconsistent prize")
        print(totals[0])
    finally:
        for worker in workers:
            if worker.poll() is None:
                worker.kill()
            worker.wait()


async def calculate(data):
    import asyncio
    from mpyc import asyncoro
    from nacl.public import PrivateKey, SealedBox

    # Use MPyC's normal peer protocol with already-connected local sockets.
    loop = asyncio.get_running_loop()
    mpc.parties[mpc.pid].protocol = loop.create_future()
    for peer, fd in data["fds"].items():
        remote = int(peer) if mpc.pid < int(peer) else None
        await loop.create_connection(
            lambda remote=remote: asyncoro.MessageExchanger(mpc, remote),
            sock=socket.socket(fileno=fd))
    await mpc.parties[mpc.pid].protocol
    mpc.start_time = time.time()

    # The WASM prover already evaluated the degree-one sharing polynomial
    # at pid+1. Instantiate the local share directly, never re-share a bid.
    source = mpc.SecInt(36, p=2**252 + 27742317777372353535851937790883648493)
    # Use the public funding limit for comparison width. No trade or bid
    # values are used to choose it. Secure conversion keeps shares private.
    amount = mpc.SecInt((data["funded"] * 8).bit_length() + 1)
    box = SealedBox(PrivateKey(bytes.fromhex(data["key"])))
    lots = {}
    ticks = [source(sum(int.from_bytes(box.decrypt(bytes.fromhex(e))[:32], "little")
                        for e in envelopes)) for _, _, envelopes in data["bids"]]
    maxima = mpc.convert(ticks, amount)
    # All arithmetic in half-quarters (0.0125 SOL) except ranking (0.025 SOL).
    total = amount(4 * data["submissions"])
    for (lot, credits, _), maximum in zip(data["bids"], maxima):
        effective = maximum * 4 + credits
        total += 2 * credits
        if lot not in lots:
            lots[lot] = (effective, None, amount(credits))
            continue
        first, second, winning_credits = lots[lot]
        # Inputs are in ascending priority order, so ties retain the incumbent.
        wins = effective > first
        other = mpc.if_else(wins, first, effective)
        lots[lot] = (mpc.if_else(wins, effective, first),
                     other if second is None else mpc.max(second, other),
                     mpc.if_else(wins, amount(credits), winning_credits))
    for first, second, winning_credits in lots.values():
        if second is None:
            second = amount(0)
        fee = mpc.min(second + 4, mpc.max(first - 40, amount(0)))
        total += fee - 2 * winning_credits
    result = await mpc.output(total)
    await mpc.shutdown()
    print(result)


if __name__ == "__main__":
    if len(sys.argv) == 1:
        coordinate(json.load(sys.stdin))
    else:
        from mpyc.runtime import mpc
        mpc.run(calculate(json.load(sys.stdin)))
