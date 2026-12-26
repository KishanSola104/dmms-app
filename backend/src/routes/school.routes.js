const express = require('express');
const router = express.Router();
const SchoolController = require('../controllers/school.controller');
const { verifyUserAuth } = require('../middlewares/auth.middleware');
const { createRateLimiter } = require('../middlewares/rateLimit.middleware');

const loginLimiter = createRateLimiter({
  name: 'school-login',
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many school login attempts. Please wait a few minutes and try again.'
});

const resetLimiter = createRateLimiter({
  name: 'school-reset',
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: 'Too many password reset requests. Please wait a few minutes and try again.'
});

const codeLimiter = createRateLimiter({
  name: 'reg-code',
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: 'Too many verification code requests. Please wait a few minutes and try again.'
});

const regCodeLimiter = (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode === 429 && body && body.code === 'RATE_LIMIT_EXCEEDED' && body.retryAfterSeconds) {
      const secs = Number(body.retryAfterSeconds);
      const waitText =
        secs >= 60
          ? `${Math.ceil(secs / 60)} minute${Math.ceil(secs / 60) === 1 ? '' : 's'}`
          : `${secs} second${secs === 1 ? '' : 's'}`;
      return originalJson({
        ...body,
        message: `Too many requests. Please wait ${waitText} and try again.`
      });
    }
    return originalJson(body);
  };
  return codeLimiter(req, res, () => {
    res.json = originalJson;
    next();
  });
};

// Public School routes
router.post('/validate-email', codeLimiter, SchoolController.validateEmail);
router.post('/register/send-code', regCodeLimiter, SchoolController.sendRegistrationCode);
router.post('/register/verify-code', regCodeLimiter, SchoolController.verifyRegistrationCode);
router.post('/register', SchoolController.registerSchool);
router.post('/check-uniqueness', SchoolController.checkUniqueness);
router.post('/login', loginLimiter, SchoolController.login);
router.post('/forgot-password', resetLimiter, SchoolController.forgotPassword);

// Protected School routes (requires logged in Administrator)
router.post('/change-password', verifyUserAuth, SchoolController.changeSchoolPassword);

module.exports = router;
