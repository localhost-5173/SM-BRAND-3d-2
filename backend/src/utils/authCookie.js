/**
 * Shared `token` cookie attributes and clearing helper.
 * Kept in one place so login, logout, password reset and the auth middleware always
 * agree on the attributes used when setting and when deleting the session cookie.
 */

const TOKEN_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/'
};

function clearTokenCookie(res) {
  res.clearCookie('token', TOKEN_COOKIE_OPTIONS);
}

module.exports = { TOKEN_COOKIE_OPTIONS, clearTokenCookie };
