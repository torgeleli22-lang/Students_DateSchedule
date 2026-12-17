/* 휴학·자퇴 상담 일정 관리 — 화면 */
(function () {
  'use strict';
  const C = window.Core;
  const $app = document.getElementById('app');

  // ───────────────────────── 유틸 ─────────────────────────
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = (sel, el) => (el || document).querySelector(sel);
  const qsa = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const fmtDate = (d) => (d ? d.slice(5).replace('-', '/') + '(' + C.weekday(d) + ')' : '');
  const fmtFull = (d) => (d ? d.replace(/-/g, '.') + '(' + C.weekday(d) + ')' : '');
  const fmtSlot = (s) => (s ? fmtDate(s.date) + ' ' + s.start + '~' + s.end : '<span class="muted">미배정</span>');
  const fmtIso = (iso) => { if (!iso) return ''; const d = new Date(iso); return C.toDateStr(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const who = (a) => esc(a.grade) + '학년 ' + esc(a.classNo) + '반 ' + esc(a.name);
  const gradeLabel = (g) => (g === '심화' ? '전공심화' : g + '학년');

  function toast(msg, isError) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' error' : '');
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, isError ? 4500 : 2600);
  }

  function modal(title, bodyHtml, footHtml) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = '<div class="modal-back"><div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h2>' + esc(title) +
      '</h2><button class="x" data-close aria-label="닫기">×</button></div><div class="modal-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="modal-foot">' + footHtml + '</div>' : '') + '</div></div>';
    const back = root.firstChild;
    back.addEventListener('click', (e) => { if (e.target === back || e.target.hasAttribute('data-close')) closeModal(); });
    return back;
  }
  function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  function stageBadge(stage) {
    const cls = { pending: 'pending', done: 'done', rejected: 'rejected', cancelled: 'cancelled' }[stage.key] || 'confirmed';
    return '<span class="badge ' + cls + '">' + esc(stage.label) + '</span>';
  }
  function alertChips(alerts) {
    return alerts.map((x) => '<span class="alert-chip ' + x.level + '">' + esc(x.text) + '</span>').join('');
  }
  function worstLevel(alerts) {
    if (alerts.some((x) => x.level === 'danger')) return 'danger';
    if (alerts.some((x) => x.level === 'warn')) return 'warn';
    return alerts.length ? 'info' : '';
  }

  // ───────────────────────── 데이터 계층 ─────────────────────────
  // 서버(node server.js)가 있으면 서버 모드, 없으면 이 브라우저에만 저장하는 로컬 모드
  const LS_KEY = 'leave-scheduler-db-v1';
  const Api = {
    mode: 'local',
    token: sessionStorage.getItem('adminToken') || '',
    async init() {
      try {
        const r = await fetch('api/health', { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (j && j.mode === 'server') this.mode = 'server';
      } catch (e) { /* local */ }
      if (this.mode === 'local') {
        const b = document.getElementById('modeBanner');
        b.hidden = false;
        b.innerHTML = '로컬 모드: 데이터가 <b>이 브라우저에만</b> 저장됩니다. 여러 학생이 각자 신청하려면 서버(<code>node server.js</code>)로 실행하세요.';
      }
    },
    // local helpers
    _load() { try { return C.migrate(JSON.parse(localStorage.getItem(LS_KEY))); } catch (e) { return C.emptyDb(); } },
    _save(db) { localStorage.setItem(LS_KEY, JSON.stringify(db)); },
    _mut(fn) { const db = this._load(); const r = fn(db); this._save(db); return JSON.parse(JSON.stringify(r)); },
    async _req(method, url, body) {
      const headers = { 'Content-Type': 'application/json' };
      if (this.token) headers.Authorization = 'Bearer ' + this.token;
      const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 && url.indexOf('api/admin') === 0) { this.logout(true); }
      if (!r.ok) throw new Error(j.error || '요청 실패 (' + r.status + ')');
      return j;
    },
    async publicInfo() { return this.mode === 'server' ? this._req('GET', 'api/public') : C.publicInfo(this._load()); },
    async apply(input) { return this.mode === 'server' ? this._req('POST', 'api/applications', input) : this._mut((db) => C.createApplication(db, input)); },
    async lookup(studentNo, name) { return this.mode === 'server' ? this._req('POST', 'api/lookup', { studentNo, name }) : C.lookup(this._load(), studentNo, name); },
    async cancel(id, studentNo, name) { return this.mode === 'server' ? this._req('POST', 'api/cancel', { id, studentNo, name }) : this._mut((db) => C.studentCancel(db, id, studentNo, name)); },
    async login(password) {
      if (this.mode === 'server') { const j = await this._req('POST', 'api/login', { password }); this.token = j.token; }
      else { if (password !== this._load().settings.localPassword) throw new Error('비밀번호가 올바르지 않습니다.'); this.token = 'local'; }
      sessionStorage.setItem('adminToken', this.token);
    },
    logout(silent) {
      if (this.mode === 'server' && this.token && !silent) this._req('POST', 'api/admin/logout').catch(() => {});
      this.token = ''; sessionStorage.removeItem('adminToken');
    },
    isAdmin() { return !!this.token; },
    async adminDb() { return this.mode === 'server' ? this._req('GET', 'api/admin/db') : this._load(); },
    async action(action, args) {
      if (this.mode === 'server') return this._req('POST', 'api/admin/action', { action, args });
      const db = this._load();
      const result = C.runAdmin(db, action, args);
      this._save(db);
      return { result, db };
    },
  };

  // ───────────────────────── 라우팅 ─────────────────────────
  let PUB = null; // 공개 정보 캐시
  let ADB = null; // 관리자 DB 캐시

  function route() {
    const h = location.hash.replace(/^#\/?/, '') || 'apply';
    const [main, sub] = h.split('/');
    qsa('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === main));
    closeModal();
    const views = { apply: viewApply, lookup: viewLookup, guide: viewGuide, admin: () => viewAdmin(sub || 'dashboard') };
    (views[main] || viewApply)().catch((e) => { console.error(e); $app.innerHTML = '<div class="notice danger">' + esc(e.message) + '</div>'; });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  async function refreshPublic() {
    PUB = await Api.publicInfo();
    document.getElementById('brandDept').textContent = PUB.settings.deptName;
    document.title = PUB.settings.deptName + ' 휴학·자퇴 상담 일정';
    return PUB;
  }

  // ───────────────────────── 학생: 상담 신청 ─────────────────────────
  async function viewApply() {
    await refreshPublic();
    const S = PUB.settings;
    const openTerms = PUB.terms.filter((t) => t.open);
    if (!openTerms.length) {
      $app.innerHTML = '<div class="narrow"><div class="card"><h1>상담 신청</h1><div class="notice warn">현재 신청을 받고 있는 학기가 없습니다. 학과사무실(' + esc(S.deptPhone) + ')에 문의하세요.</div></div></div>';
      return;
    }
    const st = { type: '', termKey: openTerms[0].key, advisor: '', advisorSlotId: '', headSlotId: '' };

    $app.innerHTML = `
    <div class="narrow">
      <h1>휴학·자퇴 상담 신청</h1>
      <p class="muted">휴학·자퇴는 학과에서 <b>지도교수 상담 → 학과장 상담</b>${S.pledgeRequired ? ' → <b>서약서 작성</b>' : ''}을 마친 뒤 학생서비스팀에 접수합니다.
      원하는 상담 시간을 신청하면 학과에서 확인 후 <b>확정</b>해 드립니다. 확정 전까지는 일정이 바뀔 수 있어요.</p>
      <form id="applyForm" autocomplete="off">
        <div class="card">
          <div class="card-head"><span class="section-num">1</span><h2>학생 정보</h2></div>
          <div class="grid g5">
            <label class="field"><span class="req">학번</span><input name="studentNo" inputmode="numeric" placeholder="20250101" required></label>
            <label class="field"><span class="req">이름</span><input name="name" required></label>
            <label class="field"><span class="req">학년</span><select name="grade" required><option value="">선택</option><option value="1">1학년</option><option value="2">2학년</option><option value="3">3학년</option><option value="4">4학년</option><option value="심화">전공심화</option></select></label>
            <label class="field"><span class="req">반</span><input name="classNo" placeholder="A" required></label>
            <label class="field"><span class="req">연락처</span><input name="phone" inputmode="tel" placeholder="010-1234-5678" required></label>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><span class="section-num">2</span><h2>신청 내용</h2></div>
          <div class="grid g2" style="margin-bottom:12px">
            <label class="field"><span class="req">대상 학년도·학기</span><select name="termKey">${openTerms.map((t) => '<option value="' + t.key + '">' + C.termLabel(t.key) + '</option>').join('')}</select></label>
            <label class="field"><span>지금까지 사용한 일반휴학 횟수</span><select name="leaveCount"><option value="0">0회</option><option value="1">1회</option><option value="2">2회 이상</option></select></label>
          </div>
          <div class="field"><span class="req">신청 유형</span></div>
          <div class="type-grid" id="typeGrid">
            ${Object.entries(C.TYPES).map(([k, t]) => `<label class="type-card" data-type="${k}"><input type="radio" name="type" value="${k}"><strong>${esc(t.label)}</strong><small>${esc(t.form)}</small></label>`).join('')}
          </div>
          <div id="typeInfo" style="margin-top:12px"></div>
          <div id="enlistWrap" class="grid g2" hidden style="margin-bottom:12px">
            <label class="field"><span class="req">입영일</span><input type="date" name="enlistDate"></label>
          </div>
          <div class="field" style="margin-bottom:6px"><span>해당 사항 체크 (상담 시 확인용)</span></div>
          <div class="checks" style="margin-bottom:12px">
            <label class="check"><input type="checkbox" name="campusScholarship"> 이번 학기 교내장학금 감면</label>
            <label class="check"><input type="checkbox" name="hopeScholarship"> 신구희망장학금 수혜</label>
            <label class="check"><input type="checkbox" name="libraryOverdue"> 도서 미납 있음</label>
            <label class="check"><input type="checkbox" name="graduationDeferred"> 졸업유보생</label>
          </div>
          <label class="field"><span>사유 / 하고 싶은 말 (선택)</span><textarea name="reason" maxlength="500" placeholder="예) 군 입대 예정, 개인 사정 등"></textarea></label>
        </div>

        <div class="card">
          <div class="card-head"><span class="section-num">3</span><h2>상담 희망 시간</h2></div>
          <label class="field" style="max-width:320px;margin-bottom:12px"><span class="req">지도교수</span><select name="advisor"><option value="">선택하세요</option>${S.advisors.map((a) => '<option>' + esc(a) + '</option>').join('')}</select></label>
          <div id="deadlineInfo"></div>
          <h3><span class="badge advisor">1차</span> 지도교수 상담</h3>
          <div id="advisorSlots" class="slot-scroll" style="margin-bottom:16px"><p class="muted small">지도교수를 먼저 선택하세요.</p></div>
          <h3><span class="badge head">2차</span> 학과장 상담 <span class="muted small">(${esc(S.headName)})</span></h3>
          <div id="headSlots" class="slot-scroll"><p class="muted small">지도교수 상담 시간을 먼저 선택하세요.</p></div>
        </div>

        <div class="card">
          <label class="check" style="margin-bottom:12px"><input type="checkbox" name="agree" required> 입력한 정보(학번·이름·연락처)를 상담 일정 관리 목적으로 학과에서 사용하는 데 동의합니다.</label>
          <div class="btn-row"><button class="btn primary lg" type="submit">상담 신청하기</button><span class="muted small">신청 후 <a href="#/lookup">내 신청 조회</a>에서 확정 여부를 확인하세요.</span></div>
        </div>
      </form>
    </div>`;

    const form = qs('#applyForm');

    function currentDeadline() {
      const t = C.TYPES[st.type];
      if (!t) return null;
      if (t.enlist) {
        const d = form.enlistDate.value;
        return d ? { start: C.addDays(d, -7), end: d, note: '입영일 1주일 전 ~ 입영일' } : null;
      }
      const term = PUB.terms.find((x) => x.key === st.termKey);
      const p = term && term.periods[st.type];
      return p && p.end ? p : null;
    }

    function renderTypeInfo() {
      qsa('.type-card', form).forEach((el) => el.classList.toggle('selected', el.dataset.type === st.type));
      const t = C.TYPES[st.type];
      qs('#enlistWrap').hidden = !(t && t.enlist);
      if (!t) { qs('#typeInfo').innerHTML = ''; return; }
      qs('#typeInfo').innerHTML = '<div class="notice info"><b>' + esc(t.label) + ' 안내</b><ul>' + t.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul></div>';
    }

    function renderDeadline() {
      const dl = currentDeadline();
      const t = C.TYPES[st.type];
      let html = '';
      if (dl) {
        const left = C.diffDays(C.today(), dl.end);
        html = '<div class="notice ' + (left < 0 ? 'danger' : left <= 3 ? 'warn' : 'info') + '">학생서비스팀 접수기간: <b>' +
          (dl.start ? fmtFull(dl.start) + ' ~ ' : '') + fmtFull(dl.end) + '</b>' + (dl.note ? ' · ' + esc(dl.note) : '') +
          (left < 0 ? ' — <b>접수기간이 지났습니다. 학과사무실에 먼저 문의하세요.</b>' : ' — 상담은 마감일까지 모두 끝나야 하므로 그 이후 시간은 선택할 수 없습니다.') + '</div>';
      } else if (t && t.enlist) {
        html = '<div class="notice info">입영일을 입력하면 접수 가능 기간이 표시됩니다.</div>';
      } else if (t && t.period) {
        html = '<div class="notice info">이 학기의 접수기간은 아직 공지되지 않았습니다. 학교 공지를 확인하세요.</div>';
      }
      qs('#deadlineInfo').innerHTML = html;
    }

    function slotButtons(list, kind, selectedId, limit) {
      if (!list.length) return '<p class="empty">선택 가능한 상담 시간이 없습니다. 학과사무실(' + esc(S.deptPhone) + ')에 문의하세요.</p>';
      const byDay = {};
      list.forEach((s) => { (byDay[s.date] = byDay[s.date] || []).push(s); });
      return Object.keys(byDay).sort().map((d) => '<div class="slot-day"><div class="slot-day-title">' + fmtFull(d) + '</div><div class="slot-list">' +
        byDay[d].map((s) => {
          const reason = s.remaining <= 0 ? '마감' : limit && (s.date + s.start) <= limit.after ? '1차 이전' : limit && limit.end && s.date > limit.end ? '접수마감 후' : '';
          return '<button type="button" class="slot ' + kind + (s.id === selectedId ? ' selected' : '') + '" data-id="' + s.id + '"' + (reason ? ' disabled title="' + reason + '"' : '') + '>' +
            s.start + '~' + s.end + '<small>' + (reason || '남은 자리 ' + s.remaining) + (s.place ? ' · ' + esc(s.place) : '') + '</small></button>';
        }).join('') + '</div></div>').join('');
    }

    function renderSlots() {
      const dl = currentDeadline();
      const end = dl ? dl.end : '';
      const adv = PUB.slots.filter((s) => s.kind === 'advisor' && s.counselor === st.advisor && s.date >= C.today());
      if (st.advisor) qs('#advisorSlots').innerHTML = slotButtons(adv, 'advisor', st.advisorSlotId, { after: '', end });
      else qs('#advisorSlots').innerHTML = '<p class="muted small">지도교수를 먼저 선택하세요.</p>';
      const a1 = PUB.slots.find((s) => s.id === st.advisorSlotId);
      if (a1) {
        const heads = PUB.slots.filter((s) => s.kind === 'head' && s.date >= a1.date);
        qs('#headSlots').innerHTML = slotButtons(heads, 'head', st.headSlotId, { after: a1.date + a1.start, end });
      } else qs('#headSlots').innerHTML = '<p class="muted small">지도교수 상담 시간을 먼저 선택하세요.</p>';
    }

    function refreshAll() { renderTypeInfo(); renderDeadline(); renderSlots(); }

    form.addEventListener('change', (e) => {
      const n = e.target.name;
      if (n === 'type') { st.type = e.target.value; refreshAll(); }
      if (n === 'termKey') { st.termKey = e.target.value; refreshAll(); }
      if (n === 'enlistDate') { refreshAll(); }
      if (n === 'advisor') { st.advisor = e.target.value; st.advisorSlotId = ''; st.headSlotId = ''; renderSlots(); }
    });
    form.addEventListener('click', (e) => {
      const b = e.target.closest('.slot');
      if (!b || b.disabled) return;
      if (b.classList.contains('advisor')) {
        st.advisorSlotId = b.dataset.id;
        const a1 = PUB.slots.find((s) => s.id === st.advisorSlotId);
        const h = PUB.slots.find((s) => s.id === st.headSlotId);
        if (h && (h.date + h.start) <= (a1.date + a1.start)) st.headSlotId = '';
      } else st.headSlotId = b.dataset.id;
      renderSlots();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form;
      const input = {
        studentNo: f.studentNo.value, name: f.name.value, grade: f.grade.value, classNo: f.classNo.value, phone: f.phone.value,
        termKey: st.termKey, type: st.type, advisor: st.advisor, enlistDate: f.enlistDate.value, leaveCount: f.leaveCount.value,
        reason: f.reason.value, advisorSlotId: st.advisorSlotId, headSlotId: st.headSlotId,
        checks: { campusScholarship: f.campusScholarship.checked, hopeScholarship: f.hopeScholarship.checked, libraryOverdue: f.libraryOverdue.checked, graduationDeferred: f.graduationDeferred.checked },
      };
      const btn = qs('button[type=submit]', f);
      btn.disabled = true;
      try {
        const r = await Api.apply(input);
        sessionStorage.setItem('lastLookup', JSON.stringify({ studentNo: r.studentNo, name: r.name }));
        $app.innerHTML = '<div class="narrow"><div class="card result-big"><p class="muted">신청이 접수되었습니다</p><div class="code">' + esc(r.code) + '</div>' +
          '<p>' + who(r) + ' · ' + esc(C.TYPES[r.type].label) + ' · ' + C.termLabel(r.termKey) + '</p></div>' + appCard(r, false) +
          '<div class="btn-row"><a class="btn primary" href="#/lookup">내 신청 조회로 이동</a><a class="btn" href="#/guide">절차 안내 보기</a></div></div>';
      } catch (err) {
        toast(err.message, true);
        await refreshPublic();
        renderSlots();
      } finally { btn.disabled = false; }
    });
  }

  // ───────────────────────── 학생: 신청 카드 ─────────────────────────
  function stepsBar(app) {
    const stage = app.stage || C.stageOf(app);
    const keys = ['pending', 'advisor', 'head'].concat(app.pledgeRequired ? ['pledge'] : []).concat(['guided', 'done']);
    const labels = { pending: '확정', advisor: '지도교수 상담', head: '학과장 상담', pledge: '서약서', guided: '동선 안내', done: '학과 절차 완료' };
    const idx = keys.indexOf(stage.key);
    if (idx < 0) return '';
    return '<div class="steps">' + keys.map((k, i) => '<div class="step ' + (i < idx ? 'done' : i === idx ? 'current' : '') + '">' + labels[k] + '</div>').join('') + '</div>';
  }

  function nextGuideHtml(app) {
    const t = C.TYPES[app.type];
    const G = C.COMMON_GUIDE;
    const docs = t.docs.slice();
    if (app.pledgeRequired) docs.push('서약서(학과통합 학생 제출)');
    return '<div class="notice ok"><b>학과 절차 이후 동선</b><ol style="margin:6px 0 0;padding-left:20px">' +
      '<li>준비물: ' + docs.map(esc).join(', ') + '</li>' +
      '<li>제출: <b>' + esc(G.office) + '</b> · ' + esc(G.hours) + '</li>' +
      '<li>' + esc(G.after) + '</li></ol></div>';
  }

  function appCard(app, withCancel) {
    const t = C.TYPES[app.type] || { label: app.type };
    const stage = app.stage || C.stageOf(app);
    const dl = app.deadline;
    const showGuide = app.status === 'confirmed' && app.steps.advisor.done && app.steps.head.done;
    const canCancel = withCancel && C.isActive(app) && !app.steps.advisor.done;
    return '<div class="card"><div class="card-head"><h3>' + esc(app.code) + ' · ' + esc(t.label) + '</h3>' + stageBadge(stage) + '<span class="spacer"></span><span class="muted small">' + C.termLabel(app.termKey) + '</span></div>' +
      (app.status === 'pending' ? '<div class="notice warn">학과에서 일정을 확인 중입니다. <b>확정</b>되기 전에는 상담 시간이 조정될 수 있습니다.</div>' : '') +
      (app.status === 'rejected' ? '<div class="notice danger"><b>반려 사유:</b> ' + esc(app.rejectReason) + '<br>학과사무실에 문의하거나 다시 신청해 주세요.</div>' : '') +
      (app.status === 'confirmed' ? stepsBar(app) : '') +
      '<dl class="kv"><dt>학생</dt><dd>' + who(app) + ' (' + esc(app.studentNo) + ')</dd>' +
      '<dt>1차 지도교수 상담</dt><dd>' + fmtSlot(app.advisorSlot) + (app.advisorSlot ? ' · ' + esc(app.advisorSlot.counselor) + (app.advisorSlot.place ? ' · ' + esc(app.advisorSlot.place) : '') : '') + (app.steps.advisor.done ? ' <span class="badge done">완료</span>' : '') + '</dd>' +
      '<dt>2차 학과장 상담</dt><dd>' + fmtSlot(app.headSlot) + (app.headSlot && app.headSlot.place ? ' · ' + esc(app.headSlot.place) : '') + (app.steps.head.done ? ' <span class="badge done">완료</span>' : '') + '</dd>' +
      (dl ? '<dt>접수기간</dt><dd>' + (dl.start ? fmtFull(dl.start) + ' ~ ' : '') + fmtFull(dl.end) + '</dd>' : '') +
      '</dl>' + (showGuide ? nextGuideHtml(app) : '') +
      (canCancel ? '<button class="btn danger sm" data-cancel="' + app.id + '">신청 취소</button>' : '') + '</div>';
  }

  // ───────────────────────── 학생: 조회 ─────────────────────────
  async function viewLookup() {
    await refreshPublic();
    const last = JSON.parse(sessionStorage.getItem('lastLookup') || 'null') || {};
    $app.innerHTML = '<div class="narrow"><h1>내 신청 조회</h1><div class="card"><form id="lkForm" class="grid g3" style="align-items:end">' +
      '<label class="field"><span>학번</span><input name="studentNo" value="' + esc(last.studentNo || '') + '" required></label>' +
      '<label class="field"><span>이름</span><input name="name" value="' + esc(last.name || '') + '" required></label>' +
      '<div><button class="btn primary" type="submit">조회</button></div></form></div><div id="lkResult"></div></div>';
    const f = qs('#lkForm');
    async function run() {
      try {
        const list = await Api.lookup(f.studentNo.value, f.name.value);
        sessionStorage.setItem('lastLookup', JSON.stringify({ studentNo: f.studentNo.value.trim(), name: f.name.value.trim() }));
        qs('#lkResult').innerHTML = list.length ? list.map((a) => appCard(a, true)).join('') : '<div class="card empty">신청 내역이 없습니다.</div>';
      } catch (e) { toast(e.message, true); }
    }
    f.addEventListener('submit', (e) => { e.preventDefault(); run(); });
    qs('#lkResult').addEventListener('click', async (e) => {
      const id = e.target.dataset.cancel;
      if (!id || !confirm('이 신청을 취소할까요? 예약한 상담 시간도 함께 취소됩니다.')) return;
      try { await Api.cancel(id, f.studentNo.value, f.name.value); toast('취소되었습니다.'); run(); } catch (err) { toast(err.message, true); }
    });
    if (last.studentNo && last.name) run();
  }

  // ───────────────────────── 절차 안내 ─────────────────────────
  async function viewGuide() {
    await refreshPublic();
    const S = PUB.settings;
    const G = C.COMMON_GUIDE;
    const periodRows = PUB.terms.map((t) => '<tr><td class="nowrap"><b>' + C.termLabel(t.key) + '</b>' + (t.open ? ' <span class="badge confirmed">신청 중</span>' : '') + '</td>' +
      Object.entries(C.TYPES).filter(([, ty]) => ty.period).map(([k]) => { const p = t.periods[k] || {}; return '<td>' + (p.end ? (p.start ? fmtDate(p.start) + '~' : '~') + fmtDate(p.end) : '<span class="muted">' + (p.note ? '' : '미정') + '</span>') + (p.note ? '<div class="muted small">' + esc(p.note) + '</div>' : '') + '</td>'; }).join('') + '</tr>').join('');
    $app.innerHTML = `<div class="narrow">
      <h1>휴학·자퇴 절차 안내</h1>
      <div class="card"><h2>전체 흐름</h2>
        <ol class="guide-steps">
          <li class="dept"><b>이 사이트에서 상담 신청</b> <span class="tag-dept">학과</span><div class="where">지도교수·학과장 상담 희망 시간 선택 → 학과 확인 후 확정</div></li>
          <li class="dept"><b>휴학계획서 작성 후 지도교수 상담</b> <span class="tag-dept">학과</span><div class="where">확인 서명, 지도교수가 포털시스템에 상담내역 입력</div></li>
          <li class="dept"><b>학과장 상담</b> <span class="tag-dept">학과</span><div class="where">확인 서명, 학과장이 포털시스템에 상담내역 입력</div></li>
          ${S.pledgeRequired ? '<li class="dept"><b>서약서 작성</b> <span class="tag-dept">학과</span><div class="where">' + esc(S.pledgeNote) + '</div></li>' : ''}
          <li class="dept"><b>휴학원(자퇴원) 출력 및 상담내역·서명 받기</b> <span class="tag-dept">학과</span><div class="where">학과사무실</div></li>
          <li><b>학생서비스팀 제출·접수증 수령</b><div class="where">${esc(G.office)} · ${esc(G.hours)}</div></li>
          <li><b>처리 결과 확인</b><div class="where">${esc(G.after)}</div></li>
        </ol>
        <p class="muted small">※ 휴학은 온라인 불가, 방문접수만 가능합니다. 군입대휴학은 지도교수·학과장 확인 서명만 받으면 됩니다.</p>
      </div>
      <div class="card"><h2>학기별 접수기간</h2><div class="table-wrap"><table><thead><tr><th>학기</th>${Object.values(C.TYPES).filter((t) => t.period).map((t) => '<th>' + esc(t.short) + '</th>').join('')}</tr></thead><tbody>${periodRows}</tbody></table></div>
        <p class="muted small" style="margin-top:8px">군입대휴학: 입영일 1주일 전부터 입영일까지</p></div>
      ${Object.values(C.TYPES).map((t) => `<div class="card"><h3>${esc(t.label)}</h3><p><b>준비물</b>: ${t.docs.map(esc).join(', ')}${S.pledgeRequired ? ', 서약서(학과통합 학생)' : ''}</p><ul>${t.notes.map((n) => '<li>' + esc(n) + '</li>').join('')}</ul></div>`).join('')}
      <div class="card"><h3>공통 유의사항</h3><ul>${G.extra.map((x) => '<li>' + esc(x) + '</li>').join('')}</ul>
        <h3>문의</h3><ul><li>학과사무실: ${esc(S.deptPhone)}</li>${G.contacts.map((c) => '<li>' + esc(c[0]) + ': ' + esc(c[1]) + '</li>').join('')}</ul></div>
    </div>`;
  }

  // ───────────────────────── 관리자 ─────────────────────────
  const AS = { term: 'all', filter: { status: 'active', type: '', grade: '', q: '', alert: false }, month: null };

  async function viewAdmin(sub) {
    if (!Api.isAdmin()) return viewLogin();
    try { ADB = await Api.adminDb(); } catch (e) { if (!Api.isAdmin()) return viewLogin(); throw e; }
    document.getElementById('brandDept').textContent = ADB.settings.deptName;
    const dash = C.dashboard(ADB);
    const dangerCount = dash.rows.filter((r) => r.alerts.some((a) => a.level === 'danger')).length;
    const tabs = [['dashboard', '대시보드'], ['list', '신청 관리'], ['calendar', '일정 캘린더'], ['slots', '상담 시간'], ['settings', '설정']];
    $app.innerHTML = '<div class="subnav">' + tabs.map(([k, l]) => '<a href="#/admin/' + k + '" class="' + (k === sub ? 'active' : '') + '">' + l +
      (k === 'dashboard' && dangerCount ? '<span class="count">' + dangerCount + '</span>' : '') + '</a>').join('') +
      '<span style="flex:1"></span><a href="#/admin" id="logoutBtn" class="muted">로그아웃</a></div><div id="adminBody"></div>';
    qs('#logoutBtn').addEventListener('click', (e) => { e.preventDefault(); Api.logout(); route(); });
    const fn = { dashboard: adminDashboard, list: adminList, calendar: adminCalendar, slots: adminSlots, settings: adminSettings }[sub] || adminDashboard;
    fn(qs('#adminBody'), dash);
  }

  function viewLogin() {
    $app.innerHTML = '<div class="narrow" style="max-width:420px"><div class="card"><h2>학과 관리자 로그인</h2><form id="loginForm">' +
      '<label class="field" style="margin-bottom:12px"><span>비밀번호</span><input type="password" name="pw" autofocus required></label>' +
      '<button class="btn primary" type="submit">로그인</button>' +
      (Api.mode === 'local' ? '<p class="muted small" style="margin-top:10px">로컬 모드 초기 비밀번호는 1234 입니다. 설정에서 바꾸세요.</p>' : '') + '</form></div></div>';
    qs('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await Api.login(e.target.pw.value); route(); } catch (err) { toast(err.message, true); }
    });
    return Promise.resolve();
  }

  async function act(action, args, okMsg) {
    try {
      const r = await Api.action(action, args);
      ADB = r.db;
      if (okMsg) toast(okMsg);
      return r.result || true;
    } catch (e) { toast(e.message, true); return null; }
  }

  function inTerm(a) { return AS.term === 'all' || a.termKey === AS.term; }
  function termSelect() {
    return '<select id="termSel"><option value="all">전체 학기</option>' + ADB.terms.map((t) => '<option value="' + t.key + '"' + (AS.term === t.key ? ' selected' : '') + '>' + C.termLabel(t.key) + (t.open ? ' (신청 중)' : '') + '</option>').join('') + '</select>';
  }
  function bindTermSel(el, rerender) {
    const s = qs('#termSel', el);
    if (s) s.addEventListener('change', () => { AS.term = s.value; rerender(); });
  }
  function slotOf(id) { return C.findSlot(ADB, id); }
  function nextDateOf(a) {
    const s1 = slotOf(a.advisorSlotId), s2 = slotOf(a.headSlotId);
    if (!a.steps.advisor.done && s1) return s1;
    if (!a.steps.head.done && s2) return s2;
    return null;
  }

  // ── 대시보드
  function adminDashboard(el) {
    const t0 = C.today();
    const apps = ADB.applications.filter(inTerm);
    const rows = apps.map((a) => ({ a, stage: C.stageOf(a), alerts: C.alertsFor(ADB, a, t0) }));
    const cnt = (fn) => rows.filter(fn).length;
    const flagged = rows.filter((r) => r.alerts.some((x) => x.level !== 'info')).sort((x, y) => {
      const w = (r) => (r.alerts.some((a) => a.level === 'danger') ? 0 : 1);
      return w(x) - w(y) || x.stage.order - y.stage.order;
    });
    const dash = C.dashboard(ADB, t0);

    const cols = [['pending', '확정 대기'], ['advisor', '지도교수 상담'], ['head', '학과장 상담'], ['pledge', '서약서'], ['guided', '동선 안내'], ['done', '완료']];
    const board = cols.map(([k, l]) => {
      const items = rows.filter((r) => r.stage.key === k).sort((x, y) => { const nx = nextDateOf(x.a), ny = nextDateOf(y.a); return ((nx ? nx.date + nx.start : 'z')).localeCompare(ny ? ny.date + ny.start : 'z'); });
      return '<div class="board-col"><h4><span>' + l + '</span><span>' + items.length + '</span></h4>' + (items.map((r) => {
        const n = nextDateOf(r.a);
        const lv = worstLevel(r.alerts);
        return '<div class="mini ' + (lv === 'danger' ? 'has-danger' : lv === 'warn' ? 'has-warn' : '') + '" data-open="' + r.a.id + '"><b>' + esc(r.a.name) + '</b> <span class="meta">' + esc(r.a.grade) + '-' + esc(r.a.classNo) + '</span><div class="meta">' + esc(C.TYPES[r.a.type].short) +
          (n ? ' · ' + fmtDate(n.date) + ' ' + n.start : '') + '</div></div>';
      }).join('') || '<div class="muted small" style="padding:4px">없음</div>') + '</div>';
    }).join('');

    // 오늘 ~ 7일 일정
    const upcoming = [];
    apps.filter(C.isActive).forEach((a) => {
      [['advisor', a.advisorSlotId], ['head', a.headSlotId]].forEach(([k, sid]) => {
        const s = slotOf(sid);
        if (s && s.date >= t0 && s.date <= C.addDays(t0, 7)) upcoming.push({ a, k, s });
      });
    });
    upcoming.sort((x, y) => (x.s.date + x.s.start).localeCompare(y.s.date + y.s.start));

    el.innerHTML = `
      <div class="toolbar"><h1 style="margin:0 12px 0 0">한눈에 보기</h1>${termSelect()}<span class="muted small">오늘 ${fmtFull(t0)}</span></div>
      ${dash.termsNoPeriod.length ? '<div class="notice warn">신청 중인 학기(' + dash.termsNoPeriod.map(C.termLabel).join(', ') + ')에 접수기간이 비어 있는 유형이 있습니다. 학교 공지가 나오면 <a href="#/admin/settings">설정</a>에서 입력하세요. 접수기간이 있어야 마감 임박 알림이 동작합니다.</div>' : ''}
      <div class="stats">
        <div class="stat danger" data-go="alert"><div class="num">${flagged.filter((r) => r.alerts.some((x) => x.level === 'danger')).length}</div><div class="lbl">긴급 확인 필요</div></div>
        <div class="stat warn" data-go="pending"><div class="num">${cnt((r) => r.stage.key === 'pending')}</div><div class="lbl">확정 대기</div></div>
        <div class="stat primary" data-go="confirmed"><div class="num">${cnt((r) => r.a.status === 'confirmed' && r.stage.key !== 'done')}</div><div class="lbl">확정·진행 중</div></div>
        <div class="stat ok" data-go="done"><div class="num">${cnt((r) => r.stage.key === 'done')}</div><div class="lbl">학과 절차 완료</div></div>
        <div class="stat" data-go="closed"><div class="num">${cnt((r) => !C.isActive(r.a))}</div><div class="lbl">반려·취소</div></div>
      </div>
      <div class="card"><div class="card-head"><h2>놓치면 안 되는 학생</h2><span class="muted small">${flagged.length}명</span></div>
        <div class="alert-list">${flagged.length ? flagged.map((r) => '<div class="item"><div class="who"><a href="#" data-open="' + r.a.id + '"><b>' + who(r.a) + '</b></a><div class="muted small">' + esc(r.a.code) + ' · ' + esc(C.TYPES[r.a.type].label) + '</div></div><div style="flex:1">' + stageBadge(r.stage) + ' ' + alertChips(r.alerts.filter((x) => x.level !== 'info')) + '</div></div>').join('') : '<div class="empty">지금은 확인이 필요한 학생이 없습니다 👍</div>'}</div></div>
      <div class="card"><div class="card-head"><h2>진행 현황 보드</h2><span class="muted small">카드를 누르면 상세 정보</span></div><div class="board">${board}</div></div>
      <div class="card"><div class="card-head"><h2>앞으로 7일 상담 일정</h2><span class="spacer"></span><a class="btn sm" href="#/admin/calendar">캘린더 보기</a></div>
        ${upcoming.length ? upcoming.map((u) => agendaRow(u)).join('') : '<div class="empty">예정된 상담이 없습니다.</div>'}</div>`;

    bindTermSel(el, () => adminDashboard(el));
    el.onclick = (e) => {
      const o = e.target.closest('[data-open]');
      if (o) { e.preventDefault(); openDetail(o.dataset.open, () => adminDashboard(el)); return; }
      const g = e.target.closest('[data-go]');
      if (g) {
        const k = g.dataset.go;
        AS.filter = { status: k === 'alert' ? 'active' : k === 'closed' ? 'closed' : k, type: '', grade: '', q: '', alert: k === 'alert' };
        location.hash = '#/admin/list';
      }
    };
  }

  function agendaRow(u) {
    const done = u.a.steps[u.k].done;
    return '<div class="agenda-row" data-open="' + u.a.id + '"><span class="nowrap">' + fmtDate(u.s.date) + ' ' + u.s.start + '</span><span class="badge ' + u.k + '">' + (u.k === 'advisor' ? '지도교수' : '학과장') + '</span>' +
      '<span>' + who(u.a) + ' <span class="muted small">· ' + esc(C.TYPES[u.a.type].short) + ' · ' + esc(u.s.counselor) + '</span></span>' +
      '<span>' + (u.a.status === 'pending' ? '<span class="badge pending">미확정</span>' : done ? '<span class="badge done">완료</span>' : '<span class="badge confirmed">확정</span>') + '</span></div>';
  }

  // ── 신청 관리
  function adminList(el) {
    const F = AS.filter;
    const t0 = C.today();
    let rows = ADB.applications.filter(inTerm).map((a) => ({ a, stage: C.stageOf(a), alerts: C.alertsFor(ADB, a, t0) }));
    rows = rows.filter((r) => {
      const a = r.a;
      if (F.status === 'active' && !C.isActive(a)) return false;
      if (F.status === 'pending' && a.status !== 'pending') return false;
      if (F.status === 'confirmed' && !(a.status === 'confirmed' && r.stage.key !== 'done')) return false;
      if (F.status === 'done' && r.stage.key !== 'done') return false;
      if (F.status === 'closed' && C.isActive(a)) return false;
      if (F.type && a.type !== F.type) return false;
      if (F.grade && a.grade !== F.grade) return false;
      if (F.alert && !r.alerts.some((x) => x.level === 'danger')) return false;
      if (F.q) { const q = F.q.toLowerCase(); if (![a.name, a.studentNo, a.code, a.classNo, a.advisor].join(' ').toLowerCase().includes(q)) return false; }
      return true;
    });
    rows.sort((x, y) => {
      const nx = nextDateOf(x.a), ny = nextDateOf(y.a);
      return x.stage.order - y.stage.order || (nx ? nx.date + nx.start : 'z').localeCompare(ny ? ny.date + ny.start : 'z');
    });
    const grades = Array.from(new Set(ADB.applications.map((a) => a.grade))).sort();

    el.innerHTML = `
      <div class="toolbar">
        ${termSelect()}
        <select id="fStatus">${[['active', '진행 중 전체'], ['pending', '확정 대기'], ['confirmed', '확정·진행 중'], ['done', '학과 절차 완료'], ['closed', '반려·취소'], ['all', '전체']].map(([v, l]) => '<option value="' + v + '"' + (F.status === v ? ' selected' : '') + '>' + l + '</option>').join('')}</select>
        <select id="fType"><option value="">모든 유형</option>${Object.entries(C.TYPES).map(([k, t]) => '<option value="' + k + '"' + (F.type === k ? ' selected' : '') + '>' + t.label + '</option>').join('')}</select>
        <select id="fGrade"><option value="">모든 학년</option>${grades.map((g) => '<option value="' + esc(g) + '"' + (F.grade === g ? ' selected' : '') + '>' + gradeLabel(g) + '</option>').join('')}</select>
        <input id="fQ" placeholder="이름·학번·신청번호 검색" value="${esc(F.q)}">
        <label class="check"><input type="checkbox" id="fAlert" ${F.alert ? 'checked' : ''}> 긴급만</label>
        <span style="flex:1"></span>
        <span class="muted small">${rows.length}건</span>
        <button class="btn sm" id="csvBtn">CSV 내려받기</button>
      </div>
      <div class="card" style="padding:0"><div class="table-wrap"><table>
        <thead><tr><th>신청</th><th>학생</th><th>유형·학기</th><th>1차 지도교수</th><th>2차 학과장</th><th>진행 체크</th><th>상태 / 알림</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map(listRow).join('') : '<tr><td colspan="8" class="empty">조건에 맞는 신청이 없습니다.</td></tr>'}</tbody>
      </table></div></div>
      <div class="legend"><span>진행 체크: 지도=지도교수 상담, 학과장=학과장 상담, 서약=서약서, 안내=학생서비스팀 동선 안내</span></div>`;

    const rer = () => adminList(el);
    bindTermSel(el, rer);
    qs('#fStatus', el).addEventListener('change', (e) => { F.status = e.target.value; rer(); });
    qs('#fType', el).addEventListener('change', (e) => { F.type = e.target.value; rer(); });
    qs('#fGrade', el).addEventListener('change', (e) => { F.grade = e.target.value; rer(); });
    qs('#fAlert', el).addEventListener('change', (e) => { F.alert = e.target.checked; rer(); });
    let tmr;
    qs('#fQ', el).addEventListener('input', (e) => { clearTimeout(tmr); tmr = setTimeout(() => { F.q = e.target.value; rer(); const i = qs('#fQ', el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
    qs('#csvBtn', el).addEventListener('click', () => downloadCsv(rows));
    el.onclick = async (e) => {
      const b = e.target.closest('button, a');
      if (!b) return;
      if (b.dataset.open) { e.preventDefault(); openDetail(b.dataset.open, rer); }
      if (b.dataset.confirm) { if (await act('confirm', { id: b.dataset.confirm }, '확정했습니다.')) rer(); }
      if (b.dataset.reject) { askReject(b.dataset.reject, rer); }
      if (b.dataset.step) { const [id, step, on] = b.dataset.step.split('|'); if (await act('setStep', { id, step, done: on !== '1' })) rer(); }
    };
  }

  function listRow(r) {
    const a = r.a;
    const s1 = slotOf(a.advisorSlotId), s2 = slotOf(a.headSlotId);
    const lv = worstLevel(r.alerts);
    const keys = ['advisor', 'head'].concat(a.pledgeRequired ? ['pledge'] : []).concat(['guided']);
    const short = { advisor: '지도', head: '학과장', pledge: '서약', guided: '안내' };
    const toggles = a.status === 'confirmed' ? '<div class="step-toggles">' + keys.map((k) => '<button class="step-toggle' + (a.steps[k].done ? ' on' : '') + '" data-step="' + a.id + '|' + k + '|' + (a.steps[k].done ? 1 : 0) + '" title="' + C.STEP_LABELS[k] + '">' + (a.steps[k].done ? '✓ ' : '') + short[k] + '</button>').join('') + '</div>' : '<span class="muted small">확정 후 체크</span>';
    return '<tr class="' + (lv === 'danger' ? 'row-danger' : lv === 'warn' ? 'row-warn' : '') + '">' +
      '<td class="nowrap"><a href="#" data-open="' + a.id + '"><b>' + esc(a.code) + '</b></a><div class="muted small">' + fmtIso(a.createdAt).slice(5, 10) + ' 신청</div></td>' +
      '<td class="nowrap">' + who(a) + '<div class="muted small">' + esc(a.studentNo) + ' · ' + esc(a.phone) + '</div></td>' +
      '<td>' + esc(C.TYPES[a.type].label) + '<div class="muted small">' + C.termLabel(a.termKey) + '</div></td>' +
      '<td class="nowrap">' + fmtSlot(s1) + '<div class="muted small">' + esc(a.advisor) + '</div></td>' +
      '<td class="nowrap">' + fmtSlot(s2) + '</td>' +
      '<td>' + toggles + '</td>' +
      '<td>' + stageBadge(r.stage) + '<div>' + alertChips(r.alerts) + '</div></td>' +
      '<td class="nowrap">' + (a.status === 'pending' ? '<button class="btn ok sm" data-confirm="' + a.id + '">확정</button> <button class="btn danger sm" data-reject="' + a.id + '">반려</button>' : '<button class="btn sm" data-open="' + a.id + '">상세</button>') + '</td></tr>';
  }

  function askReject(id, after) {
    const m = modal('신청 반려', '<p>학생이 조회 화면에서 반려 사유를 보게 됩니다.</p><label class="field"><span>반려 사유</span><textarea id="rjReason" placeholder="예) 해당 일정 상담 불가 — 다른 시간으로 다시 신청해 주세요."></textarea></label>',
      '<button class="btn" data-close>취소</button><button class="btn danger" id="rjOk">반려</button>');
    qs('#rjOk', m).addEventListener('click', async () => {
      if (await act('reject', { id, reason: qs('#rjReason', m).value }, '반려했습니다.')) { closeModal(); after(); }
    });
  }

  function downloadCsv(rows) {
    const head = ['신청번호', '신청일', '학기', '학년', '반', '학번', '이름', '연락처', '유형', '지도교수', '지도교수상담', '학과장상담', '입영일', '상태', '진행단계', '지도교수상담완료', '학과장상담완료', '서약서', '동선안내', '알림', '사유', '메모'];
    const lines = rows.map(({ a, stage, alerts }) => {
      const s1 = slotOf(a.advisorSlotId), s2 = slotOf(a.headSlotId);
      return [a.code, fmtIso(a.createdAt), C.termLabel(a.termKey), a.grade, a.classNo, a.studentNo, a.name, a.phone, C.TYPES[a.type].label, a.advisor,
        s1 ? s1.date + ' ' + s1.start : '', s2 ? s2.date + ' ' + s2.start : '', a.enlistDate, C.STATUS[a.status], stage.label,
        a.steps.advisor.done ? 'O' : '', a.steps.head.done ? 'O' : '', a.pledgeRequired ? (a.steps.pledge.done ? 'O' : 'X') : '해당없음', a.steps.guided.done ? 'O' : '',
        alerts.map((x) => x.text).join(' / '), a.reason, a.adminMemo];
    });
    const csv = '\ufeff' + [head].concat(lines).map((r) => r.map((v) => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = '휴학자퇴상담_' + C.today() + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ── 상세 모달
  function openDetail(id, after) {
    const a = ADB.applications.find((x) => x.id === id);
    if (!a) return;
    const stage = C.stageOf(a);
    const alerts = C.alertsFor(ADB, a);
    const dl = C.deadlineOf(ADB, a);
    const slotOptions = (kind, cur) => {
      const list = ADB.slots.filter((s) => s.kind === kind && (kind === 'head' || s.counselor === a.advisor) && (s.id === cur || s.date >= C.today()))
        .sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
      return '<option value="">미배정</option>' + list.map((s) => {
        const used = C.slotUsage(ADB, s.id, a.id);
        const full = used >= s.capacity;
        return '<option value="' + s.id + '"' + (s.id === cur ? ' selected' : '') + (full && s.id !== cur ? ' disabled' : '') + '>' + fmtDate(s.date) + ' ' + s.start + '~' + s.end + ' (' + used + '/' + s.capacity + (full ? ' 마감' : '') + ')' + (kind === 'advisor' ? '' : '') + '</option>';
      }).join('');
    };
    const keys = ['advisor', 'head', 'pledge', 'guided'];
    const ch = a.checks || {};
    const body = `
      ${alerts.length ? '<div style="margin-bottom:10px">' + alertChips(alerts) + '</div>' : ''}
      ${a.status === 'confirmed' ? stepsBar(a) : ''}
      <dl class="kv">
        <dt>상태</dt><dd>${stageBadge(stage)} ${a.status === 'rejected' ? '<span class="muted small">사유: ' + esc(a.rejectReason) + '</span>' : ''}</dd>
        <dt>학생</dt><dd>${who(a)} · ${esc(a.studentNo)} · ${esc(a.phone)}</dd>
        <dt>신청</dt><dd>${esc(C.TYPES[a.type].label)} · ${C.termLabel(a.termKey)} · ${fmtIso(a.createdAt)}</dd>
        ${a.enlistDate ? '<dt>입영일</dt><dd>' + fmtFull(a.enlistDate) + '</dd>' : ''}
        <dt>접수 마감</dt><dd>${dl ? (dl.start ? fmtFull(dl.start) + ' ~ ' : '') + fmtFull(dl.end) : '<span class="muted">미설정</span>'}</dd>
        <dt>휴학 사용</dt><dd>${a.leaveCount >= 2 ? '2회 이상' : a.leaveCount + '회'}</dd>
        <dt>확인 사항</dt><dd>${[ch.campusScholarship && '교내장학금 감면', ch.hopeScholarship && '신구희망장학금', ch.libraryOverdue && '도서 미납', ch.graduationDeferred && '졸업유보생'].filter(Boolean).join(', ') || '<span class="muted">없음</span>'}</dd>
        <dt>사유</dt><dd>${esc(a.reason) || '<span class="muted">-</span>'}</dd>
      </dl>
      <div class="grid g2" style="margin-bottom:12px">
        <label class="field"><span>지도교수</span><select id="dAdvisor">${ADB.settings.advisors.concat(ADB.settings.advisors.includes(a.advisor) ? [] : [a.advisor]).map((n) => '<option' + (n === a.advisor ? ' selected' : '') + '>' + esc(n) + '</option>').join('')}</select></label>
        <label class="field"><span>서약서 대상</span><select id="dPledge"><option value="1" ${a.pledgeRequired ? 'selected' : ''}>대상 (학과통합)</option><option value="0" ${!a.pledgeRequired ? 'selected' : ''}>대상 아님</option></select></label>
        <label class="field"><span>1차 지도교수 상담 시간</span><select id="dS1" ${C.isActive(a) ? '' : 'disabled'}>${slotOptions('advisor', a.advisorSlotId)}</select></label>
        <label class="field"><span>2차 학과장 상담 시간</span><select id="dS2" ${C.isActive(a) ? '' : 'disabled'}>${slotOptions('head', a.headSlotId)}</select></label>
      </div>
      <div class="field" style="margin-bottom:6px"><span>진행 체크</span></div>
      <div class="checks" style="margin-bottom:12px">${keys.map((k) => '<label class="check"><input type="checkbox" data-stepchk="' + k + '" ' + (a.steps[k].done ? 'checked' : '') + (a.status !== 'confirmed' || (k === 'pledge' && !a.pledgeRequired) ? ' disabled' : '') + '> ' + C.STEP_LABELS[k] + (a.steps[k].at ? ' <span class="muted small">(' + fmtIso(a.steps[k].at).slice(5) + ')</span>' : '') + '</label>').join('')}</div>
      <label class="field" style="margin-bottom:12px"><span>학과 메모 (학생에게 보이지 않음)</span><textarea id="dMemo">${esc(a.adminMemo)}</textarea></label>
      ${a.status === 'confirmed' ? nextGuideHtml(a) : ''}
      <details><summary class="muted small">처리 기록</summary><div class="log">${(a.log || []).slice().reverse().map((l) => fmtIso(l.at) + ' — ' + esc(l.text)).join('<br>')}</div></details>`;
    const foot = (a.status === 'pending' ? '<button class="btn ok" data-a="confirm">일정 확정</button><button class="btn danger" data-a="reject">반려</button>' : '') +
      (a.status === 'confirmed' ? '<button class="btn danger" data-a="cancel">취소 처리</button>' : '') +
      (!C.isActive(a) ? '<button class="btn" data-a="reopen">확정 대기로 되돌리기</button><button class="btn danger" data-a="remove">삭제</button>' : '') +
      '<span style="flex:1"></span><button class="btn" data-close>닫기</button><button class="btn primary" data-a="save">저장</button>';
    const m = modal(a.code + ' · ' + a.name, body, foot);
    const reopen = () => { after(); openDetail(id, after); };

    qs('#dS1', m).addEventListener('change', async (e) => { await act('assignSlot', { id, kind: 'advisor', slotId: e.target.value }, '지도교수 상담 시간을 변경했습니다.'); reopen(); });
    qs('#dS2', m).addEventListener('change', async (e) => { await act('assignSlot', { id, kind: 'head', slotId: e.target.value }, '학과장 상담 시간을 변경했습니다.'); reopen(); });
    qsa('[data-stepchk]', m).forEach((c) => c.addEventListener('change', async () => { await act('setStep', { id, step: c.dataset.stepchk, done: c.checked }); reopen(); }));
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const k = b.dataset.a;
      if (k === 'save') {
        if (await act('update', { id, patch: { adminMemo: qs('#dMemo', m).value, advisor: qs('#dAdvisor', m).value, pledgeRequired: qs('#dPledge', m).value === '1' } }, '저장했습니다.')) reopen();
      } else if (k === 'confirm') {
        if (await act('confirm', { id }, '확정했습니다.')) reopen();
      } else if (k === 'reject') {
        askReject(id, after);
      } else if (k === 'cancel') {
        if (confirm('이 신청을 취소 처리할까요? 상담 시간 배정이 풀립니다.') && await act('cancel', { id }, '취소 처리했습니다.')) reopen();
      } else if (k === 'reopen') {
        if (await act('reopen', { id }, '확정 대기로 되돌렸습니다.')) reopen();
      } else if (k === 'remove') {
        if (confirm('신청 기록을 완전히 삭제할까요? 되돌릴 수 없습니다.') && await act('remove', { id }, '삭제했습니다.')) { closeModal(); after(); }
      }
    });
  }

  // ── 캘린더
  function adminCalendar(el) {
    const t0 = C.today();
    if (!AS.month) AS.month = t0.slice(0, 7);
    const [y, mo] = AS.month.split('-').map(Number);
    const first = new Date(y, mo - 1, 1);
    const start = C.addDays(C.toDateStr(first), -first.getDay());
    const events = {};
    const free = {};
    ADB.slots.forEach((s) => { free[s.date] = (free[s.date] || 0) + Math.max(0, s.capacity - C.slotUsage(ADB, s.id)); });
    ADB.applications.filter((a) => C.isActive(a) && inTerm(a)).forEach((a) => {
      const al = C.alertsFor(ADB, a, t0).some((x) => x.level === 'danger');
      [['advisor', a.advisorSlotId], ['head', a.headSlotId]].forEach(([k, sid]) => {
        const s = slotOf(sid);
        if (s) (events[s.date] = events[s.date] || []).push({ a, k, s, al });
      });
    });
    Object.values(events).forEach((l) => l.sort((x, z) => x.s.start.localeCompare(z.s.start)));
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = C.addDays(start, i);
      const wd = i % 7;
      const evs = events[d] || [];
      cells += '<div class="cal-d ' + (d.slice(0, 7) !== AS.month ? 'other ' : '') + (d === t0 ? 'today ' : '') + (wd === 0 ? 'sun' : wd === 6 ? 'sat' : '') + '" data-day="' + d + '"><div class="cal-num"><span>' + Number(d.slice(8)) + '</span>' + (free[d] && d >= t0 ? '<span class="free">빈자리 ' + free[d] + '</span>' : '') + '</div>' +
        evs.slice(0, 6).map((v) => '<span class="ev ' + v.k + (v.a.status === 'pending' ? ' pending' : '') + (v.a.steps[v.k].done ? ' done' : '') + (v.al ? ' alert' : '') + '" data-open="' + v.a.id + '" title="' + esc(v.s.start + ' ' + v.a.grade + '-' + v.a.classNo + ' ' + v.a.name + ' (' + (v.k === 'advisor' ? '지도교수 ' + v.s.counselor : '학과장') + ')') + '">' + v.s.start + ' ' + esc(v.a.name) + '</span>').join('') +
        (evs.length > 6 ? '<span class="muted small" data-dayall="' + d + '">+' + (evs.length - 6) + '건 더보기</span>' : '') + '</div>';
    }
    // 이번 달 목록
    const monthDays = Object.keys(events).filter((d) => d.slice(0, 7) === AS.month).sort();
    el.innerHTML = `
      <div class="toolbar"><button class="btn sm" id="prevM">◀</button><h1 style="margin:0">${y}년 ${mo}월</h1><button class="btn sm" id="nextM">▶</button><button class="btn sm" id="todayM">오늘</button>${termSelect()}
        <span style="flex:1"></span>
        <div class="legend"><span><i style="background:var(--advisor-soft);border:1px solid var(--advisor)"></i>지도교수 상담</span><span><i style="background:var(--head-soft);border:1px solid var(--head)"></i>학과장 상담</span><span><i style="border:1px dashed #555"></i>미확정</span><span><i style="box-shadow:inset 3px 0 0 var(--danger);background:#eee"></i>긴급 알림</span><span style="text-decoration:line-through">완료</span></div></div>
      <div class="card" style="padding:10px"><div class="cal">${'일월화수목금토'.split('').map((d, i) => '<div class="cal-h ' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + d + '</div>').join('')}${cells}</div></div>
      <div class="card"><div class="card-head"><h2>${mo}월 상담 목록</h2><span class="spacer"></span><button class="btn sm" onclick="window.print()">인쇄</button></div>
        ${monthDays.length ? monthDays.map((d) => '<div class="agenda-day"><h4>' + fmtFull(d) + '</h4>' + events[d].map(agendaRow).join('') + '</div>').join('') : '<div class="empty">이 달에 잡힌 상담이 없습니다.</div>'}</div>`;
    const move = (n) => { const d = new Date(y, mo - 1 + n, 1); AS.month = C.toDateStr(d).slice(0, 7); adminCalendar(el); };
    qs('#prevM', el).onclick = () => move(-1);
    qs('#nextM', el).onclick = () => move(1);
    qs('#todayM', el).onclick = () => { AS.month = t0.slice(0, 7); adminCalendar(el); };
    bindTermSel(el, () => adminCalendar(el));
    el.onclick = (e) => {
      const o = e.target.closest('[data-open]');
      if (o) { openDetail(o.dataset.open, () => adminCalendar(el)); return; }
      const all = e.target.closest('[data-dayall]');
      if (all) { const d = all.dataset.dayall; modal(fmtFull(d) + ' 상담', events[d].map(agendaRow).join('')); qs('#modalRoot').onclick = (ev) => { const x = ev.target.closest('[data-open]'); if (x) openDetail(x.dataset.open, () => adminCalendar(el)); }; }
    };
  }

  // ── 상담 시간 관리
  function adminSlots(el) {
    const S = ADB.settings;
    const t0 = C.today();
    const showPast = AS.showPastSlots;
    const list = ADB.slots.filter((s) => showPast || s.date >= t0).sort((a, b) => (a.date + a.start + a.kind).localeCompare(b.date + b.start + b.kind));
    const byDay = {};
    list.forEach((s) => { (byDay[s.date] = byDay[s.date] || []).push(s); });
    const users = (sid) => ADB.applications.filter((a) => C.isActive(a) && (a.advisorSlotId === sid || a.headSlotId === sid));
    el.innerHTML = `
      <div class="card"><div class="card-head"><h2>상담 가능 시간 만들기</h2></div>
        <form id="slotForm">
          <div class="grid g4" style="margin-bottom:10px">
            <label class="field"><span>상담 종류</span><select name="kind"><option value="advisor">지도교수 상담</option><option value="head">학과장 상담</option></select></label>
            <label class="field" id="counselorField"><span>지도교수</span><select name="counselor">${S.advisors.map((a) => '<option>' + esc(a) + '</option>').join('')}</select></label>
            <label class="field"><span>시작 날짜</span><input type="date" name="from" value="${t0}" required></label>
            <label class="field"><span>끝 날짜</span><input type="date" name="to" value="${C.addDays(t0, 13)}" required></label>
            <label class="field"><span>하루 시작 시각</span><input type="time" name="start" value="10:00" step="300" required></label>
            <label class="field"><span>하루 끝 시각</span><input type="time" name="end" value="16:00" step="300" required></label>
            <label class="field"><span>1회 상담 길이(분)</span><input type="number" name="minutes" value="30" min="5" max="240"></label>
            <label class="field"><span>시간당 인원(정원)</span><input type="number" name="capacity" value="1" min="1" max="50"></label>
            <label class="field"><span>장소 (선택)</span><input name="place" placeholder="예) 연구실 305호"></label>
          </div>
          <div class="checks" style="margin-bottom:12px">
            ${['일', '월', '화', '수', '목', '금', '토'].map((d, i) => '<label class="check"><input type="checkbox" name="wd" value="' + i + '" ' + (i >= 1 && i <= 5 ? 'checked' : '') + '> ' + d + '</label>').join('')}
            <label class="check" style="margin-left:14px"><input type="checkbox" name="skipLunch" checked> 점심시간(12~13시) 제외</label>
          </div>
          <button class="btn primary" type="submit">시간 만들기</button>
          <span class="muted small">이미 같은 시간이 있으면 건너뜁니다.</span>
        </form></div>
      <div class="card"><div class="card-head"><h2>상담 시간 목록</h2><span class="muted small">${list.length}개</span><span class="spacer"></span>
        <label class="check small"><input type="checkbox" id="showPast" ${showPast ? 'checked' : ''}> 지난 시간도 보기</label>
        <button class="btn sm" id="selEmpty">빈 시간 전체 선택</button><button class="btn danger sm" id="delSel">선택 삭제</button></div>
        ${Object.keys(byDay).length ? '<div class="table-wrap"><table><thead><tr><th style="width:28px"><input type="checkbox" id="selAll"></th><th>날짜</th><th>시간</th><th>상담</th><th>장소</th><th>정원</th><th>배정 학생</th></tr></thead><tbody>' +
          Object.keys(byDay).sort().map((d) => byDay[d].map((s, i) => {
            const u = users(s.id);
            return '<tr><td><input type="checkbox" class="slotChk" value="' + s.id + '" data-used="' + u.length + '"></td><td class="nowrap">' + (i === 0 ? '<b>' + fmtFull(d) + '</b>' : '') + '</td><td class="nowrap">' + s.start + '~' + s.end + '</td>' +
              '<td><span class="badge ' + s.kind + '">' + (s.kind === 'advisor' ? '지도교수' : '학과장') + '</span> ' + esc(s.counselor) + '</td><td>' + esc(s.place) + '</td>' +
              '<td class="nowrap"><input type="number" min="1" max="50" value="' + s.capacity + '" data-cap="' + s.id + '" style="width:64px;padding:3px 6px"></td>' +
              '<td>' + (u.length ? u.map((a) => '<a href="#" data-open="' + a.id + '">' + esc(a.grade + '-' + a.classNo + ' ' + a.name) + '</a>' + (a.status === 'pending' ? ' <span class="badge pending">미확정</span>' : '')).join(', ') : '<span class="muted">-</span>') + '</td></tr>';
          }).join('')).join('') + '</tbody></table></div>' : '<div class="empty">아직 만든 상담 시간이 없습니다. 위에서 만들어 주세요.</div>'}
      </div>`;
    const f = qs('#slotForm', el);
    const syncKind = () => { qs('#counselorField', el).style.visibility = f.kind.value === 'head' ? 'hidden' : 'visible'; };
    f.kind.addEventListener('change', syncKind); syncKind();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const spec = { kind: f.kind.value, counselor: f.counselor.value, from: f.from.value, to: f.to.value, start: f.start.value, end: f.end.value, minutes: f.minutes.value, capacity: f.capacity.value, place: f.place.value, skipLunch: f.skipLunch.checked, weekdays: qsa('input[name=wd]:checked', f).map((x) => Number(x.value)) };
      const r = await act('createSlots', spec);
      if (r) { toast(r.made + '개의 상담 시간을 만들었습니다.'); adminSlots(el); }
    });
    qs('#showPast', el).addEventListener('change', (e) => { AS.showPastSlots = e.target.checked; adminSlots(el); });
    const sa = qs('#selAll', el);
    if (sa) sa.addEventListener('change', () => qsa('.slotChk', el).forEach((c) => { c.checked = sa.checked; }));
    qs('#selEmpty', el).addEventListener('click', () => qsa('.slotChk', el).forEach((c) => { c.checked = c.dataset.used === '0'; }));
    qs('#delSel', el).addEventListener('click', async () => {
      const ids = qsa('.slotChk:checked', el).map((c) => c.value);
      if (!ids.length) return toast('삭제할 시간을 선택하세요.', true);
      const used = qsa('.slotChk:checked', el).filter((c) => c.dataset.used !== '0').length;
      let force = false;
      if (used) { if (!confirm('학생이 배정된 시간이 ' + used + '개 있습니다. 삭제하면 해당 학생은 "미배정"이 됩니다. 계속할까요?')) return; force = true; }
      else if (!confirm(ids.length + '개 시간을 삭제할까요?')) return;
      if (await act('deleteSlots', { slotIds: ids, force }, '삭제했습니다.')) adminSlots(el);
    });
    qsa('[data-cap]', el).forEach((inp) => inp.addEventListener('change', async () => { await act('updateSlot', { slotId: inp.dataset.cap, capacity: inp.value }, '정원을 변경했습니다.'); adminSlots(el); }));
    el.onclick = (e) => { const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openDetail(o.dataset.open, () => adminSlots(el)); } };
  }

  // ── 설정
  function adminSettings(el) {
    const S = ADB.settings;
    const periodTypes = Object.entries(C.TYPES).filter(([, t]) => t.period);
    const termCard = (t) => `<form class="card termForm" data-key="${t.key}" style="background:#fbfcfd">
        <div class="card-head"><h3>${C.termLabel(t.key)}</h3><label class="check"><input type="checkbox" name="open" ${t.open ? 'checked' : ''}> 학생 신청 받기</label><span class="spacer"></span>
          <button class="btn sm primary" type="submit">저장</button><button class="btn sm danger" type="button" data-delterm="${t.key}">삭제</button></div>
        <div class="table-wrap"><table><thead><tr><th>유형</th><th>접수 시작</th><th>접수 마감</th><th>메모</th></tr></thead><tbody>
        ${periodTypes.map(([k, ty]) => { const p = t.periods[k] || {}; return '<tr><td class="nowrap">' + esc(ty.label) + '</td><td><input type="date" name="' + k + '.start" value="' + esc(p.start || '') + '"></td><td><input type="date" name="' + k + '.end" value="' + esc(p.end || '') + '"></td><td><input name="' + k + '.note" value="' + esc(p.note || '') + '"></td></tr>'; }).join('')}
        </tbody></table></div><p class="muted small" style="margin:6px 0 0">군입대휴학은 학생이 입력한 입영일(1주일 전~입영일)로 자동 계산됩니다.</p></form>`;
    el.innerHTML = `
      <div class="card"><div class="card-head"><h2>학과 정보</h2></div>
        <form id="setForm">
          <div class="grid g3" style="margin-bottom:12px">
            <label class="field"><span>학과명</span><input name="deptName" value="${esc(S.deptName)}"></label>
            <label class="field"><span>학과장 이름</span><input name="headName" value="${esc(S.headName)}"></label>
            <label class="field"><span>학과사무실 연락처</span><input name="deptPhone" value="${esc(S.deptPhone)}"></label>
          </div>
          <div class="grid g3" style="margin-bottom:12px">
            <label class="field"><span>학과통합 서약서</span><select name="pledgeRequired"><option value="1" ${S.pledgeRequired ? 'selected' : ''}>새 신청은 서약서 대상</option><option value="0" ${!S.pledgeRequired ? 'selected' : ''}>서약서 없음</option></select></label>
            <label class="field"><span>확정 대기 알림 (신청 후 며칠)</span><input type="number" min="0" name="pendingAlertDays" value="${S.pendingAlertDays}"></label>
            <label class="field"><span>마감 임박 알림 (마감 며칠 전)</span><input type="number" min="0" name="deadlineAlertDays" value="${S.deadlineAlertDays}"></label>
          </div>
          <label class="field" style="margin-bottom:12px"><span>서약서 안내 문구</span><input name="pledgeNote" value="${esc(S.pledgeNote)}"></label>
          ${Api.mode === 'local' ? '<label class="field" style="margin-bottom:12px;max-width:300px"><span>관리자 비밀번호 (로컬 모드)</span><input type="password" name="localPassword" placeholder="바꿀 때만 입력"></label>' : '<p class="muted small">서버 모드 관리자 비밀번호는 서버 실행 시 ADMIN_PASSWORD 환경변수로 정합니다.</p>'}
          <button class="btn primary" type="submit">저장</button>
        </form></div>
      <div class="card"><div class="card-head"><h2>지도교수</h2><span class="muted small">이름을 고치면 그 교수의 상담 시간과 학생 신청 내역도 함께 바뀝니다.</span></div>
        <div class="table-wrap"><table style="max-width:640px"><thead><tr><th>이름</th><th>앞으로의 상담 시간</th><th>진행 중 신청</th><th></th></tr></thead><tbody>
        ${S.advisors.map((n) => '<tr><td><input class="advName" data-from="' + esc(n) + '" value="' + esc(n) + '" style="max-width:220px"></td>' +
          '<td>' + ADB.slots.filter((x) => x.kind === 'advisor' && x.counselor === n && x.date >= C.today()).length + '개</td>' +
          '<td>' + ADB.applications.filter((a) => C.isActive(a) && a.advisor === n).length + '건</td>' +
          '<td class="nowrap"><button class="btn sm primary" type="button" data-advsave="' + esc(n) + '">이름 저장</button> <button class="btn sm danger" type="button" data-advdel="' + esc(n) + '">삭제</button></td></tr>').join('')}
        </tbody></table></div>
        <form id="advAdd" class="toolbar" style="margin-top:10px"><input name="name" placeholder="새 지도교수 이름" style="min-width:200px"><button class="btn sm" type="submit">추가</button></form></div>
      <div class="card"><div class="card-head"><h2>학기별 접수기간</h2><span class="muted small">학교 공지(휴학 안내)의 날짜를 입력하면 마감 임박·경과 알림이 동작합니다.</span></div>
        ${ADB.terms.map(termCard).join('')}
        <form id="newTerm" class="toolbar"><b>학기 추가</b><input type="number" name="year" value="${new Date().getFullYear() + 1}" style="width:100px"> 학년도
          <select name="semester"><option value="1">1학기</option><option value="2">2학기</option></select><button class="btn sm" type="submit">추가</button></form></div>
      <div class="card"><div class="card-head"><h2>데이터</h2></div>
        <div class="btn-row">
          <button class="btn" id="exportBtn">전체 백업 내려받기 (JSON)</button>
          <label class="btn">백업 파일 불러오기<input type="file" id="importFile" accept=".json,application/json" hidden></label>
          <button class="btn" id="sampleBtn">샘플 데이터 넣기 (체험용)</button>
        </div>
        <p class="muted small" style="margin-top:8px">${Api.mode === 'server' ? '서버의 data/db.json 에 저장되며, 매일 첫 변경 시 data/backup-날짜.json 으로 자동 백업됩니다.' : '로컬 모드에서는 이 브라우저에만 저장됩니다. 주기적으로 백업을 내려받으세요.'}</p></div>`;

    qs('#setForm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const s = { deptName: f.deptName.value, headName: f.headName.value, deptPhone: f.deptPhone.value, pledgeRequired: f.pledgeRequired.value === '1', pledgeNote: f.pledgeNote.value, pendingAlertDays: f.pendingAlertDays.value, deadlineAlertDays: f.deadlineAlertDays.value };
      if (f.localPassword && f.localPassword.value) s.localPassword = f.localPassword.value;
      if (await act('updateSettings', { settings: s }, '저장했습니다.')) viewAdmin('settings');
    });
    qsa('.termForm', el).forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const t = ADB.terms.find((x) => x.key === f.dataset.key);
      const periods = {};
      periodTypes.forEach(([k]) => { periods[k] = { start: f[k + '.start'].value, end: f[k + '.end'].value, note: f[k + '.note'].value }; });
      if (await act('saveTerm', { term: { year: t.year, semester: t.semester, open: f.open.checked, periods } }, C.termLabel(t.key) + ' 저장했습니다.')) adminSettings(el);
    }));
    el.onclick = async (e) => {
      const sv = e.target.closest('[data-advsave]');
      if (sv) {
        const from = sv.dataset.advsave;
        const inp = qsa('.advName', el).find((x) => x.dataset.from === from);
        const r = await act('renameAdvisor', { from, to: inp.value });
        if (r) { toast(r.changed === 0 && inp.value.trim() === from ? '바뀐 내용이 없습니다.' : '지도교수 이름을 바꿨습니다.'); adminSettings(el); }
        return;
      }
      const dv = e.target.closest('[data-advdel]');
      if (dv) {
        if (confirm(dv.dataset.advdel + ' 교수를 목록에서 삭제할까요?') && await act('removeAdvisor', { name: dv.dataset.advdel }, '삭제했습니다.')) adminSettings(el);
        return;
      }
      const d = e.target.closest('[data-delterm]');
      if (d && confirm(C.termLabel(d.dataset.delterm) + '을(를) 삭제할까요?') && await act('deleteTerm', { key: d.dataset.delterm }, '삭제했습니다.')) adminSettings(el);
    };
    qs('#advAdd', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await act('addAdvisor', { name: e.target.name.value }, '지도교수를 추가했습니다.')) adminSettings(el);
    });
    qs('#newTerm', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await act('saveTerm', { term: { year: e.target.year.value, semester: e.target.semester.value, open: false, periods: {} } }, '학기를 추가했습니다.')) adminSettings(el);
    });
    qs('#exportBtn', el).addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(ADB, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = '휴학자퇴상담_백업_' + C.today() + '.json';
      link.click();
    });
    qs('#importFile', el).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!confirm('현재 데이터를 모두 백업 파일 내용으로 바꿉니다. 계속할까요?')) return;
      try {
        const data = JSON.parse(await file.text());
        if (await act('importDb', { data }, '불러왔습니다.')) viewAdmin('settings');
      } catch (err) { toast('파일을 읽을 수 없습니다: ' + err.message, true); }
    });
    qs('#sampleBtn', el).addEventListener('click', async () => {
      if (!confirm('지도교수/학과장 상담 시간과 샘플 학생 7명을 추가합니다. 실제 운영 전에는 사용하지 마세요. 계속할까요?')) return;
      if (await act('loadSample', {}, '샘플 데이터를 넣었습니다.')) location.hash = '#/admin/dashboard';
    });
  }

  // ───────────────────────── 시작 ─────────────────────────
  Api.init().then(route);
})();
