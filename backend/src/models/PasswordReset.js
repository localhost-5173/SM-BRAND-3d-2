const mongoose = require('mongoose');

const PasswordResetSchema = new mongoose.Schema(
  {
    admin_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AdminUser',
      required: true,
      index: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true
    },
    otp_hash: {
      type: String,
      required: true
    },
    otp_expires_at: {
      type: Date,
      required: true
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0
    },
    last_sent_at: {
      type: Date,
      required: true,
      default: Date.now
    },
    verified_at: {
      type: Date,
      default: null
    },
    reset_token_hash: {
      type: String,
      default: null
    },
    reset_token_expires_at: {
      type: Date,
      default: null
    },
    used: {
      type: Boolean,
      default: false
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 3600 // Auto-cleanup expired/stale reset documents after 1 hour
    }
  },
  {
    timestamps: false
  }
);

PasswordResetSchema.index({ email: 1, used: 1, createdAt: -1 });

module.exports = mongoose.model('PasswordReset', PasswordResetSchema);
