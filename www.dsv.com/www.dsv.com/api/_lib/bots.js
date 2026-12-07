/**
 * Detect crawlers / scrapers / headless bots from User-Agent.
 * Used to keep bots out of support chat and client-info endpoints.
 */
const BOT_UA =
  /bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|outbrain|pinterest|redditbot|slackbot|vkshare|w3c_validator|whatsapp|telegrambot|applebot|duckduckbot|baiduspider|yandex|sogou|exabot|facebot|ia_archiver|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|chatgpt|claudebot|anthropic|ccbot|cohere|meta-externalagent|google-extended|amazonbot|bytespider|headlesschrome|phantomjs|selenium|puppeteer|playwright|curl\/|wget\/|python-requests|python-urllib|go-http-client|scrapy|httpclient|libwww|okhttp|java\/|php\/|perl|ruby|node-fetch|axios\//i;

function headerValue(req, name) {
  const raw = (req && req.headers && (req.headers[name] || req.headers[String(name).toLowerCase()])) || "";
  return String(Array.isArray(raw) ? raw[0] : raw).trim();
}

function requestUserAgent(req) {
  return headerValue(req, "user-agent");
}

function isBotUserAgent(ua) {
  const value = String(ua || "").trim();
  if (!value) return true;
  if (value.length < 12) return true;
  return BOT_UA.test(value);
}

function isBotRequest(req) {
  return isBotUserAgent(requestUserAgent(req));
}

module.exports = {
  isBotRequest,
  isBotUserAgent,
  requestUserAgent
};
