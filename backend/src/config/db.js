const path = require('path');
const mongoose = require('mongoose');
const logger = require('../utils/logger');

// Defensive fallback: ensure backend/.env is loaded if config is required standalone
if (!process.env.MONGODB_URI) {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}

async function connectDB() {
  const uri = process.env.MONGODB_URI ? String(process.env.MONGODB_URI).trim() : '';

  if (!uri) {
    logger.error('MONGODB_URI environment variable is not defined.');
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(uri);
    logger.info(`MongoDB Connected: ${conn.connection.host} / ${conn.connection.name}`);
  } catch (err) {
    if (err.code === 8000 || /bad auth|authentication failed/i.test(err.message)) {
      logger.error('MongoDB Atlas authentication failed (Error 8000: bad auth).');
      logger.error('Action required in Atlas Console (https://cloud.mongodb.com):');
      logger.error('  1. Navigate to Security -> Database Access.');
      logger.error('  2. Verify the Database User exists (Atlas Database Users are separate from Atlas login accounts).');
      logger.error('  3. Ensure username casing matches exactly (Atlas usernames are case-sensitive).');
      logger.error('  4. If unsure of password, click Edit User -> Autogenerate or Edit Password -> Update User.');
      logger.error('  5. Update the <username>:<password> in backend/.env MONGODB_URI.');
    } else {
      logger.error('MongoDB connection error:', err.message);
    }
    process.exit(1);
  }

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB runtime error:', err);
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected. Attempting reconnection...');
  });
}

module.exports = connectDB;
