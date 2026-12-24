const service = require('./service');
const audit = require('../audit/service');
const { setRefreshCookie, clearRefreshCookie, readRefreshCookie } = require('./refreshCookie');

// The refresh token goes only into the httpOnly cookie, never into the JSON body (A-11).
function sendSession(res, { refreshToken, ...session }) {
  setRefreshCookie(res, refreshToken);
  res.json({ data: session });
}

async function login(req, res) {
  sendSession(res, await service.login(req.body.email, req.body.password, audit.contextFrom(req)));
}

async function refresh(req, res) {
  try {
    sendSession(res, await service.refresh(readRefreshCookie(req), audit.contextFrom(req)));
  } catch (err) {
    // A refused cookie is useless: tell the browser to drop it.
    clearRefreshCookie(res);
    throw err;
  }
}

async function logout(req, res) {
  await service.logout(readRefreshCookie(req));
  clearRefreshCookie(res);
  res.status(204).end();
}

async function changePassword(req, res) {
  await service.changePassword(req.user, req.body, readRefreshCookie(req), audit.contextFrom(req));
  res.status(204).end();
}

// authenticate already loaded the user from the database.
function me(req, res) {
  res.json({ data: req.user });
}

module.exports = { login, refresh, logout, changePassword, me };
