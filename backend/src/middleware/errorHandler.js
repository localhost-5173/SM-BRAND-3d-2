const crypto = require('crypto');
const logger = require('../utils/logger');

function errorHandler(err, req, res, next) {
  // Correlation id: lets an operator match a generic client message to the full server log.
  const errorRef = crypto.randomUUID();

  // Log full stack trace internally
  logger.error(`[${errorRef}] ${req.method} ${req.url} - ${err.message}`, err.stack);

  // 1. JSON Body Parser Syntax Error (malformed JSON payload)
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'BAD_REQUEST',
        message: 'Malformed JSON payload syntax.'
      }
    });
  }

  // 2. Multer File Upload Errors
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'File size exceeds maximum limit of 8 MB.'
      }
    });
  }
  if (err.code === 'INVALID_FILE_TYPE') {
    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message
      }
    });
  }

  // 2b. JSON body larger than the limit configured for this endpoint group
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the maximum allowed size for this endpoint.'
      }
    });
  }

  // 3. Mongoose Schema Validation Errors
  if (err.name === 'ValidationError') {
    const details = Object.keys(err.errors).map(field => ({
      field: field,
      issue: err.errors[field].message
    }));

    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed for one or more fields.',
        details: details
      }
    });
  }

  // 4. Mongoose Duplicate Key Error (E11000)
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: `An entry with this ${field} already exists.`
      }
    });
  }

  // 5. Mongoose CastError (e.g. malformed ObjectId query)
  // The raw value is not echoed back: it is caller-supplied cast input and can contain
  // internal field paths (F-10).
  if (err.name === 'CastError') {
    return res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.'
      }
    });
  }

  // 6. Generic Custom Application Errors
  // 5xx responses never echo internal error text (F-10): the detail stays in the server
  // log under `ref`, and the caller receives a fixed message plus that reference.
  const statusCode = err.statusCode || 500;

  if (statusCode >= 500) {
    return res.status(statusCode).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal server error occurred.',
        ref: errorRef
      }
    });
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      code: err.code || 'BAD_REQUEST',
      message: err.message || 'Request could not be processed.'
    }
  });
}

module.exports = errorHandler;
