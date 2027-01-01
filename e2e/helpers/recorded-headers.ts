/**
 * What a server behind a forwarder sees. The two of cloudflared were recorded on 1 January 2027 with a quick tunnel
 * (cloudflared 2026.12.2) to a server that only writes down its requests. Addresses and names are replaced.
 */
const cloudflared = {
  'accept-encoding': 'gzip',
  'cdn-loop': 'cloudflare; loops=1; subreqs=1',
  'cf-connecting-ip': '203.0.113.7',
  'cf-ew-via': '15',
  'cf-ipcountry': 'GB',
  'cf-ray': 'a72e387cead7f4c1-LHR',
  'cf-visitor': '{"scheme":"https"}',
  'cf-warp-tag-id': '00000000-0000-4000-8000-000000000000',
  'cf-worker': 'trycloudflare.com',
  'x-forwarded-for': '203.0.113.7',
  'x-forwarded-proto': 'https',
};

export const TUNNEL_NAME = 'four-random-english-words.trycloudflare.com';

export const RECORDED: Record<string, Record<string, string>> = {
  'cloudflared, default': { ...cloudflared, host: TUNNEL_NAME },
  'cloudflared, httpHostHeader set to localhost': { ...cloudflared, host: 'localhost', 'x-forwarded-host': TUNNEL_NAME },
  // From the documentation of nginx, with the headers that most guides add
  'nginx with the usual headers': { host: 'localhost', 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7' },
};
