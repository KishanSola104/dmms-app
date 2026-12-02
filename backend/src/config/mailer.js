
const nodemailer = require('nodemailer');

let transporter = null;
let cachedConfigKey = null;

const createTransporter = () => {
    const user = process.env.SMTP_EMAIL?.trim();
    const pass = process.env.SMTP_PASSWORD?.replace(/\s/g, '');
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = Number(process.env.SMTP_PORT || 587);

    if (!user || !pass) {
        transporter = null;
        cachedConfigKey = null;
        const err = new Error(
            'SMTP_EMAIL or SMTP_PASSWORD is missing in environment variables.'
        );
        err.code = 'EMAIL_CONFIG_MISSING';
        throw err;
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

    // Gmail SMTP configuration
    if (
        host.includes('gmail.com') ||
        user.endsWith('@gmail.com')
    ) {
        transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user,
                pass
            },
            ...timeoutOptions
        });
        cachedConfigKey = configKey;

        return transporter;
    }

    // Other SMTP providers
    transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: {
            user,
            pass
        },
        ...timeoutOptions
    });
    cachedConfigKey = configKey;

    return transporter;
};

module.exports = { createTransporter };
