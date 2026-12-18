const service = require('./service');

async function login(req, res) {
  const result = await service.login(req.body.email, req.body.password);
  res.json({ data: result });
}

// authenticate already loaded the user from the database.
function me(req, res) {
  res.json({ data: req.user });
}

module.exports = { login, me };
