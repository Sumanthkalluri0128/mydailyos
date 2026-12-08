// Tiny HTTP helpers shared by all routes.

class HttpError extends Error {
  // `code` is a stable, machine-readable name (for example PASSWORD_NOT_SET) that apps can translate; `message` stays English.
  constructor(status, message, code, params) {
    super(message);
    this.status = status;
    if (code) this.code = code;
    if (params) this.params = params;   // values to put in a translated sentence, e.g. { field: 'age', min: 18, max: 100 }
  }
}

/** Wraps an async route so thrown errors become JSON responses (Express 4 doesn't do this). */
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json(err.code ? { success: false, code: err.code, message: err.message, ...(err.params ? { params: err.params } : {}) } : { success: false, message: err.message });
    }
    if (err && err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err && err.name === 'CastError') {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    if (err && err.code === 11000) {
      return res.status(409).json({ success: false, message: 'Duplicate entry' });
    }
    return next(err);
  });

module.exports = { HttpError, wrap };
