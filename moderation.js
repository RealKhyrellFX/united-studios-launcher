
// UNITED STUDIOS MODERATION
// Load after the main launcher script.

(function () {
  'use strict';

  const db = window.db;
  if (!db) {
    console.error('[United Studios] Supabase client missing.');
    return;
  }

  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  const fmt = value =>
    value ? new Date(value).toLocaleString('en-GB') : 'Never';

  const escapeText = value => String(value ?? '');

  document.head.append(el('style', {}, `
    #ban {
      position:fixed; inset:0; z-index:2147483000;
      display:none; overflow:auto; background:#050505;
      color:white; text-align:center;
      font-family:Inter,"Segoe UI",Arial,sans-serif;
    }
    #ban.on { display:flex; }
    #ban:before {
      content:""; position:fixed; inset:0; pointer-events:none;
      background:radial-gradient(ellipse at center,rgba(110,0,0,.4),#000 72%),
      repeating-linear-gradient(0deg,rgba(255,0,0,.06) 0 1px,transparent 1px 4px);
      animation:bpulse 4s infinite;
    }
    .bw {
      position:relative; margin:auto; max-width:780px;
      width:100%; padding:40px 24px;
    }
    .bw svg {
      width:104px;height:104px;stroke:#e01010;fill:none;
      stroke-width:2;filter:drop-shadow(0 0 20px #f00);
    }
    .bw h1 {
      position:relative;margin:16px 0;
      font-size:clamp(42px,10vw,104px);
      font-weight:900;letter-spacing:-4px;line-height:1;
      color:#e51212;text-shadow:0 0 34px rgba(255,0,0,.55);
    }
    .bs {font-size:18px;color:#c99;margin:0 0 28px}
    .bd {
      border:1px solid #5a0000;background:rgba(38,0,0,.6);
      border-radius:8px;padding:8px 20px;text-align:left;
      box-shadow:0 0 40px rgba(160,0,0,.25);
    }
    .br {
      display:flex;gap:20px;justify-content:space-between;
      padding:12px 0;border-bottom:1px solid #320000;font-size:15px;
    }
    .br:last-child {border:0}
    .br span {
      color:#a55;text-transform:uppercase;letter-spacing:2px;
      font-size:11px;padding-top:3px;flex:none;
    }
    .br b {font-weight:600;text-align:right;overflow-wrap:anywhere}
    .bbtn {
      margin:24px 8px 0;height:44px;padding:0 22px;
      border-radius:6px;border:1px solid #7a0000;
      background:#1a0000;color:#ffb3b3;font-weight:600;
      cursor:pointer;
    }
    .bbtn:hover {background:#350000}

    #gate-warning {
      display:none;margin:10px 0;padding:10px 12px;
      border:1px solid #795b23;border-radius:7px;
      background:#30240f;color:#f0d49a;font-size:13px;
    }

    #mod .row {
      display:flex;gap:8px;max-width:560px;margin-bottom:12px;
    }
    #mod input {
      background:#202024;color:#f2f2f3;border:1px solid #3d3d42;
      border-radius:6px;padding:9px;font:14px Inter,Arial,sans-serif;
      flex:1;min-width:0;
    }
    #mod td .btn2 {
      margin:0 6px 4px 0;padding:6px 10px;font-size:12px;
    }
    #mod .mod-table {
      width:100%;border-collapse:collapse;font-size:13px;margin:8px 0 16px;
    }
    #mod .mod-table td,#mod .mod-table th {
      text-align:left;padding:7px;border-bottom:1px solid #2a2a2e;
      overflow-wrap:anywhere;
    }

    #mod-overlay {
      position:fixed;inset:0;z-index:2147482000;
      display:none;align-items:center;justify-content:center;
      padding:20px;background:rgba(0,0,0,.82);
      font-family:Inter,"Segoe UI",Arial,sans-serif;color:#f2f2f3;
    }
    #mod-overlay.open {display:flex}
    .mod-modal {
      width:min(620px,100%);max-height:85vh;overflow:auto;
      background:#151519;border:1px solid #39393f;
      border-radius:12px;padding:22px;
      box-shadow:0 20px 80px #000;
    }
    .mod-modal h2 {margin:0 0 18px;font-size:21px}
    .mod-modal label {
      display:grid;gap:6px;margin:12px 0;
      font-size:13px;color:#c5c5ca;
    }
    .mod-modal input,.mod-modal select,.mod-modal textarea {
      box-sizing:border-box;width:100%;padding:10px;
      border:1px solid #414149;border-radius:6px;
      background:#202024;color:#fff;font:14px Inter,Arial,sans-serif;
    }
    .mod-modal label.chk {
      display:flex;align-items:flex-start;gap:9px;
    }
    .mod-modal label.chk input {width:auto;margin-top:3px}
    .mod-modal .mod-actions {
      display:flex;justify-content:flex-end;gap:8px;
      flex-wrap:wrap;margin-top:18px;
    }
    .mod-modal .mod-error {color:#ff7777;font-size:13px}
    .mod-modal .mod-table {
      width:100%;border-collapse:collapse;font-size:12px;
    }
    .mod-modal .mod-table th,.mod-modal .mod-table td {
      text-align:left;padding:7px;border-bottom:1px solid #333;
      overflow-wrap:anywhere;vertical-align:top;
    }
    @keyframes bpulse {50%{opacity:.6}}
    @media(prefers-reduced-motion:reduce) {
      #ban:before {animation:none}
    }
  `));

  // --------------------------------------------------
  // BAN SCREEN
  // --------------------------------------------------

  const banScreen = el('div', {
    id: 'ban',
    role: 'alertdialog',
    'aria-modal': 'true',
    'aria-label': 'Account access restricted'
  });

  document.body.append(banScreen);

  let blocked = false;
  let currentBanRef = null;
  let previousInert = new Map();

  const warningIcon = () => {
    const wrap = el('span', {});
    wrap.innerHTML =
      '<svg viewBox="0 0 24 24"><path d="M12 3 2 21h20L12 3Z"/><path d="M12 10v5M12 18v.5"/></svg>';
    return wrap;
  };

  function setBackgroundInert(value) {
    if (value) {
      previousInert.clear();

      [...document.body.children].forEach(node => {
        if (node === banScreen) return;
        previousInert.set(node, node.inert);
        node.inert = true;
      });

      document.querySelectorAll('dialog[open]').forEach(dialog => {
        try { dialog.close(); } catch (_) {}
      });
    } else {
      previousInert.forEach((wasInert, node) => {
        if (node.isConnected) node.inert = wasInert;
      });
      previousInert.clear();
    }
  }

  function hideBan() {
    if (!blocked) return;

    blocked = false;
    currentBanRef = null;
    banScreen.classList.remove('on');
    banScreen.replaceChildren();
    setBackgroundInert(false);
  }

  function signOutButton() {
    const button = el('button', {
      className: 'bbtn',
      type: 'button'
    }, 'Sign out');

    button.onclick = async () => {
      button.disabled = true;
      await db.auth.signOut();
      location.reload();
    };

    return button;
  }

  function checkAgainButton() {
    const button = el('button', {
      className: 'bbtn',
      type: 'button'
    }, 'Check again');

    button.onclick = () => gate(true);
    return button;
  }

  function banRow(label, value) {
    return el('div', { className: 'br' },
      el('span', {}, label),
      el('b', {}, escapeText(value))
    );
  }

  function showBan(ban) {
    if (!ban) return;

    if (blocked && currentBanRef === ban.ref) return;

    blocked = true;
    currentBanRef = ban.ref;
    setBackgroundInert(true);

    const permanent = ban.ban_type === 'permanent';

    const title = el('h1', {}, 'ACCESS REVOKED.');

    banScreen.replaceChildren(
      el('div', { className: 'bw' },
        warningIcon(),
        title,
        el('p', { className: 'bs' },
          'Your access to United Studios has been restricted by the moderation team.'
        ),
        el('div', { className: 'bd' },
          banRow('Ban type', permanent ? 'PERMANENT' : 'TEMPORARY'),
          banRow('Reason', ban.reason || 'No reason supplied'),
          banRow('Issued', fmt(ban.issued_at)),
          ...(permanent ? [] : [banRow('Expires', fmt(ban.expires_at))]),
          banRow('Reference ID', ban.ref || 'Unavailable')
        ),
        checkAgainButton(),
        signOutButton()
      )
    );

    banScreen.classList.add('on');
  }

  // A connection problem is NOT proof of a ban.
  // RLS remains responsible for protecting database data.
  let warning = $('gate-warning');

  function showGateWarning(message) {
    if (!warning) {
      warning = el('div', { id: 'gate-warning' });
      document.body.prepend(warning);
    }

    warning.textContent = message;
    warning.style.display = 'block';
  }

  function clearGateWarning() {
    if (warning) warning.style.display = 'none';
  }

  let gateBusy = false;
  let lastIpCheck = 0;
  const IP_CHECK_INTERVAL = 5 * 60 * 1000;

  async function gate(forceIpCheck = false) {
    if (gateBusy) return;
    gateBusy = true;

    try {
      const { data: sessionData, error: sessionError } =
        await db.auth.getSession();

      if (sessionError) throw sessionError;

      const session = sessionData?.session;

      if (!session) {
        hideBan();
        clearGateWarning();
        return;
      }

      // Always check the account's actual ban record.
      const { data: banData, error: banError } =
        await db.rpc('my_ban');

      if (banError) throw banError;

      if (banData) {
        showBan(banData);
        clearGateWarning();
        return;
      }

      // IP matching is less frequent because it updates user_ips.
      const now = Date.now();

      if (
        forceIpCheck ||
        !lastIpCheck ||
        now - lastIpCheck >= IP_CHECK_INTERVAL
      ) {
        const { data, error } =
          await db.functions.invoke('check-access');

        lastIpCheck = now;

        if (error) {
          showGateWarning(
            'We could not complete the additional access check. ' +
            'Your account status is still checked by the database.'
          );
        } else if (data?.ban) {
          showBan(data.ban);
          clearGateWarning();
          return;
        }
      }

      clearGateWarning();

      if (blocked) {
        hideBan();
        location.reload();
      }
    } catch (error) {
      console.error('[United Studios] Access check failed:', error);
      showGateWarning(
        'Could not verify your account status. Check your connection.'
      );
    } finally {
      gateBusy = false;
    }
  }

  // --------------------------------------------------
  // CUSTOM MODALS
  // --------------------------------------------------

  const modalOverlay = el('div', { id: 'mod-overlay' });
  document.body.append(modalOverlay);

  function openModal(title, content) {
    const heading = el('h2', {}, title);
    const panel = el('section', {
      className: 'mod-modal',
      role: 'dialog',
      'aria-modal': 'true'
    }, heading, content);

    modalOverlay.replaceChildren(panel);
    modalOverlay.classList.add('open');

    const first = panel.querySelector('input,select,textarea,button');
    if (first) first.focus();

    return {
      panel,
      close() {
        modalOverlay.classList.remove('open');
        modalOverlay.replaceChildren();
      }
    };
  }

  modalOverlay.addEventListener('click', event => {
    if (event.target === modalOverlay) {
      modalOverlay.classList.remove('open');
      modalOverlay.replaceChildren();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && modalOverlay.classList.contains('open')) {
      modalOverlay.classList.remove('open');
      modalOverlay.replaceChildren();
    }
  });

  // --------------------------------------------------
  // ADMIN MODERATION
  // --------------------------------------------------

  let builtForUser = null;

  async function initMod(session) {
    const userId = session?.user?.id;

    if (!userId) {
      $('mod')?.remove();
      builtForUser = null;
      return;
    }

    if (builtForUser === userId) return;

    const { data: isAdmin, error } = await db.rpc('is_admin');

    if (error || isAdmin !== true) {
      $('mod')?.remove();
      builtForUser = userId;
      return;
    }

    const { data: isSuper, error: superError } =
      await db.rpc('is_super_admin');

    if (superError) {
      console.error('[United Studios] Admin role check failed:', superError);
      return;
    }

    $('mod')?.remove();
    build(isSuper === true);
    builtForUser = userId;
  }

  function build(isSuper) {
    const say = message => {
      const target = $('amsg');
      if (target) target.textContent = message;
    };

    const btn = (label, cls, action) => {
      const button = el('button', {
        className: 'btn2 ' + cls,
        type: 'button'
      }, label);

      button.onclick = async () => {
        button.disabled = true;

        try {
          await action();
        } catch (error) {
          say(error?.message || 'Something went wrong.');
        } finally {
          button.disabled = false;
        }
      };

      return button;
    };

    const table = (headers, rows) => {
      const head = el('tr', {},
        ...headers.map(value => el('th', {}, value))
      );

      return el('table', { className: 'mod-table' },
        head,
        ...rows.map(row =>
          el('tr', {},
            ...row.map(cell =>
              el('td', {}, ...(Array.isArray(cell) ? cell : [cell]))
            )
          )
        )
      );
    };

    const query = el('input', {
      type: 'search',
      placeholder: 'Search by name, email or user ID'
    });

    const results = el('div', {});
    const admins = el('div', {});

    const mod = el('section', { id: 'mod' },
      el('h2', {}, 'Moderation'),
      el('div', { className: 'row' },
        query,
        btn('Search', '', search)
      ),
      results,
      el('h2', {}, 'Admins'),
      admins
    );

    const panel = $('admin');

    if (!panel) {
      console.error('[United Studios] Admin panel not found.');
      return;
    }

    panel.insertBefore(mod, panel.children[2] || null);

    query.addEventListener('keydown', event => {
      if (event.key === 'Enter') search();
    });

    async function search() {
      const { data, error } = await db.rpc('search_users', {
        p_query: query.value.trim()
      });

      if (error) {
        say(error.message);
        return;
      }

      const users = data || [];

      results.replaceChildren(
        users.length
          ? table(['User', 'Status', 'Actions'], users.map(user => {
              const name = user.u_name || '(no name)';
              const status = user.u_ban_id
                ? 'BANNED (' + user.u_ban_type +
                  (user.u_ban_expires
                    ? ' until ' + fmt(user.u_ban_expires)
                    : '') + ')'
                : 'Active';

              const actions = [
                user.u_ban_id
                  ? btn('Unban', 'plain', () => unban(user))
                  : btn('Ban', 'red', () => banDialog(user)),
                btn('History', 'plain', () => history(user))
              ];

              if (isSuper && !user.u_ban_id && !user.u_role) {
                actions.push(
                  btn('Make admin', 'plain', () => role(user, 'admin'))
                );
              }

              return [
                [
                  el('b', {}, name),
                  el('br'),
                  user.u_email || '-',
                  el('br'),
                  user.u_provider || '-'
                ],
                status + (user.u_role
                  ? ' · ' + user.u_role.replace('_', ' ')
                  : ''),
                actions
              ];
            }))
          : el('p', {}, 'No users found.')
      );
    }

    // In-app unban form: no prompt() dependency.
    async function unban(user) {
      const reason = el('textarea', {
        rows: 3,
        maxLength: 1000,
        placeholder: 'Reason for lifting this ban (optional)'
      });

      const errorText = el('p', { className: 'mod-error' });
      const cancel = el('button', {
        className: 'btn2 plain',
        type: 'button'
      }, 'Cancel');

      const confirm = el('button', {
        className: 'btn2 red',
        type: 'button'
      }, 'Lift ban');

      const modal = openModal(
        'Lift ban for ' + (user.u_name || user.u_email || user.u_id),
        el('div', {},
          el('label', {}, 'Reason', reason),
          errorText,
          el('div', { className: 'mod-actions' }, cancel, confirm)
        )
      );

      cancel.onclick = () => modal.close();

      confirm.onclick = async () => {
        confirm.disabled = true;
        errorText.textContent = '';

        const { error } = await db.rpc('revoke_ban', {
          p_ban: user.u_ban_id,
          p_reason: reason.value.trim() || null
        });

        confirm.disabled = false;

        if (error) {
          errorText.textContent = error.message;
          return;
        }

        modal.close();
        say('Ban lifted.');
        await search();
      };
    }

    async function role(user, newRole) {
      const who = user.u_name || user.u_email || user.u_id;

      if (!window.confirm(
        'Set ' + who + ' to "' + newRole.replace('_', ' ') + '"?'
      )) return;

      const { error } = await db.rpc('set_admin_role', {
        p_user: user.u_id,
        p_role: newRole
      });

      if (error) {
        say(error.message);
        return;
      }

      say('Role updated.');
      await search();
      await loadAdmins();
    }

    function banDialog(user) {
      const who = user.u_name || user.u_email || user.u_id;

      const type = el('select', {},
        el('option', { value: 'temporary' }, 'Temporary'),
        el('option', { value: 'permanent' }, 'Permanent')
      );

      const expiry = el('input', { type: 'datetime-local' });

      expiry.value = new Date(
        Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000
      ).toISOString().slice(0, 16);

      const expiryLabel = el('label', {}, 'Expires', expiry);

      const reason = el('textarea', {
        rows: 4,
        required: true,
        maxLength: 1000,
        placeholder: 'Enter the reason for this ban'
      });

      const ip = el('input', { type: 'checkbox' });
      const errorText = el('p', { className: 'mod-error' });

      const cancel = el('button', {
        type: 'button',
        className: 'btn2 plain'
      }, 'Cancel');

      const submit = el('button', {
        type: 'button',
        className: 'btn2 red'
      }, 'Issue ban');

      const modal = openModal(
        'Ban ' + who,
        el('div', {},
          el('label', {}, 'Ban type', type),
          expiryLabel,
          el('label', {}, 'Reason (shown to the user)', reason),
          el('label', { className: 'chk' },
            ip,
            'Also restrict their last known IP (super admins only)'
          ),
          errorText,
          el('div', { className: 'mod-actions' }, cancel, submit)
        )
      );

      type.onchange = () => {
        expiryLabel.hidden = type.value === 'permanent';
      };

      cancel.onclick = () => modal.close();

      submit.onclick = async () => {
        errorText.textContent = '';

        const permanent = type.value === 'permanent';
        const date = new Date(expiry.value);

        if (reason.value.trim().length < 3) {
          errorText.textContent = 'Enter a reason of at least 3 characters.';
          return;
        }

        if (!permanent && (!expiry.value || isNaN(date.getTime()))) {
          errorText.textContent = 'Choose a valid expiry date.';
          return;
        }

        if (permanent && !window.confirm(
          'Permanently ban ' + who + '?'
        )) return;

        if (ip.checked && !isSuper) {
          errorText.textContent =
            'Only super admins can issue IP restrictions.';
          return;
        }

        submit.disabled = true;

        const { data, error } = await db.rpc('issue_ban', {
          p_user: user.u_id,
          p_type: type.value,
          p_reason: reason.value.trim(),
          p_expires: permanent ? null : date.toISOString(),
          p_ip: ip.checked
        });

        submit.disabled = false;

        if (error) {
          errorText.textContent = error.message;
          return;
        }

        modal.close();
        say('Ban issued. Reference: ' + (data?.ref || 'created'));
        await search();
      };
    }

    async function history(user) {
      const { data, error } = await db.rpc('user_moderation_history', {
        p_user: user.u_id
      });

      if (error) {
        say(error.message);
        return;
      }

      const bans = data?.bans || [];
      const logs = data?.logs || [];

      const state = ban => {
        if (ban.revoked_at) return 'Revoked ' + fmt(ban.revoked_at);
        if (ban.expires_at && new Date(ban.expires_at) < new Date()) {
          return 'Expired';
        }
        return 'Active';
      };

      const content = el('div', {},
        el('h3', {}, 'Bans'),
        bans.length
          ? table(
              ['Reference', 'Type', 'Reason', 'Issued', 'Expires', 'Status'],
              bans.map(ban => [
                ban.ref,
                ban.ban_type,
                ban.reason,
                fmt(ban.issued_at),
                fmt(ban.expires_at),
                state(ban)
              ])
            )
          : el('p', {}, 'No bans on record.'),
        el('h3', {}, 'Moderation log'),
        logs.length
          ? table(
              ['When', 'Admin', 'Action', 'Details'],
              logs.map(log => [
                fmt(log.at),
                log.actor_name || '-',
                log.action,
                JSON.stringify(log.details || {})
              ])
            )
          : el('p', {}, 'No entries.')
      );

      const close = el('button', {
        className: 'btn2 plain',
        type: 'button'
      }, 'Close');

      const modal = openModal(
        'History: ' + (user.u_name || user.u_email || user.u_id),
        el('div', {}, content, el('div', {
          className: 'mod-actions'
        }, close))
      );

      close.onclick = () => modal.close();
    }

    async function loadAdmins() {
      const { data, error } = await db.rpc('list_admins');

      if (error) {
        say(error.message);
        return;
      }

      admins.replaceChildren(
        table(
          ['Name', 'Email', 'Role', 'Since', 'Actions'],
          (data || []).map(admin => {
            const actions = [];

            if (isSuper) {
              actions.push(
                btn(
                  admin.a_role === 'admin'
                    ? 'Make super admin'
                    : 'Make admin',
                  'plain',
                  () => role(
                    {
                      u_id: admin.a_user_id,
                      u_name: admin.a_name,
                      u_email: admin.a_email
                    },
                    admin.a_role === 'admin' ? 'super_admin' : 'admin'
                  )
                ),
                btn(
                  'Remove',
                  'red',
                  () => role(
                    {
                      u_id: admin.a_user_id,
                      u_name: admin.a_name,
                      u_email: admin.a_email
                    },
                    'none'
                  )
                )
              );
            } else {
              actions.push('-');
            }

            return [
              admin.a_name || '-',
              admin.a_email || '-',
              (admin.a_role || '').replace('_', ' '),
              fmt(admin.a_granted_at),
              actions
            ];
          })
        ),
        isSuper
          ? el('p', {}, 'Find a user above and select "Make admin" to grant access.')
          : el('p', {}, 'Only super admins can change administrator roles.')
      );
    }

    search();
    loadAdmins();
  }

  // --------------------------------------------------
  // AUTH / REFRESH
  // --------------------------------------------------

  db.auth.onAuthStateChange((event, session) => {
    setTimeout(async () => {
      if (!session) {
        hideBan();
        clearGateWarning();
        $('mod')?.remove();
        builtForUser = null;
        lastIpCheck = 0;
        return;
      }

      await gate(true);
      await initMod(session);
    }, 0);
  });

  // Check the account ban status periodically.
  // IP association is throttled separately inside gate().
  setInterval(() => {
    if (!document.hidden) gate(false);
  }, 60000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) gate(false);
  });

  // Handle an already signed-in session when this file loads.
  db.auth.getSession().then(async ({ data, error }) => {
    if (error) {
      showGateWarning('Could not read your sign-in session.');
      return;
    }

    if (data?.session) {
      await gate(true);
      await initMod(data.session);
    }
  });

})();
