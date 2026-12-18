const pino = require('pino');
const config = require('../config/env');

// JSON logs to stdout; Docker/CloudWatch collect them later.
// Redaction keeps tokens and passwords out of the logs.
const logger = pino({
  level: config.logLevel,
  redact: {
    paths: ['req.headers.authorization', 'password', '*.password', 'req.body.password'],
    censor: '[REDACTED]',
  },
});

module.exports = logger;
