const { parseEnv } = require('node:util');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const nodemailer = require('nodemailer');

function settings(hosted) {
  let local = {};
  if (!hosted) {
    try { local = parseEnv(readFileSync(join(__dirname, '../.env'), 'utf8')); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  return { ...local, ...process.env };
}

function mailer(env) {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, WAITLIST_FROM: from } = env;
  const port = Number(env.SMTP_PORT || 587);
  if (!host || !user || !pass || ![465, 587].includes(port) || !/^[^\s<>@,]+@[^\s<>@,]+$/.test(from || '')) return;
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: true, auth: { user, pass },
    tls: { minVersion: 'TLSv1.2' }, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return {
    verify: () => transport.verify(),
    send: message => transport.sendMail({ from: { name: 'Komodo League', address: from }, ...message }),
  };
}

function confirmation({ email, handle, wallet }, link) {
  // The only interpolated fields are validated alphanumeric identifiers and a server-built URL.
  const details = '@' + handle + (wallet ? ' · Solana ' + wallet : '');
  const notice = 'This link expires in 24 hours. If you didn’t request this or the details are wrong, ignore this email.';
  return {
    to: email,
    subject: 'Confirm your spot on the Komodo League beta waitlist',
    text: 'Komodo League\n\nConfirm your email to join the beta waitlist and receive a launch email.\n\n' +
      details + '\n\n' + link + '\n\n' + notice,
    html: `<div style="max-width:520px;padding:32px;background:#10271f;color:#f7f5e9;font:16px/1.55 Arial,sans-serif">
      <strong style="color:#d7f49d">KOMODO LEAGUE</strong>
      <h1 style="font:36px Georgia,serif">One last step</h1>
      <p>Confirm your email to join the beta waitlist and receive a launch email.</p>
      <p style="overflow-wrap:anywhere">${details}</p>
      <p><a style="display:inline-block;background:#d7f49d;color:#10271f;padding:12px 20px;border-radius:24px;text-decoration:none" href="${link}">Review and confirm →</a></p>
      <small>${notice}</small></div>`,
  };
}

if (require.main === module) {
  const smtp = mailer(settings(process.env.RAILWAY_PUBLIC_DOMAIN || process.env.KOMODO_DEMO_DOMAIN));
  if (!smtp) throw Error('Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and WAITLIST_FROM.');
  smtp.verify().then(() => console.log('SMTP connection and login verified. No message sent.')).catch(err => {
    console.error('SMTP verification failed.', err.code);
    process.exitCode = 1;
  });
}

module.exports = { settings, mailer, confirmation };
