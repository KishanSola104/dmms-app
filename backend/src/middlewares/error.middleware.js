const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error(`[Error ${statusCode}] ${req.method} ${req.originalUrl}: ${err.name || 'Error'}`);
  }

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map(val => val.message);
    return res.status(400).json({
      success: false,
      message: messages.join(', ')
    });
  }

  if (err.name === 'CastError' || err.name === 'BSONError') {
    return res.status(400).json({
      success: false,
      message: 'The requested record identifier is invalid.'
    });
  }

  if (err.code === 11000) {
    const field = err.keyValue ? Object.keys(err.keyValue)[0] : 'record';
    return res.status(400).json({
      success: false,
      message: `A record with this ${field} already exists.`
    });
  }

  if (err.message && err.message.includes('Only JPG, JPEG, and PNG')) {
    return res.status(400).json({
      success: false,
      message: err.message
    });
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      success: false,
      message: 'The uploaded file is too large. Please upload a smaller file.'
    });
  }

  // Never expose stack traces, SMTP strings, or generic "Server Error" messages
  const rawMessage = typeof err.message === 'string' ? err.message : '';
  const looksInternal = /smtp|econn|enotfound|etimedout|stack|mongo|cast to objectid|syntaxerror|typeerror|referenceerror/i.test(rawMessage);

  const safeMessage =
    statusCode >= 500 && (!rawMessage || looksInternal)
      ? 'We could not complete your request right now. Please try again in a moment.'
      : looksInternal
        ? 'We could not complete your request. Please check your input and try again.'
        : rawMessage || 'Unable to complete your request. Please try again.';

  const body = {
    success: false,
    message: safeMessage
  };
  if (err.code && typeof err.code === 'string') body.code = err.code;
  if (err.fieldErrors) body.fieldErrors = err.fieldErrors;
  if (err.suggestion) body.suggestion = err.suggestion;
  if (err.suggestedDomain) body.suggestedDomain = err.suggestedDomain;
  if (err.isTypo) body.isTypo = true;
  if (err.retryAfterSeconds) body.retryAfterSeconds = err.retryAfterSeconds;
  if (err.requiresConfirmationCode) body.requiresConfirmationCode = true;

  return res.status(statusCode).json(body);
};

module.exports = errorHandler;
