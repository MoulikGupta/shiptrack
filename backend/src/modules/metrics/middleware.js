// Times every request for http_request_duration_seconds (A-08).
const { httpDuration, httpInFlight } = require('./metrics');

// Live update streams stay open for hours; their "duration" would hide the real response times.
const STREAM_PATH = '/api/stream';

/**
 * The route pattern, not the real URL: /api/shipments/:id instead of /api/shipments/42, so the number
 * of label values stays small. Requests that matched no route are grouped as "unmatched".
 */
function routeLabel(req) {
  return req.route ? `${req.baseUrl}${req.route.path === '/' ? '' : req.route.path}` : 'unmatched';
}

function measureRequests(req, res, next) {
  if (req.path === STREAM_PATH) {
    next();
    return;
  }
  const endTimer = httpDuration.startTimer();
  httpInFlight.inc();
  res.on('finish', () => {
    httpInFlight.dec();
    endTimer({ method: req.method, route: routeLabel(req), status: res.statusCode });
  });
  next();
}

module.exports = { measureRequests, routeLabel };
