const { TestEnvironment } = require('jest-environment-jsdom');

class DrandeeJsdomEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();

    if (typeof this.global.fetch === 'undefined' && typeof fetch === 'function') {
      this.global.fetch = fetch;
      this.global.Headers = Headers;
      this.global.Request = Request;
      this.global.Response = Response;
    }

    this.global.__drandeeTestSetLocation = (urlOrParts) => {
      let targetUrl = 'http://localhost/';
      if (typeof urlOrParts === 'string') {
        targetUrl = urlOrParts;
      } else if (urlOrParts && typeof urlOrParts === 'object') {
        const host = urlOrParts.hostname || 'localhost';
        const pathname = urlOrParts.pathname || '/';
        const search = urlOrParts.search || '';
        const protocol = host === 'localhost' ? 'http:' : 'https:';
        const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
        targetUrl = `${protocol}//${host}${normalizedPath}${search}`;
      }
      this.dom.reconfigure({ url: targetUrl });
    };
  }
}

module.exports = DrandeeJsdomEnvironment;
