(function () {
  var root = document.getElementById('root');
  function fail(message) {
    if (!root) return;
    root.innerHTML = '';
    var wrap = document.createElement('main');
    wrap.style.cssText = 'min-height:100vh;display:grid;place-items:center;padding:40px;background:#f1ede3;color:#1b1d15;font:15px/1.6 "IBM Plex Sans","PingFang SC",sans-serif;';
    var box = document.createElement('section');
    box.style.cssText = 'max-width:520px;border:1px solid #c9c2ae;background:#fbf8f0;padding:28px;border-radius:3px;';
    var title = document.createElement('h1');
    title.textContent = 'ArcVista 无法打开';
    title.style.cssText = 'margin:0 0 10px;font:400 30px/1.2 Fraunces,"Noto Serif SC",serif;';
    var text = document.createElement('p');
    text.textContent = message;
    text.style.cssText = 'margin:0;color:#777763;';
    box.appendChild(title);
    box.appendChild(text);
    wrap.appendChild(box);
    root.appendChild(wrap);
  }

  Promise.resolve(window.__ARC_AUTH__ || false).then(function (authorized) {
    if (!authorized) {
      fail('链接无效或已过期。请回到 DSH 的 ArcVista 面板，重新点击「浏览器打开」获取新链接。');
      return;
    }
    var definition = window.__ARC_DEF__;
    if (!definition || typeof definition.factory !== 'function') {
      fail('ArcVista Client 未加载成功，请刷新页面；如果仍然失败，请重启 DSH。');
      return;
    }
    try {
      var React = window.React;
      var ReactDOM = window.ReactDOM;
      var plugin = definition.factory(function (name) { return name === 'react' ? React : undefined; });
      var Main = null;
      var ctx = {
        effect: function (fn) { try { fn(); } catch (error) { /* style cleanup is not needed in the standalone shell */ } },
        slots: {
          inject: function (name, callback) { callback(); },
          register: function (spec, component) { if (spec && spec.name === 'main') Main = component; },
        },
      };
      plugin.apply(ctx);
      if (!Main) throw new Error('ArcVista main slot was not registered');
      ReactDOM.createRoot(root).render(React.createElement(Main));
    } catch (error) {
      fail('ArcVista 启动失败：' + String(error && error.message || error));
    }
  });
})();
