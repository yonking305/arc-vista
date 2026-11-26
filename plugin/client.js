window.__ModuleLoader__.load({
  id: 'dsh-arcvista',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    function ArcVistaEntry({ wide }) {
      const openPlatform = () => {
        const configured = window.localStorage.getItem('arcvista.platformUrl')
          || window.__ARCVISTA_PLATFORM_URL__
          || 'http://127.0.0.1:5173';
        const url = new URL(configured, window.location.origin).href;
        window.open(url, '_blank', 'noopener,noreferrer');
      };
      const mark = h('svg', {
        width: 16,
        height: 16,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('circle', { cx: 12, cy: 12, r: 8.5 }),
      h('circle', { cx: 12, cy: 12, r: 3 }),
      h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' }));
      return h('button', {
        type: 'button',
        title: '打开 ArcVista 平台',
        'aria-label': '打开 ArcVista 平台',
        onClick: openPlatform,
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: wide ? 'flex-start' : 'center',
          gap: 8,
          width: wide ? 'auto' : 32,
          minWidth: 32,
          flexShrink: 0,
          height: 32,
          padding: wide ? '0 8px' : 0,
          border: 0,
          borderRadius: 6,
          background: 'transparent',
          color: 'inherit',
          font: 'inherit',
          fontSize: 12,
          cursor: 'pointer',
          opacity: 0.78,
        },
      }, mark, wide ? h('span', null, 'ArcVista') : null);
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'arcvista',
          order: 20,
          label: 'ArcVista',
        }, ArcVistaEntry));
      },
    };
  },
});
