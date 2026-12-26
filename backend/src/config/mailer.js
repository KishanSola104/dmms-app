const fs = require('fs');
const nodemailer = require('nodemailer');

let transporter = null;
let cachedConfigKey = null;

const configError = (message) => {
    const err = new Error(message);
    err.code = 'EMAIL_CONFIG_MISSING';
    return err;
};

// Turns "a@x.com", "Name <a@x.com>", { name, address } or an array into Brevo's format
const toList = (value) =>
    [].concat(value || [])
        .flatMap((item) =>
            typeof item === 'string'
                ? item.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
                : [item]
        )
        .map((item) => {
            if (typeof item !== 'string') {
                return { email: item.address, ...(item.name && { name: item.name }) };
            }
            const match = item.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/);
            if (!match) return { email: item.trim() };
            const name = match[1].trim();
            return { email: match[2].trim(), ...(name && { name }) };
        })
        .filter((item) => item.email);

const toBase64 = (file) => {
    if (file.path) return fs.readFileSync(file.path).toString('base64');
    if (file.encoding === 'base64') return String(file.content);
    return Buffer.from(file.content).toString('base64');
};

// Sends over HTTPS, for hosts that block SMTP ports (Render free plan)
const createBrevoTransporter = (apiKey, senderEmail) => {
    const request = async (path, options = {}) => {
        const res = await fetch(`https://api.brevo.com/v3${path}`, {
            ...options,
            headers: { 'api-key': apiKey, 'content-type': 'application/json' },
            signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
    const reason = `Brevo ${res.status}: ${data.message || 'request failed'}`;
    console.error(reason);
    throw new Error(reason);
}
        return data;
    };

    return {
        verify: async () => {
            await request('/account');
            return true;
        },
        sendMail: async (mail) => {
            const to = toList(mail.to);
            const cc = toList(mail.cc);
            const bcc = toList(mail.bcc);
            const [from] = toList(mail.from);
            const [replyTo] = toList(mail.replyTo);

            const body = {
                // The address must be the sender verified in Brevo
                sender: { email: senderEmail, name: from?.name || 'DMMS' },
                to,
                subject: mail.subject,
                ...(cc.length && { cc }),
                ...(bcc.length && { bcc }),
                ...(replyTo && { replyTo }),
                ...(mail.html && { htmlContent: String(mail.html) }),
                ...(mail.text && { textContent: String(mail.text) }),
                ...(mail.attachments?.length && {
                    attachment: mail.attachments.map((file) => ({
                        name: file.filename || 'attachment',
                        content: toBase64(file)
                    }))
                })
            };

            const data = await request('/smtp/email', {
                method: 'POST',
                body: JSON.stringify(body)
            });

            return {
                messageId: data.messageId,
                accepted: [...to, ...cc, ...bcc].map((r) => r.email),
                rejected: []
            };
        }
    };
};

const createTransporter = () => {
    const user = process.env.SMTP_EMAIL?.trim();
    const brevoKey = process.env.BREVO_API_KEY?.trim();

    if (brevoKey) {
        if (!user) {
            throw configError('SMTP_EMAIL is missing in environment variables.');
        }
        return createBrevoTransporter(brevoKey, user);
    }

    const pass = process.env.SMTP_PASSWORD?.replace(/\s/g, '');
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = Number(process.env.SMTP_PORT || 587);

    if (!user || !pass) {
        transporter = null;
        cachedConfigKey = null;
        throw configError('SMTP_EMAIL or SMTP_PASSWORD is missing in environment variables.');
    }

    const configKey = `${host}:${port}:${user}:${pass}`;

    // Reuse existing transporter only if configuration has not changed
    if (transporter && cachedConfigKey === configKey) {
        return transporter;
    }

    const timeoutOptions = {
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 20000
    };

    const server =
        host.includes('gmail.com') || user.endsWith('@gmail.com')
            ? { service: 'gmail' }
            : { host, port, secure: port === 465 };

    transporter = nodemailer.createTransport({
        ...server,
        auth: { user, pass },
        ...timeoutOptions
    });
    cachedConfigKey = configKey;

    return transporter;
};

module.exports = { createTransporter };