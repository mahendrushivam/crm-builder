import { Router } from 'express';
import {
  forgotPassword,
  login,
  logout,
  me,
  register,
  resetPassword,
  updateMe,
} from './auth.controller.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../lib/http.js';
import { ipAndEmailKey, rateLimit } from '../../lib/rateLimit.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const loginLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  max: 10,
  key: ipAndEmailKey,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});
const loginIpLimiter = rateLimit({ windowMs: FIFTEEN_MINUTES, max: 100 });
const registerLimiter = rateLimit({ windowMs: ONE_HOUR, max: 10 });
const forgotPasswordLimiter = rateLimit({ windowMs: FIFTEEN_MINUTES, max: 5, key: ipAndEmailKey });
const resetPasswordLimiter = rateLimit({ windowMs: FIFTEEN_MINUTES, max: 10 });

export const authRouter = Router();

authRouter.post('/register', registerLimiter, asyncHandler(register));
authRouter.post('/login', loginIpLimiter, loginLimiter, asyncHandler(login));
authRouter.post('/logout', logout);
authRouter.get('/me', requireAuth, asyncHandler(me));
authRouter.patch('/me', requireAuth, asyncHandler(updateMe));
authRouter.post('/forgot-password', forgotPasswordLimiter, asyncHandler(forgotPassword));
authRouter.post('/reset-password', resetPasswordLimiter, asyncHandler(resetPassword));
