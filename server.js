const geoip = require('geoip-lite');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
app.set('trust proxy', 1);

const server = require('http').createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 4096
});

app.use(express.static(__dirname + '/public'));

let waiting = new Set();
let pairs = new Map();
let last = new Map();

const bad = /fuck|shit|bitch|asshole|bastard|chutiya|banchod|madarchod|khanki|bal\b|বাল|খানকি|চুদ|মাদারচোদ|হারামজাদা|শালা/iu;

const link = /(https?:|www\.|\b[\w-]+\s*\.\s*(com|net|org|io|xyz|me|bd|gg|co|app|dev|info)\b)/iu;

io.use((s, next) => {
  const forwarded =
    s.handshake.headers['x-forwarded-for'];

  let ip = s.handshake.address;

  if (
    process.env.RENDER === 'true' &&
    typeof forwarded === 'string'
  ) {
    ip = forwarded.split(',').pop().trim();
  }

  ip = ip.replace(/^::ffff:/, '');

  const geo = geoip.lookup(ip);
  const country = geo?.country;

  console.log('Country check:', country || 'Unknown');

  if (country === 'BD') {
    return next();
  }

  if (
    !country &&
    process.env.ALLOW_UNKNOWN_IP === '1'
  ) {
    return next();
  }

  if (
    (ip === '127.0.0.1' || ip === '::1') &&
    process.env.ALLOW_LOCAL === '1'
  ) {
    return next();
  }

  next(new Error('Bangladesh only'));
});

function end(s) {
  waiting.delete(s.id);

  const p = pairs.get(s.id);
  pairs.delete(s.id);

  if (p) {
    pairs.delete(p);
    io.to(p).emit('ended');
  }

  s.emit('ended');
}

function find(s) {
  end(s);

  for (const p of waiting) {
    if (
      p === s.id ||
      !io.sockets.sockets.has(p)
    ) continue;

    waiting.delete(p);

    pairs.set(s.id, p);
    pairs.set(p, s.id);

    io.to(p).emit('matched');
    s.emit('matched');

    return;
  }

  waiting.add(s.id);
  s.emit('waiting');
}

function count() {
  io.emit('online', io.sockets.sockets.size);
}

io.on('connection', s => {
  count();

  s.on('find', () => find(s));
  s.on('leave', () => end(s));
  s.on('report', () => end(s));

  s.on('message', v => {
    if (
      typeof v !== 'string' ||
      !pairs.has(s.id)
    ) return;

    v = v.trim().normalize('NFKC');

    if (
      !v ||
      v.length > 500 ||
      bad.test(v) ||
      link.test(v)
    ) {
      s.emit(
        'blocked',
        'এই মেসেজ পাঠানো যাবে না।'
      );
      return;
    }

    if (
      Date.now() - (last.get(s.id) || 0) < 600
    ) return;

    last.set(s.id, Date.now());

    s.emit('sent', v);
    io.to(pairs.get(s.id)).emit('message', v);
  });

  s.on('disconnect', () => {
    end(s);
    last.delete(s.id);
    count();
  });
});

server.listen(
  process.env.PORT || 3000,
  '0.0.0.0',
  () => console.log('OCHENA server is running')
);
