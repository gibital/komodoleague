// Generate one completed rehearsal and keep it available alongside fresh rooms.
const { Room, createServer } = require('./server.cjs');
const sample = new Room();
sample.handle('preview', 'join');
const final = sample.handle('preview', 'advance');
const port = Number(process.env.KOMODO_AUCTION_PORT || 4207);
createServer({ sample }).listen(port, '127.0.0.1', () => {
  console.log('Komodo League · http://127.0.0.1:' + port + '/?room=' + sample.id);
  console.log({
    ...final.rivalStats,
    submissions: final.economics.submissions,
    prizeSOL: final.economics.prizeUnits / 40,
    fromSeatFeesSOL: final.economics.seatPrizeUnits / 40,
    bidders: final.results.map((e) => e.bidders),
  });
});
