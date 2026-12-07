const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const AdminUserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Administrator name is required'],
      trim: true,
      maxlength: [80, 'Name cannot exceed 80 characters']
    },
    email: {
      type: String,
      required: [true, 'Administrator email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Valid email required']
    },
    password_hash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false // Never return password hash in queries by default
    },
    role: {
      type: String,
      enum: ['admin'],
      default: 'admin'
    },
    last_login: {
      type: Date
    },
    failed_login_attempts: {
      type: Number,
      default: 0,
      min: 0
    },
    lock_until: {
      type: Date,
      default: null
    },
    token_version: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  {
    timestamps: true
  }
);

AdminUserSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password_hash);
};

AdminUserSchema.methods.isLocked = function () {
  return Boolean(this.lock_until && this.lock_until.getTime() > Date.now());
};

module.exports = mongoose.model('AdminUser', AdminUserSchema);
