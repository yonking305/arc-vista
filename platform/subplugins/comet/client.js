/**
 * Comet bundle Client half: one Comet row beside the Harness' own sidebar
 * entries. Selecting it shows the local Comet Dashboard in the main column,
 * served through the Host's loopback proxy so the Dashboard's same-origin
 * checks stay intact. The row can also fall back to the right Sidebar browser.
 *
 * The Host half owns the `comet dashboard` process, its proxy, and the URL
 * handoff; this module only renders what the Host returns.
 */
window.__ModuleLoader__.load({
  id: 'comet-dsh-plugin',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'comet-plugin';
    const DASHBOARD_ENDPOINT = '/comet-plugin/dashboard';
    const CLIENT_ICON = 'data:image/png;base64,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';

    const dictionaries = {
      zh: {
        nav: 'Comet',
        title: 'Comet Dashboard',
        refresh: '刷新',
        openSidebar: '在右侧栏打开',
        loading: '正在打开 Comet Dashboard…',
        noSession: '请先打开一个会话，再从这里打开 Comet Dashboard。',
        failed: '打开 Comet Dashboard 失败',
      },
      en: {
        nav: 'Comet',
        title: 'Comet Dashboard',
        refresh: 'Refresh',
        openSidebar: 'Open in sidebar',
        loading: 'Opening the Comet Dashboard…',
        noSession: 'Open a conversation first, then open the Comet Dashboard here.',
        failed: 'Could not open the Comet Dashboard',
      },
    };

    /** Read a value from a store-like source without depending on one shape. */
    function readSnapshot(source) {
      if (source === undefined || source === null) return undefined;
      try {
        if (typeof source === 'function') return source();
        if (typeof source.getSnapshot === 'function') return source.getSnapshot();
        if (typeof source.get === 'function') return source.get();
      } catch {
        return undefined;
      }
      return source;
    }

    function sessionIdOf(value) {
      if (typeof value === 'string' && value !== '') return value;
      if (value !== null && typeof value === 'object') {
        if (typeof value.key === 'string' && value.key !== '') return value.key;
        if (typeof value.sessionId === 'string' && value.sessionId !== '') return value.sessionId;
      }
      return undefined;
    }

    /** Resolve the Session the UI shows, from the services that publish it. */
    function readCurrentSessionId(ctx) {
      const uiSession = ctx.get('uiSession');
      const fromUi = sessionIdOf(readSnapshot(uiSession?.adapter?.current));
      if (fromUi !== undefined) return fromUi;
      return sessionIdOf(readSnapshot(ctx.get('sidebarRight')?.mounted));
    }

    function delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /** The Comet logo, as a small transparent image the sidebar row can render. */
    function CometLogo({ size }) {
      const edge = typeof size === 'number' && size > 0 ? size : 16;
      return h('img', {
        src: CLIENT_ICON,
        width: edge,
        height: edge,
        alt: '',
        'aria-hidden': true,
        style: { display: 'block', objectFit: 'contain' },
      });
    }

    /** Ask the Host for the Session workspace's Dashboard addresses. */
    function requestDashboard(sessionId) {
      return fetch(DASHBOARD_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      }).then(async (response) => {
        let body;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (
          !response.ok ||
          body === null ||
          typeof body.url !== 'string' ||
          typeof body.webUrl !== 'string'
        ) {
          const reason = body !== null ? (body.message ?? body.error) : null;
          throw new Error(reason ? String(reason) : `HTTP ${response.status}`);
        }
        return { url: body.url, webUrl: body.webUrl };
      });
    }

    /** Open the Dashboard in the right Sidebar once its Session surface mounts. */
    async function openWhenMounted(sidebarRight, url, timeoutMs = 4_000) {
      const deadline = Date.now() + timeoutMs;
      let lastError;
      while (Date.now() < deadline) {
        try {
          sidebarRight.openTab('browser', { params: { url } });
          return;
        } catch (error) {
          lastError = error;
          await delay(80);
        }
      }
      throw lastError ?? new Error('The right Sidebar did not become available.');
    }

    const styles = {
      page: {
        height: '100%',
        overflow: 'hidden',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--dsw-alias-bg-base, #fff)',
        color: 'var(--dsw-alias-label-primary, #1f2329)',
        fontFamily: 'inherit',
      },
      toolbar: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        flex: 'none',
        padding: '8px 12px',
        borderBottom: '1px solid var(--dsw-alias-border-l1, #e5e6eb)',
        background: 'var(--dsw-alias-bg-layer-1, #fff)',
      },
      label: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        minWidth: 0,
        fontSize: '13px',
        fontWeight: 600,
      },
      spacer: { flex: 1 },
      button: {
        border: '1px solid var(--dsw-alias-border-l1, #e5e6eb)',
        background: 'var(--dsw-alias-bg-layer-1, #fff)',
        color: 'var(--dsw-alias-label-primary, #1f2329)',
        borderRadius: '6px',
        padding: '3px 10px',
        fontSize: '12px',
        lineHeight: '18px',
        cursor: 'pointer',
        fontFamily: 'inherit',
        whiteSpace: 'nowrap',
      },
      frame: {
        flex: '1 1 auto',
        minHeight: 0,
        width: '100%',
        border: '0',
        display: 'block',
        background: 'var(--dsw-alias-bg-base, #fff)',
      },
      centered: {
        flex: '1 1 auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      },
      card: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '12px',
        maxWidth: '420px',
        textAlign: 'center',
      },
      text: {
        margin: 0,
        fontSize: '14px',
        lineHeight: '22px',
        color: 'var(--dsw-alias-label-secondary, #4e5969)',
      },
      error: {
        margin: 0,
        fontSize: '14px',
        lineHeight: '22px',
        color: 'var(--dsw-alias-state-error-primary, #cb2634)',
      },
    };

    function CenterNote({ error, message, children }) {
      return h(
        'div',
        { style: styles.centered },
        h(
          'div',
          { style: styles.card },
          h(CometLogo, { size: 40 }),
          h('p', { style: error ? styles.error : styles.text }, message),
          children,
        ),
      );
    }

    /**
     * Main-panel body for the Comet row: the Dashboard framed by the Host's
     * loopback proxy, with refresh and a right-Sidebar fallback.
     */
    function CometPanel({ t, resolveSessionId, openInSidebar }) {
      const [state, setState] = React.useState({ status: 'loading' });
      const [nonce, setNonce] = React.useState(0);
      const started = React.useRef(false);
      const sessionRef = React.useRef(undefined);

      const load = () => {
        const sessionId = resolveSessionId();
        if (sessionId === undefined) {
          setState({ status: 'no-session' });
          return;
        }
        sessionRef.current = sessionId;
        setState({ status: 'loading' });
        requestDashboard(sessionId).then(
          (dashboard) => setState({ status: 'ready', webUrl: dashboard.webUrl }),
          (error) => setState({ status: 'error', message: String(error?.message ?? error) }),
        );
      };

      React.useEffect(() => {
        if (started.current) return;
        started.current = true;
        load();
      }, []);

      const refresh = () => {
        setNonce((value) => value + 1);
        load();
      };
      const showInSidebar = () => {
        const sessionId = sessionRef.current;
        if (sessionId === undefined) return;
        openInSidebar(sessionId).catch((error) => {
          console.warn('[comet] could not open the Dashboard in the sidebar:', error);
        });
      };

      if (state.status === 'no-session') {
        return h(CenterNote, { message: t('noSession') });
      }
      if (state.status === 'loading') {
        return h(CenterNote, { message: t('loading') });
      }
      if (state.status === 'error') {
        return h(
          CenterNote,
          { error: true, message: `${t('failed')}: ${state.message}` },
          h('button', { type: 'button', style: styles.button, onClick: refresh }, t('refresh')),
        );
      }
      return h(
        'div',
        { style: styles.page },
        h(
          'div',
          { style: styles.toolbar },
          h('span', { style: styles.label }, h(CometLogo, { size: 16 }), t('title')),
          h('div', { style: styles.spacer }),
          h('button', { type: 'button', style: styles.button, onClick: refresh }, t('refresh')),
          h(
            'button',
            { type: 'button', style: styles.button, onClick: showInSidebar },
            t('openSidebar'),
          ),
        ),
        h('iframe', {
          key: nonce,
          src: state.webUrl,
          title: t('title'),
          style: styles.frame,
          allow: 'clipboard-read; clipboard-write; fullscreen',
        }),
      );
    }

    return {
      name: NS,
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'comet: client dictionaries');
        const t = ctx.locale.bind(NS);
        // The row needs the Harness' sidebar entries, the frame's panel actions,
        // and — for the fallback — the right Sidebar's browser navigation.
        ctx.inject(['sidebarRight', 'layout'], (scoped) => {
          const face = scoped.sidebarRight;
          const lastSessionId = { value: undefined };
          const track = () => {
            const sessionId = readCurrentSessionId(scoped);
            if (sessionId !== undefined) lastSessionId.value = sessionId;
          };
          track();
          const trackSource = (source) => {
            if (source === null || typeof source !== 'object') return;
            if (typeof source.subscribe !== 'function') return;
            scoped.effect(() => source.subscribe(track), 'comet: on-screen Session');
          };
          trackSource(scoped.get('uiSession')?.adapter?.current);
          trackSource(face?.mounted);
          const resolveSessionId = () => readCurrentSessionId(scoped) ?? lastSessionId.value;

          const openInSidebar = async (sessionId) => {
            const dashboard = await requestDashboard(sessionId);
            // The right Sidebar acts on the Session surface on screen; selecting
            // the conversation back mounts that surface again.
            scoped.layout.selectPanel(null);
            await openWhenMounted(face, dashboard.url);
          };

          scoped.slots.inject('sidebar.panellist', () =>
            scoped.slots.register(
              { name: 'sidebar.panellist', id: 'comet', order: 30, label: () => t('nav') },
              (owner = {}) => h(CometLogo, { size: owner.size }),
            ),
          );
          scoped.slots.inject('main', () =>
            scoped.slots.register({ name: 'main', key: 'comet' }, () =>
              h(CometPanel, { t, resolveSessionId, openInSidebar }),
            ),
          );
        });
      },
    };
  },
});
