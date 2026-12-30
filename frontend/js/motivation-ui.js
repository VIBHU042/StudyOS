// StudyOS Motivation Community Wall — Clean Threads/Regain-style Public Feed
(function () {
  const TAGS = ['Mindset', 'Study Win', 'Late Night', 'Exam Prep', 'Quote'];
  const MAX_LEN = 500;

  const S = {
    open: false,
    filter: 'latest', // 'latest' | 'top' | 'mine'
    tag: '',
    composerTag: 'Mindset',
    draft: '',
    posts: [],
    hasMore: false,
    loading: false,
    posting: false,
    socketsBound: false
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initials(name) {
    return String(name || 'A').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase() || 'A';
  }

  function relTime(iso) {
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return '';
    const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  function toast(msg, isErr = false) {
    window.StudySession?.toast?.(msg, isErr);
  }

  function setHeader() {
    const t = document.getElementById('topbar-title');
    const s = document.getElementById('topbar-sub');
    if (t) t.textContent = 'Motivation';
    if (s) s.textContent = 'Share wins, mindset & thoughts with fellow aspirants';
  }

  function bindSocket() {
    if (S.socketsBound || !window.StudyRealtime?.on) return;
    S.socketsBound = true;
    window.StudyRealtime.on('motivation:new_post', (p) => {
      if (!S.open || !p?.post) return;
      if (S.posts.some(x => x.id === p.post.id)) return;
      if (S.filter === 'latest' && (!S.tag || S.tag === p.post.tag)) {
        S.posts.unshift(p.post);
        render();
      }
    });
    window.StudyRealtime.on('motivation:like_updated', (p) => {
      if (!S.open || !p?.postId) return;
      const post = S.posts.find(x => x.id === p.postId);
      if (post) {
        post.likeCount = Math.max(0, Number(p.likeCount) || 0);
        const btn = document.querySelector(`[data-mot="like"][data-id="${p.postId}"] .mot-like-count`);
        if (btn) btn.textContent = String(post.likeCount);
      }
    });
  }

  async function loadFeed() {
    const api = window.StudyAPI;
    if (!api?.motivationList) return;
    S.loading = true;
    render();
    try {
      const res = await api.motivationList({ filter: S.filter, tag: S.tag, limit: 30, offset: 0 });
      S.posts = Array.isArray(res?.posts) ? res.posts : [];
      S.hasMore = Boolean(res?.hasMore);
    } catch (err) {
      toast(err?.message || 'Could not load Motivation feed.', true);
    } finally {
      S.loading = false;
      render();
    }
  }

  function render() {
    if (!S.open) return;
    const main = document.getElementById('main-content');
    if (!main) return;
    const me = window.StudySession?.getUser?.();
    const isAdmin = me?.role === 'admin';

    main.innerHTML = `
      <div class="stack ux-page-stack mot-feed-wrap">
        <div class="card mot-composer-card">
          <form id="mot-post-form" class="stack" style="gap:10px">
            <textarea id="mot-textarea" class="textarea" rows="3" maxlength="${MAX_LEN}" placeholder="Share a thought, study win, or something to keep fellow aspirants going...">${esc(S.draft)}</textarea>
            <div class="between" style="flex-wrap:wrap;gap:8px">
              <div class="ux-preset-row" style="margin-top:0">
                ${TAGS.map(t => `<button type="button" class="ux-preset-btn ${S.composerTag === t ? 'active' : ''}" data-mot="set-composer-tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
              </div>
              <div class="row" style="gap:10px">
                <span id="mot-char-count" style="font-size:12px;color:var(--text-muted)">${S.draft.length}/${MAX_LEN}</span>
                <button type="submit" class="btn btn-primary btn-sm" ${S.posting ? 'disabled' : ''}>${S.posting ? 'Posting…' : 'Post'}</button>
              </div>
            </div>
          </form>
        </div>

        <div class="between" style="flex-wrap:wrap;gap:8px">
          <div class="tabs">
            <button type="button" class="tab-btn ${S.filter === 'latest' ? 'active' : ''}" data-mot="filter" data-filter="latest">Latest</button>
            <button type="button" class="tab-btn ${S.filter === 'top' ? 'active' : ''}" data-mot="filter" data-filter="top">Most Inspiring</button>
            <button type="button" class="tab-btn ${S.filter === 'mine' ? 'active' : ''}" data-mot="filter" data-filter="mine">My Posts</button>
          </div>
          <div class="ux-preset-row" style="margin-top:0">
            <button type="button" class="ux-preset-btn ${!S.tag ? 'active' : ''}" data-mot="tag" data-tag="">All Tags</button>
            ${TAGS.map(t => `<button type="button" class="ux-preset-btn ${S.tag === t ? 'active' : ''}" data-mot="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
          </div>
        </div>

        <div class="stack" style="gap:12px">
          ${S.loading && !S.posts.length ? `<div class="card" style="padding:28px;text-align:center;color:var(--text-muted)">Loading thoughts…</div>` :
            !S.posts.length ? `
              <div class="card empty-state" style="padding:36px 20px;text-align:center">
                <div style="font-size:28px;margin-bottom:8px">🔥</div>
                <strong style="font-size:15px">No posts here yet</strong>
                <p style="margin:4px 0 0;color:var(--text-muted);font-size:13px">Be the first to share a study win or motivational thought.</p>
              </div>` :
            S.posts.map(p => {
              const a = p.author || {};
              const canDel = me && (a.userId === me.id || isAdmin);
              return `
                <article class="card mot-post-card">
                  <div class="between" style="gap:10px;margin-bottom:10px">
                    <button type="button" class="mot-author-btn" data-mot="view-profile" data-studyos-id="${esc(a.studyOsId || a.username || '')}">
                      ${a.avatarUrl
                        ? `<img class="avatar" src="${esc(a.avatarUrl)}" alt="${esc(a.displayName)}" style="object-fit:cover">`
                        : `<span class="avatar">${esc(initials(a.displayName))}</span>`}
                      <span style="text-align:left;min-width:0">
                        <strong style="display:block;font-size:14px">${esc(a.displayName)}</strong>
                        <span style="font-size:12px;color:var(--text-muted)">${a.username ? `@${esc(a.username)} · ` : ''}${esc(relTime(p.createdAt))}</span>
                      </span>
                    </button>
                    <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">
                      <span class="badge">${esc(p.tag)}</span>
                      ${a.streak > 0 ? `<span class="badge badge-ok">🔥 ${a.streak}d</span>` : ''}
                    </div>
                  </div>
                  <p class="mot-post-body">${esc(p.content)}</p>
                  <div class="between" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">
                    <div class="row" style="gap:6px">
                      <button type="button" class="btn btn-sm ${p.likedByMe ? 'btn-primary' : ''}" data-mot="like" data-id="${esc(p.id)}">
                        🔥 Inspire <span class="mot-like-count">${p.likeCount}</span>
                      </button>
                      ${a.studyOsId || a.username ? `<button type="button" class="btn btn-ghost btn-sm" data-mot="view-profile" data-studyos-id="${esc(a.studyOsId || a.username)}">View Profile</button>` : ''}
                    </div>
                    ${canDel ? `<button type="button" class="btn btn-ghost btn-sm" data-mot="delete" data-id="${esc(p.id)}" style="color:var(--bad,#e5484d)">Delete</button>` : ''}
                  </div>
                </article>`;
            }).join('')}
        </div>
      </div>`;
  }

  function open() {
    if (!window.StudySession?.getUser?.()) {
      window.StudySession?.openAuth?.('login');
      return;
    }
    S.open = true;
    document.querySelectorAll('#sidebar-nav .nav-btn, #v4-sidebar-social .nav-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.motOpen === '1');
    });
    document.body.classList.remove('nav-open');
    document.body.classList.remove('dm-thread-open');
    setHeader();
    bindSocket();
    loadFeed();
  }

  function close() {
    S.open = false;
  }

  document.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-mot-open="1"]');
    if (openBtn) {
      open();
      return;
    }
    // Navigating away via any other sidebar/social button closes Motivation state
    if (e.target.closest('[data-action="go"], [data-social="open"]')) {
      close();
      return;
    }

    const el = e.target.closest('[data-mot]');
    if (!el) return;
    const act = el.dataset.mot;

    if (act === 'set-composer-tag') {
      S.composerTag = el.dataset.tag || 'Mindset';
      render();
      return;
    }
    if (act === 'filter') {
      S.filter = el.dataset.filter || 'latest';
      loadFeed();
      return;
    }
    if (act === 'tag') {
      S.tag = el.dataset.tag || '';
      loadFeed();
      return;
    }
    if (act === 'like') {
      try {
        const res = await window.StudyAPI.motivationToggleLike(el.dataset.id);
        const post = S.posts.find(p => p.id === el.dataset.id);
        if (post) {
          post.likedByMe = Boolean(res.likedByMe);
          post.likeCount = Math.max(0, Number(res.likeCount) || 0);
        }
        render();
      } catch (err) {
        toast(err?.message || 'Could not update Inspire.', true);
      }
      return;
    }
    if (act === 'delete') {
      if (!confirm('Delete this motivational post?')) return;
      try {
        await window.StudyAPI.motivationDelete(el.dataset.id);
        S.posts = S.posts.filter(p => p.id !== el.dataset.id);
        render();
        toast('Post deleted');
      } catch (err) {
        toast(err?.message || 'Could not delete post.', true);
      }
      return;
    }
    if (act === 'view-profile') {
      const ident = el.dataset.studyosId;
      if (ident && window.StudySocialApp?.openFriendProfile) {
        close();
        window.StudySocialApp.openFriendProfile(ident);
      }
      return;
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target?.id === 'mot-textarea') {
      S.draft = e.target.value;
      const cc = document.getElementById('mot-char-count');
      if (cc) cc.textContent = `${S.draft.length}/${MAX_LEN}`;
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target?.id !== 'mot-post-form') return;
    e.preventDefault();
    const content = String(S.draft || '').trim();
    if (!content) { toast('Write a thought first.', true); return; }
    S.posting = true;
    render();
    try {
      const res = await window.StudyAPI.motivationCreate({ content, tag: S.composerTag });
      if (res?.post && !S.posts.some(x => x.id === res.post.id)) {
        S.posts.unshift(res.post);
      }
      S.draft = '';
      toast('Posted to Motivation Wall');
    } catch (err) {
      toast(err?.message || 'Could not publish post.', true);
    } finally {
      S.posting = false;
      render();
    }
  });

  window.StudyMotivationUI = { open, close, render };
})();
