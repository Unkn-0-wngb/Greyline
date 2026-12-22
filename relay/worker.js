const open = /(^|\.)(cotrip\.org|trafficwise\.org)$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, key, host, ...path] = url.pathname.split('/');
    if (request.method !== 'GET' || key !== env.KEY || !open.test(host)) return new Response('Not found', { status: 404 });
    return fetch(`https://${host}/${path.join('/')}${url.search}`);
  },
};
