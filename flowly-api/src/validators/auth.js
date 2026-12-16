'use strict';
const { z } = require('./common');

const email = z.string().trim().toLowerCase().max(255).email('must be a valid email address');

/** NIST SP 800-63B-aligned: length first (8–72; bcrypt reads max 72 bytes), plus letter + number. */
const password = z
  .string()
  .min(8, 'must be at least 8 characters')
  .max(72, 'must be at most 72 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), {
    message: 'must contain at least one letter and one number',
  });

const displayName = z.string().trim().min(1, 'is required').max(60, 'must be at most 60 characters');

const register = z.object({ email, displayName, password });
const login = z.object({ email, password: z.string().min(1, 'is required').max(200) });
const changePassword = z
  .object({ currentPassword: z.string().min(1, 'is required').max(200), newPassword: password })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'must differ from the current password',
    path: ['newPassword'],
  });
const updateMe = z
  .object({ displayName: displayName.optional(), currency: z.enum(['UZS', 'USD', 'EUR']).optional() })
  .refine((v) => v.displayName !== undefined || v.currency !== undefined, {
    message: 'provide displayName or currency',
  });
const deleteMe = z.object({ password: z.string().min(1, 'is required').max(200) });

module.exports = { register, login, changePassword, updateMe, deleteMe, password };
