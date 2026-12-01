(function () {
  var params = new URLSearchParams(window.location.search);
  var token = params.get('token') || '';
  if (!token) {
    try { token = window.sessionStorage.getItem('arcvista.webToken') || ''; } catch (error) { token = ''; }
  }
  if (token) {
    try { window.sessionStorage.setItem('arcvista.webToken', token); } catch (error) { /* private mode */ }
    try {
      var clean = new URL(window.location.href);
      clean.searchParams.delete('token');
      window.history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
    } catch (error) { /* keep URL */ }
  }

  var project = String(params.get('project') || '');
  var tab = String(params.get('tab') || '');
  var theme = String(params.get('theme') || '');
  try {
    window.localStorage.setItem('arcvista.lastView', JSON.stringify(project ? { page: 'detail', projectId: project } : { page: 'overview' }));
    if (['overview', 'modules', 'codegraph', 'endpoints', 'conventions', 'wiki', 'workflow'].indexOf(tab) >= 0) {
      window.localStorage.setItem('arcvista.projectTab', tab);
    }
    if (['day', 'night', 'ink', 'system'].indexOf(theme) >= 0) {
      window.localStorage.setItem('arcvista.themeMode', theme);
    }
  } catch (error) { /* storage unavailable */ }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var requestInit = init || {};
    var url = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
    var pathname = '/';
    try { pathname = new URL(url, window.location.href).pathname; } catch (error) { pathname = url; }
    if (pathname.indexOf('/arcvista/') === 0 && token) {
      var headers;
      try {
        headers = new Headers(requestInit.headers || (input instanceof Request ? input.headers : undefined));
      } catch (error) {
        headers = new Headers();
      }
      headers.set('x-arcvista-token', token);
      return nativeFetch(input, Object.assign({}, requestInit, { headers: headers }));
    }
    return nativeFetch(input, requestInit);
  };

  window.__ModuleLoader__ = {
    load: function (definition) { window.__ARC_DEF__ = definition; },
  };
  window.__ARCVISTA_STANDALONE__ = true;
  document.documentElement.setAttribute('data-standalone', 'true');
  window.__ARC_AUTH__ = token
    ? window.fetch('/arcvista/health').then(function (response) { return response.ok; }).catch(function () { return false; })
    : Promise.resolve(false);
})();
