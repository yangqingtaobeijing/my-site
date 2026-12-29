(() => {
  'use strict';

  const BOOKS = Array.isArray(window.BOOKS_DATA) ? window.BOOKS_DATA : [];
  const LIST_ORDER = ['社会学', '经济学', '近代史', '逻辑思维', '认知提升基础'];
  const FIELD_COLORS = {
    '历史': '#8a5a3c', '社会学': '#2f6b5b', '经济学': '#b8742a', '逻辑与思维': '#4a6fa5',
    '通识': '#7a8a3a', '哲学': '#6b4f8a', '决策与心理': '#a04d6a', '政治学': '#3a7d8a'
  };
  const FIELD_ORDER = ['社会学', '经济学', '历史', '逻辑与思维', '政治学', '哲学', '决策与心理', '通识'];
  const RATING_OPTS = [
    { key: 'all', label: '不限评分' },
    { key: '9', label: '9.0 分及以上' },
    { key: '8.5', label: '8.5 – 8.9 分' },
    { key: '8', label: '8.0 – 8.4 分' },
    { key: 'lt8', label: '8.0 分以下' },
    { key: 'none', label: '暂无评分' }
  ];
  const READ_LABELS = [['easy', '好读'], ['mid', '一定难度'], ['hard', '较难'], ['na', '原表未标注']];

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('zh-CN'));

  const state = {
    fields: new Set(), lists: new Set(), tags: new Set(), read: new Set(),
    rating: 'all', q: '', sort: 'list', view: 'grid'
  };

  /* ---------- helpers ---------- */
  function readLevel(b) {
    const r = b.readability || '';
    if (r.includes('较难')) return 'hard';
    if (r.includes('一定难度')) return 'mid';
    if (r.startsWith('好读')) return 'easy';
    return 'na';
  }
  function readLabel(b) {
    const lv = readLevel(b);
    return lv === 'na' ? '原表未标注' : (READ_LABELS.find((x) => x[0] === lv) || [])[1];
  }
  function ratingBucket(r) {
    if (r == null) return 'none';
    if (r >= 9) return '9';
    if (r >= 8.5) return '8.5';
    if (r >= 8) return '8';
    return 'lt8';
  }
  function publisherOf(b) { return b.publisher_resolved || b.publisher || '—'; }
  function haystack(b) {
    return [b.title, b.author, b.publisher_resolved, b.publisher, b.field, b.subcat, b.reason, b.summary, ...(b.tags || []), ...(b.lists || [])]
      .join(' ').toLowerCase();
  }
  function matches(b) {
    if (state.fields.size && !state.fields.has(b.field)) return false;
    if (state.lists.size && !b.lists.some((l) => state.lists.has(l))) return false;
    if (state.tags.size && ![...state.tags].every((t) => b.tags.includes(t))) return false;
    if (state.read.size && !state.read.has(readLevel(b))) return false;
    if (state.rating !== 'all' && ratingBucket(b.rating) !== state.rating) return false;
    if (state.q && !haystack(b).includes(state.q)) return false;
    return true;
  }
  function sorted(list) {
    const arr = list.slice();
    const byRating = (a, b) => (b.rating ?? -1) - (a.rating ?? -1);
    switch (state.sort) {
      case 'rating': return arr.sort((a, b) => byRating(a, b) || a.id - b.id);
      case 'count': return arr.sort((a, b) => (b.rating_count ?? -1) - (a.rating_count ?? -1) || a.id - b.id);
      case 'readability': {
        const order = { easy: 0, mid: 1, hard: 2, na: 3 };
        return arr.sort((a, b) => order[readLevel(a)] - order[readLevel(b)] || byRating(a, b) || a.id - b.id);
      }
      case 'title': return arr.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
      default: return arr.sort((a, b) => a.id - b.id);
    }
  }

  /* ---------- stats ---------- */
  function renderStats() {
    const rated = BOOKS.filter((b) => b.rating != null);
    const avg = rated.length ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1) : '—';
    const fields = new Set(BOOKS.map((b) => b.field));
    const lists = new Set(BOOKS.flatMap((b) => b.lists));
    const sum = BOOKS.filter((b) => b.summary).length;
    $('#stats').innerHTML = [
      [BOOKS.length, '本', '去重后的书目'],
      [lists.size, '张', '来源书单'],
      [fields.size, '个', '所属领域'],
      [avg, '', '平均豆瓣评分'],
      [`${sum}/${BOOKS.length}`, '', '已收录内容简介']
    ].map(([n, u, l]) => `<div class="stat"><div class="stat-num">${esc(n)}<small>${esc(u)}</small></div><div class="stat-label">${esc(l)}</div></div>`).join('');

    const counts = FIELD_ORDER.map((f) => [f, BOOKS.filter((b) => b.field === f).length]).filter((x) => x[1]);
    $('#dist').innerHTML = counts.map(([f, n]) =>
      `<div class="dist-seg" style="width:${(n / BOOKS.length * 100).toFixed(2)}%;background:${FIELD_COLORS[f] || '#999'}" title="${esc(f)} ${n} 本"></div>`).join('');
    const legend = document.createElement('div');
    legend.className = 'dist-legend';
    legend.innerHTML = counts.map(([f, n]) =>
      `<span><i style="background:${FIELD_COLORS[f] || '#999'}"></i>${esc(f)} <b>${n}</b></span>`).join('');
    $('#dist').after(legend);
  }

  /* ---------- filters ---------- */
  function chip(label, count, active, attrs) {
    return `<button type="button" class="chip${active ? ' active' : ''}${count === 0 ? ' chip-zero' : ''}" ${attrs}>${esc(label)}<span class="chip-count${active ? ' hidden' : ''}">${count}</span></button>`;
  }
  function renderFilters() {
    const fieldCounts = {}, listCounts = {}, tagCounts = {}, readCounts = { easy: 0, mid: 0, hard: 0, na: 0 };
    BOOKS.forEach((b) => {
      fieldCounts[b.field] = (fieldCounts[b.field] || 0) + 1;
      b.lists.forEach((l) => (listCounts[l] = (listCounts[l] || 0) + 1));
      b.tags.forEach((t) => (tagCounts[t] = (tagCounts[t] || 0) + 1));
      readCounts[readLevel(b)]++;
    });
    const fields = FIELD_ORDER.filter((f) => fieldCounts[f]);
    const lists = LIST_ORDER.filter((l) => listCounts[l]);
    const tags = Object.keys(tagCounts).sort((a, b) => tagCounts[b] - tagCounts[a] || a.localeCompare(b, 'zh')).slice(0, 30);
    const ratingCounts = { all: BOOKS.length, '9': 0, '8.5': 0, '8': 0, lt8: 0, none: 0 };
    BOOKS.forEach((b) => ratingCounts[ratingBucket(b.rating)]++);
    const maxR = Math.max(...RATING_OPTS.map((o) => ratingCounts[o.key]), 1);

    $('#filters-body').innerHTML = `
      <div><h3 class="fgroup-title">所属领域</h3><div class="chips" data-group="fields">${fields.map((f) => chip(f, fieldCounts[f], state.fields.has(f), `data-value="${esc(f)}"`)).join('')}</div></div>
      <div><h3 class="fgroup-title">来源书单</h3><div class="chips" data-group="lists">${lists.map((l) => chip(l, listCounts[l], state.lists.has(l), `data-value="${esc(l)}"`)).join('')}</div></div>
      <div><h3 class="fgroup-title">豆瓣评分</h3><div class="rating-opts" data-group="rating">${RATING_OPTS.map((o) => `
        <button type="button" class="rating-opt${state.rating === o.key ? ' active' : ''}" data-value="${o.key}">
          ${esc(o.label)}<span class="bar"><i style="width:${(ratingCounts[o.key] / maxR * 100).toFixed(0)}%"></i></span><span class="n">${ratingCounts[o.key]}</span>
        </button>`).join('')}</div></div>
      <div><h3 class="fgroup-title">易读性</h3><div class="chips" data-group="read">${READ_LABELS.map(([k, l]) => chip(l, readCounts[k], state.read.has(k), `data-value="${k}"`)).join('')}</div></div>
      <div><h3 class="fgroup-title">分类标签 <span style="text-transform:none;letter-spacing:0;font-weight:400">可多选</span></h3><div class="chips" data-group="tags">${tags.map((t) => chip(t, tagCounts[t], state.tags.has(t), `data-value="${esc(t)}"`)).join('')}</div></div>`;
  }

  function renderActiveFilters() {
    const items = [];
    state.fields.forEach((v) => items.push(['fields', v, `领域：${v}`]));
    state.lists.forEach((v) => items.push(['lists', v, `书单：${v}`]));
    state.tags.forEach((v) => items.push(['tags', v, `标签：${v}`]));
    state.read.forEach((v) => items.push(['read', v, `易读性：${READ_LABELS.find((x) => x[0] === v)[1]}`]));
    if (state.rating !== 'all') items.push(['rating', state.rating, `评分：${RATING_OPTS.find((o) => o.key === state.rating).label}`]);
    if (state.q) items.push(['q', '', `搜索：${state.q}`]);
    $('#active-filters').innerHTML = items.map(([g, v, l]) => `<span class="af">${esc(l)}<button type="button" data-group="${g}" data-value="${esc(v)}" aria-label="移除">×</button></span>`).join('');
    const n = state.fields.size + state.lists.size + state.tags.size + state.read.size + (state.rating !== 'all') + (state.q ? 1 : 0);
    const toggle = $('#filters-toggle');
    toggle.classList.toggle('active', n > 0);
    toggle.innerHTML = n ? `筛选<span class="n">${n}</span>` : '筛选';
  }

  /* ---------- list ---------- */
  function stars(b) {
    if (b.rating == null) return '<span class="stars"><span class="cnt">暂无评分</span></span>';
    const pct = Math.max(0, Math.min(100, (b.rating / 10) * 100));
    const s = '★★★★★';
    return `<span class="stars" title="豆瓣评分 ${esc(b.rating)}（${fmt(b.rating_count)} 人评价）">
      <span class="stars-bg">${s}<span class="stars-fg" style="width:${pct}%">${s}</span></span>
      <span class="num">${esc(b.rating)}</span>${b.rating_count ? `<span class="cnt">${fmt(b.rating_count)} 人评价</span>` : ''}</span>`;
  }
  function readBadge(b) {
    const lv = readLevel(b);
    if (lv === 'na') return '';
    const cls = { easy: 'read-easy', mid: 'read-mid', hard: 'read-hard' }[lv];
    return `<span class="badge ${cls}">${esc(readLabel(b))}</span>`;
  }
  function cover(b, cls) {
    const img = b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    return `<div class="cover ${cls || ''}" aria-hidden="true">${img}<span class="cover-fallback">${esc(b.title)}</span></div>`;
  }
  function renderList() {
    const list = sorted(BOOKS.filter(matches));
    current = list;
    $('#result-count').innerHTML = `共 <b>${list.length}</b> 本${list.length === BOOKS.length ? '' : `（全部 ${BOOKS.length} 本）`}`;
    $('#empty').hidden = list.length !== 0;
    const wrap = $('#books');
    wrap.className = `books ${state.view}`;
    wrap.innerHTML = list.map((b) => `
      <button type="button" class="book" data-id="${b.id}" aria-label="查看《${esc(b.title)}》详情">
        ${cover(b)}
        <span class="book-body">
          <span class="book-title">${esc(b.title)}</span>
          <span class="book-author">${esc(b.author || '作者待补')}</span>
          <span class="book-meta">${stars(b)}<span class="badge">${esc(b.field)}</span>${readBadge(b)}${b.caution ? '<span class="badge warn">待核实</span>' : ''}</span>
          ${b.reason ? `<span class="book-reason">${esc(b.reason)}</span>` : ''}
          <span class="book-tags">${b.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</span>
        </span>
        <span class="book-lists">${b.lists.map((l) => `<span>${esc(l)}书单</span>`).join('')}</span>
        ${b.caution ? '<span class="caution-dot" title="原表有待核实项"></span>' : ''}
      </button>`).join('');
    renderActiveFilters();
  }

  /* ---------- modal ---------- */
  let current = [];
  function openBook(id, push = true) {
    const b = BOOKS.find((x) => x.id === id);
    if (!b) return;
    const idx = current.findIndex((x) => x.id === id);
    const prev = idx > 0 ? current[idx - 1] : null;
    const next = idx >= 0 && idx < current.length - 1 ? current[idx + 1] : null;
    const notices = [];
    if (b.caution) notices.push(`<div class="notice warn"><b>原表待核实：</b>${esc(b.caution)}</div>`);
    if (b.match_note) notices.push(`<div class="notice"><b>版本说明：</b>${esc(b.match_note)}</div>`);
    if (b.rating != null && b.verified === false) notices.push('<div class="notice"><b>提示：</b>该评分未在来源页面直接核对，仅供参考。</div>');
    if (b.rating == null) notices.push('<div class="notice"><b>提示：</b>暂未查到这本书的豆瓣评分，可在豆瓣自行搜索确认。</div>');

    $('#modal-panel').innerHTML = `
      <button type="button" class="modal-close" id="modal-close" aria-label="关闭">×</button>
      <div class="modal-grid">
        <div class="modal-side">
          ${cover(b, 'modal-cover')}
          <div class="modal-rating">${b.rating != null
            ? `<span class="big">${esc(b.rating)}</span>${stars(b).replace(/<span class="num">.*?<\/span>/, '')}`
            : '<span class="none">暂无豆瓣评分</span>'}</div>
          ${b.douban_url ? `<a class="douban-link" href="${esc(b.douban_url)}" target="_blank" rel="noopener noreferrer">在豆瓣查看本书 ↗</a>` : ''}
        </div>
        <div>
          <h2 class="modal-title" id="modal-title">${esc(b.title)}</h2>
          <p class="modal-author">${esc(b.author || '作者待补')}</p>
          <div class="modal-badges">
            <span class="badge">${esc(b.field)}</span>
            ${b.subcat ? `<span class="badge muted">${esc(b.subcat)}</span>` : ''}
            ${readBadge(b)}
            ${b.caution ? '<span class="badge warn">原表待核实</span>' : ''}
            ${b.lists.map((l) => `<span class="badge muted">${esc(l)}书单</span>`).join('')}
          </div>
          <dl class="facts">
            <div><dt>出版社</dt><dd>${esc(publisherOf(b))}</dd></div>
            <div><dt>出版年</dt><dd>${esc(b.pub_year || '—')}</dd></div>
            <div><dt>豆瓣评价人数</dt><dd>${b.rating_count ? fmt(b.rating_count) : '—'}</dd></div>
            <div><dt>易读性</dt><dd>${esc(b.readability || '原表未标注')}</dd></div>
          </dl>
          <div style="height:18px"></div>
          <section class="modal-section"><h3>内容简介梗概</h3>
            ${b.summary ? `<p>${esc(b.summary)}</p>` : '<p class="muted">暂未收录内容简介，请以出版社页面或豆瓣条目为准。</p>'}</section>
          <section class="modal-section"><h3>推荐理由</h3>
            ${b.reason ? `<p>${esc(b.reason)}</p>` : '<p class="muted">原书单未填写备注。</p>'}</section>
          <section class="modal-section"><h3>分类标签</h3>
            <div class="chips">${b.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div></section>
          ${notices.length ? `<section class="modal-section"><h3>阅读提示</h3>${notices.join('')}</section>` : ''}
          ${b.sources && b.sources.length ? `<details class="sources"><summary>数据来源（${b.sources.length} 个页面）</summary><ul>${b.sources.map((s) => `<li><a href="${esc(s)}" target="_blank" rel="noopener noreferrer">${esc(s)}</a></li>`).join('')}</ul></details>` : ''}
          <div class="modal-nav">
            <button type="button" class="prev" data-id="${prev ? prev.id : ''}" ${prev ? '' : 'disabled'}><small>上一本</small>${prev ? esc(prev.title) : '—'}</button>
            <button type="button" class="next" data-id="${next ? next.id : ''}" ${next ? '' : 'disabled'}><small>下一本</small>${next ? esc(next.title) : '—'}</button>
          </div>
        </div>
      </div>`;
    $('#modal').hidden = false;
    document.body.style.overflow = 'hidden';
    if (push) history.pushState({ book: id }, '', `#b${id}`);
    $('#modal-close').focus();
    $('.modal-panel').scrollTop = 0;
  }
  function closeBook(push = true) {
    if ($('#modal').hidden) return;
    $('#modal').hidden = true;
    document.body.style.overflow = '';
    if (push && location.hash) history.pushState({}, '', location.pathname + location.search);
  }

  /* ---------- events ---------- */
  function toggleSet(set, v) { set.has(v) ? set.delete(v) : set.add(v); }

  $('#filters-body').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    const g = btn.dataset.group || (btn.closest('[data-group]') && btn.closest('[data-group]').dataset.group);
    const v = btn.dataset.value;
    if (g === 'rating') state.rating = v;
    else toggleSet(state[g], v);
    renderFilters(); renderList();
  });
  $('#active-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-group]');
    if (!btn) return;
    const g = btn.dataset.group, v = btn.dataset.value;
    if (g === 'rating') state.rating = 'all';
    else if (g === 'q') { state.q = ''; $('#search-input').value = ''; $('#search-clear').classList.remove('visible'); }
    else toggleSet(state[g], v);
    renderFilters(); renderList();
  });
  $('#reset-filters').addEventListener('click', () => {
    ['fields', 'lists', 'tags', 'read'].forEach((k) => state[k].clear());
    state.rating = 'all'; state.q = '';
    $('#search-input').value = ''; $('#search-clear').classList.remove('visible');
    renderFilters(); renderList();
  });
  $('#filters-toggle').addEventListener('click', () => {
    const open = $('#filters').classList.toggle('open');
    $('#filters-toggle').setAttribute('aria-expanded', String(open));
  });

  let timer;
  $('#search-input').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value.trim().toLowerCase();
      $('#search-clear').classList.toggle('visible', !!state.q);
      renderList();
    }, 120);
  });
  $('#search-clear').addEventListener('click', () => {
    state.q = ''; $('#search-input').value = ''; $('#search-clear').classList.remove('visible');
    $('#search-input').focus(); renderList();
  });
  $('#search-form').addEventListener('submit', (e) => e.preventDefault());

  $('#sort-select').addEventListener('change', (e) => { state.sort = e.target.value; renderList(); });
  $('.view-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    state.view = btn.dataset.view;
    document.querySelectorAll('.view-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
    renderList();
  });

  $('#books').addEventListener('click', (e) => {
    const card = e.target.closest('.book[data-id]');
    if (card) openBook(Number(card.dataset.id));
  });
  $('#books').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { const card = e.target.closest('.book[data-id]'); if (card) { e.preventDefault(); openBook(Number(card.dataset.id)); } }
  });
  $('#modal-panel').addEventListener('click', (e) => {
    if (e.target.closest('#modal-close')) return closeBook();
    const nav = e.target.closest('.modal-nav button[data-id]');
    if (nav && nav.dataset.id) return openBook(Number(nav.dataset.id));
  });
  $('#modal-backdrop').addEventListener('click', () => closeBook());
  document.addEventListener('keydown', (e) => {
    if ($('#modal').hidden) return;
    if (e.key === 'Escape') closeBook();
    if (e.key === 'ArrowLeft') { const p = $('.modal-nav .prev'); if (p && !p.disabled) openBook(Number(p.dataset.id)); }
    if (e.key === 'ArrowRight') { const n = $('.modal-nav .next'); if (n && !n.disabled) openBook(Number(n.dataset.id)); }
  });
  window.addEventListener('popstate', () => {
    const m = location.hash.match(/^#b(\d+)$/);
    if (m) openBook(Number(m[1]), false); else closeBook(false);
  });
  // 封面加载失败时回退为文字封面
  document.addEventListener('error', (e) => {
    if (e.target && e.target.tagName === 'IMG') e.target.remove();
  }, true);

  /* ---------- init ---------- */
  renderStats();
  renderFilters();
  renderList();
  const m = location.hash.match(/^#b(\d+)$/);
  if (m) openBook(Number(m[1]), false);
})();
