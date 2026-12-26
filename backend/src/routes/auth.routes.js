const express = require('express');
const router = express.Router();
const AuthController = require('../controllers/auth.controller');
const { verifySchoolSession } = require('../middlewares/schoolAuth.middleware');
const { verifyUserAuth } = require('../middlewares/auth.middleware');
const { createRateLimiter } = require('../middlewares/rateLimit.middleware');

const userLoginLimiter = createRateLimiter({
  name: 'user-login',
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many login attempts. Please wait a few minutes and try again.'
});

const userResetLimiter = createRateLimiter({
  name: 'user-reset',
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: 'Too many password reset requests. Please wait a few minutes and try again.'
});

// Public role discovery from dynamic role_info collection
router.get('/roles', AuthController.getAvailableRoles);

// School session required routes
router.get('/current-school', verifySchoolSession, AuthController.getCurrentSchool);
router.post('/user/login', verifySchoolSession, userLoginLimiter, AuthController.userLogin);
router.post('/user/forgot-password', verifySchoolSession, userResetLimiter, AuthController.userForgotPassword);

// User auth required routes
router.post('/user/first-login-change-password', verifyUserAuth, AuthController.firstLoginChangePassword);

module.exports = router;
