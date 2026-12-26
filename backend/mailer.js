const nodemailer = require('nodemailer');

async function createTransport() {
  const useEthereal = String(process.env.MAIL_USE_ETHEREAL || '').toLowerCase() === 'true';
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (useEthereal) {
    const testAccount = await nodemailer.createTestAccount();
    return nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass }
    });
  }
  if (!host || !user || !pass) {
    throw new Error('Missing SMTP configuration. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS in backend/.env or enable MAIL_USE_ETHEREAL=true for testing.');
  }
  return nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
}

async function verifySMTP(transporter) {
  try {
    await transporter.verify();
  } catch (e) {
    throw new Error(`SMTP verification failed: ${e && e.message ? e.message : e}`);
  }
}

async function sendMail({ to, subject, html, text }) {
  const from = process.env.APP_FROM_EMAIL || process.env.SMTP_USER || 'no-reply@example.com';
  const transporter = await createTransport();
  await verifySMTP(transporter);
  const info = await transporter.sendMail({ from, to, subject, html, text });
  const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : undefined;
  return { info, previewUrl };
}

module.exports = { sendMail };
