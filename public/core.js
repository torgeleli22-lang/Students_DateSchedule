/*
 * 휴학·자퇴 상담 일정 관리 — 공통 로직
 * 브라우저(로컬 모드)와 Node 서버(server.js)가 같은 코드를 사용합니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ───────────────────────── 신청 유형 ─────────────────────────
  // 학과 메뉴얼(2026학년도 2학기 휴학 안내) 기준
  const TYPES = {
    leave_unregistered: {
      label: '미등록 일반휴학',
      short: '미등록휴학',
      form: '미등록휴학원',
      period: true,
      docs: ['미등록휴학원(학과 출력)', '신분증 실물 1개(사본은 휴학원 뒷장에 첨부)'],
      notes: [
        '미등록휴학은 접수기간(3일) 중에만 접수되며, 기간이 지나면 등록금을 납부해야만 휴학할 수 있습니다.',
        '교내장학금을 감면받고 미등록휴학을 하면 받은 교내장학금은 없어집니다.',
      ],
    },
    leave_registered: {
      label: '등록 후 일반휴학',
      short: '등록후휴학',
      form: '일반휴학원',
      period: true,
      docs: ['일반휴학원(학과 출력)', '신분증 실물 1개(사본은 휴학원 뒷장에 첨부)'],
      notes: [
        '등록금 납부 다음 날부터 학과에 휴학계획서를 요청할 수 있습니다.',
        '최초 휴학신청일에 따라 자퇴 시 반환금액이 달라지므로 학기 개시 전일 이전에 휴학하는 것이 유리합니다.',
      ],
    },
    leave_military: {
      label: '군입대휴학',
      short: '군휴학',
      form: '군입대휴학원',
      period: false,
      enlist: true,
      docs: ['입영통지서', '군입대휴학원(학과 출력)', '신분증 실물 1개(사본은 휴학원 뒷장에 첨부)'],
      notes: ['접수기간: 입영일 기준 1주일 전부터 입영일까지'],
    },
    leave_extend: {
      label: '휴학기간 연장',
      short: '휴학연장',
      form: '일반휴학기간연장원',
      period: true,
      docs: ['휴학기간연장원(학과 출력)', '신분증 실물 1개', '군휴학 이후 연장 시 전역증 또는 병적증명서'],
      notes: [
        '휴학연장 예정자는 등록금을 납부하면 안 됩니다.',
        '현재 일반휴학 2회를 사용 중인 학생은 일반휴학 연장이 불가합니다(전공심화 1년제는 1회).',
      ],
    },
    withdraw: {
      label: '자퇴',
      short: '자퇴',
      form: '자퇴원',
      period: true,
      docs: ['자퇴원(학과 출력)', '신분증 실물 1개'],
      notes: ['자퇴의 세부 절차와 등록금 반환은 학생서비스팀(031-740-1243~5, 1134)에서 최종 확인하세요.'],
    },
  };

  const KINDS = { advisor: '지도교수 상담', head: '학과장 상담' };

  const STATUS = {
    pending: '확정 대기',
    confirmed: '확정',
    rejected: '반려',
    cancelled: '취소',
  };

  const STEP_KEYS = ['advisor', 'head', 'pledge', 'guided'];
  const STEP_LABELS = {
    advisor: '지도교수 상담',
    head: '학과장 상담',
    pledge: '서약서 작성',
    guided: '이후 동선 안내',
  };

  const COMMON_GUIDE = {
    office: '미래창의관 2층 220호 학생서비스팀',
    hours: '오전 09:15~11:30 / 오후 13:15~16:00 (점심시간 12:00~13:00 접수 불가)',
    after: '접수 다음 날부터 종합정보시스템 > 학적 > 학적변동에서 처리 결과 확인',
    extra: [
      '도서 미납자는 도서관 승인이 필요합니다.',
      '신구희망장학금을 받은 학생은 받은 학기 및 그다음 학기에 일반휴학하면 장학금 반납 대상입니다.',
      '휴학은 재학 중 통산 2회(2년)를 초과할 수 없습니다(1년 단위 진행).',
      '졸업유보생이 학기가 맞지 않아 휴학할 경우 휴학원 지도교수/학과장 의견란에 ‘학기상치에 따른 휴학’ 기재 필수.',
    ],
    contacts: [
      ['학생서비스팀', '031-740-1243~5, 1134'],
      ['학사운영팀', '031-740-1229'],
      ['등록관련(총무팀)', '031-740-1216~1217'],
      ['도서관', '031-740-1254~5'],
    ],
  };

  // ───────────────────────── 날짜 유틸 ─────────────────────────
  function pad(n) { return String(n).padStart(2, '0'); }
  function toDateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); }
  function diffDays(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); } // b - a
  function today() { return toDateStr(new Date()); }
  function nowIso() { return new Date().toISOString(); }
  function weekday(s) { return '일월화수목금토'[parseDate(s).getDay()]; }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function isTime(s) { return typeof s === 'string' && /^\d{2}:\d{2}$/.test(s); }
  function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
  function fromMin(n) { return pad(Math.floor(n / 60)) + ':' + pad(n % 60); }

  function uid(prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  class UserError extends Error {}
  function fail(msg) { throw new UserError(msg); }
  function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }

  // ───────────────────────── DB ─────────────────────────
  function emptyDb() {
    return {
      version: 1,
      seq: 0,
      settings: {
        deptName: '컴퓨터소프트웨어과',
        headName: '학과장',
        advisors: ['지도교수A', '지도교수B'],
        pledgeRequired: true,
        pledgeNote: '학과 통합에 따른 서약서를 학과사무실에서 작성합니다.',
        deptPhone: '031-740-1(학과번호 3자리)',
        localPassword: '1234',
        pendingAlertDays: 2,
        deadlineAlertDays: 3,
      },
      terms: [
        {
          key: '2026-2', year: 2026, semester: 2, open: false,
          periods: {
            leave_unregistered: { start: '2026-08-12', end: '2026-08-14', note: '졸업유보생은 8/14(금)만 가능' },
            leave_registered: { start: '', end: '', note: '등록 후 학기 내. 학기 개시 전일(2026-09-01) 이전이 유리' },
            leave_extend: { start: '2026-08-18', end: '2026-08-21', note: '' },
            withdraw: { start: '', end: '', note: '' },
          },
        },
        {
          key: '2027-1', year: 2027, semester: 1, open: true,
          periods: {
            leave_unregistered: { start: '', end: '', note: '학교 공지 후 입력' },
            leave_registered: { start: '', end: '', note: '' },
            leave_extend: { start: '', end: '', note: '' },
            withdraw: { start: '', end: '', note: '' },
          },
        },
      ],
      slots: [],
      applications: [],
    };
  }

  function migrate(db) {
    const base = emptyDb();
    if (!db || typeof db !== 'object') return base;
    db.settings = Object.assign({}, base.settings, db.settings || {});
    db.terms = Array.isArray(db.terms) ? db.terms : base.terms;
    db.slots = Array.isArray(db.slots) ? db.slots : [];
    db.applications = Array.isArray(db.applications) ? db.applications : [];
    db.seq = db.seq || db.applications.length;
    return db;
  }

  function termLabel(key) {
    const [y, s] = String(key).split('-');
    return y + '학년도 ' + s + '학기';
  }
  function findTerm(db, key) { return db.terms.find((t) => t.key === key); }
  function findSlot(db, id) { return id ? db.slots.find((s) => s.id === id) : null; }
  function findApp(db, id) {
    const a = db.applications.find((x) => x.id === id);
    if (!a) fail('신청 내역을 찾을 수 없습니다.');
    return a;
  }

  function isActive(app) { return app.status === 'pending' || app.status === 'confirmed'; }

  function slotUsage(db, slotId, exceptAppId) {
    return db.applications.filter(
      (a) => isActive(a) && a.id !== exceptAppId && (a.advisorSlotId === slotId || a.headSlotId === slotId)
    ).length;
  }

  // 해당 신청의 접수 마감일(학생서비스팀 제출 마감)
  function deadlineOf(db, app) {
    const t = TYPES[app.type];
    if (!t) return null;
    if (t.enlist) {
      if (!isDate(app.enlistDate)) return null;
      return { start: addDays(app.enlistDate, -7), end: app.enlistDate, note: '입영일 1주일 전 ~ 입영일' };
    }
    const term = findTerm(db, app.termKey);
    const p = term && term.periods && term.periods[app.type];
    if (!p || !isDate(p.end)) return null;
    return { start: p.start, end: p.end, note: p.note };
  }

  // 진행 단계
  function stageOf(app) {
    if (app.status === 'rejected') return { key: 'rejected', label: '반려', order: 9 };
    if (app.status === 'cancelled') return { key: 'cancelled', label: '취소', order: 10 };
    if (app.status === 'pending') return { key: 'pending', label: '확정 대기', order: 0 };
    const s = app.steps || {};
    if (!s.advisor || !s.advisor.done) return { key: 'advisor', label: '지도교수 상담 단계', order: 1 };
    if (!s.head || !s.head.done) return { key: 'head', label: '학과장 상담 단계', order: 2 };
    if (app.pledgeRequired && (!s.pledge || !s.pledge.done)) return { key: 'pledge', label: '서약서 작성 단계', order: 3 };
    if (!s.guided || !s.guided.done) return { key: 'guided', label: '동선 안내 단계', order: 4 };
    return { key: 'done', label: '학과 절차 완료', order: 5 };
  }

  // ───────────────────────── 학생 기능 ─────────────────────────
  function publicInfo(db) {
    const s = db.settings;
    return {
      settings: {
        deptName: s.deptName, headName: s.headName, advisors: s.advisors,
        pledgeRequired: s.pledgeRequired, pledgeNote: s.pledgeNote, deptPhone: s.deptPhone,
      },
      terms: db.terms.map((t) => ({ key: t.key, year: t.year, semester: t.semester, open: !!t.open, periods: t.periods })),
      slots: db.slots
        .filter((sl) => sl.date >= today())
        .map((sl) => ({
          id: sl.id, date: sl.date, start: sl.start, end: sl.end, kind: sl.kind,
          counselor: sl.counselor, capacity: sl.capacity, place: sl.place || '',
          remaining: Math.max(0, sl.capacity - slotUsage(db, sl.id)),
        }))
        .sort(slotSort),
    };
  }

  function slotSort(a, b) { return (a.date + a.start).localeCompare(b.date + b.start); }

  function checkSlot(db, slotId, kind, appId, advisorName) {
    if (!slotId) return null;
    const sl = findSlot(db, slotId);
    if (!sl) fail('선택한 상담 시간이 더 이상 없습니다. 다시 선택해 주세요.');
    if (sl.kind !== kind) fail('상담 종류가 맞지 않는 시간입니다.');
    if (kind === 'advisor' && advisorName && sl.counselor !== advisorName)
      fail('선택한 지도교수의 상담 시간이 아닙니다.');
    if (slotUsage(db, slotId, appId) >= sl.capacity) fail(sl.date + ' ' + sl.start + ' 상담 시간은 정원이 찼습니다.');
    return sl;
  }

  function createApplication(db, input) {
    const a = {
      studentNo: str(input.studentNo, 20),
      name: str(input.name, 30),
      grade: str(input.grade, 2),
      classNo: str(input.classNo, 10),
      phone: str(input.phone, 20),
      type: str(input.type, 30),
      termKey: str(input.termKey, 10),
      advisor: str(input.advisor, 30),
      enlistDate: str(input.enlistDate, 10),
      leaveCount: Number(input.leaveCount) || 0,
      checks: {
        hopeScholarship: !!(input.checks && input.checks.hopeScholarship),
        campusScholarship: !!(input.checks && input.checks.campusScholarship),
        libraryOverdue: !!(input.checks && input.checks.libraryOverdue),
        graduationDeferred: !!(input.checks && input.checks.graduationDeferred),
      },
      reason: str(input.reason, 500),
      advisorSlotId: str(input.advisorSlotId, 40),
      headSlotId: str(input.headSlotId, 40),
    };
    if (!/^\d{4,12}$/.test(a.studentNo)) fail('학번을 숫자로 정확히 입력해 주세요.');
    if (!a.name) fail('이름을 입력해 주세요.');
    if (!a.grade) fail('학년을 선택해 주세요.');
    if (!a.classNo) fail('반을 입력해 주세요.');
    if (!/^[0-9\-\s]{9,15}$/.test(a.phone)) fail('연락처를 정확히 입력해 주세요.');
    if (!TYPES[a.type]) fail('신청 유형을 선택해 주세요.');
    const term = findTerm(db, a.termKey);
    if (!term) fail('대상 학기를 선택해 주세요.');
    if (!term.open) fail(termLabel(term.key) + '는 현재 신청을 받지 않습니다.');
    if (!a.advisor) fail('지도교수를 선택해 주세요.');
    if (TYPES[a.type].enlist && !isDate(a.enlistDate)) fail('입영일을 입력해 주세요.');
    if (!a.advisorSlotId) fail('지도교수 상담 희망 시간을 선택해 주세요.');
    if (!a.headSlotId) fail('학과장 상담 희망 시간을 선택해 주세요.');
    const s1 = checkSlot(db, a.advisorSlotId, 'advisor', null, a.advisor);
    const s2 = checkSlot(db, a.headSlotId, 'head', null);
    if ((s1 && s1.date < today()) || (s2 && s2.date < today())) fail('지난 날짜의 상담 시간은 선택할 수 없습니다.');
    if (s1 && s2 && slotSort(s2, s1) < 0) fail('학과장 상담은 지도교수 상담 이후 시간으로 선택해 주세요.');
    const dup = db.applications.find(
      (x) => isActive(x) && x.studentNo === a.studentNo && x.termKey === a.termKey && x.type === a.type
    );
    if (dup) fail('이미 같은 학기·유형으로 진행 중인 신청이 있습니다. (신청번호 ' + dup.code + ')');

    db.seq += 1;
    const t = nowIso();
    Object.assign(a, {
      id: uid('a'),
      code: 'R' + String(db.seq).padStart(4, '0'),
      createdAt: t,
      updatedAt: t,
      status: 'pending',
      rejectReason: '',
      adminMemo: '',
      pledgeRequired: !!db.settings.pledgeRequired,
      steps: { advisor: { done: false }, head: { done: false }, pledge: { done: false }, guided: { done: false } },
      log: [{ at: t, text: '학생 신청 등록' }],
    });
    db.applications.push(a);
    return studentView(db, a);
  }

  function studentView(db, a) {
    const view = JSON.parse(JSON.stringify(a));
    delete view.adminMemo;
    delete view.log;
    view.advisorSlot = findSlot(db, a.advisorSlotId) || null;
    view.headSlot = findSlot(db, a.headSlotId) || null;
    view.stage = stageOf(a);
    view.deadline = deadlineOf(db, a);
    return view;
  }

  function lookup(db, studentNo, name) {
    studentNo = str(studentNo, 20);
    name = str(name, 30);
    if (!studentNo || !name) fail('학번과 이름을 입력해 주세요.');
    return db.applications
      .filter((a) => a.studentNo === studentNo && a.name === name)
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      .map((a) => studentView(db, a));
  }

  function studentCancel(db, id, studentNo, name) {
    const a = findApp(db, id);
    if (a.studentNo !== str(studentNo, 20) || a.name !== str(name, 30)) fail('본인 신청만 취소할 수 있습니다.');
    if (!isActive(a)) fail('이미 종료된 신청입니다.');
    if (a.steps.advisor.done) fail('상담이 이미 진행되어 학과사무실을 통해서만 취소할 수 있습니다.');
    a.status = 'cancelled';
    touch(a, '학생이 신청 취소');
    return studentView(db, a);
  }

  function touch(a, text) {
    a.updatedAt = nowIso();
    a.log = a.log || [];
    a.log.push({ at: a.updatedAt, text });
  }

  // ───────────────────────── 관리자 기능 ─────────────────────────
  const adminActions = {
    confirm(db, { id, memo }) {
      const a = findApp(db, id);
      if (a.status !== 'pending') fail('확정 대기 상태에서만 확정할 수 있습니다.');
      if (!a.advisorSlotId || !a.headSlotId) fail('지도교수·학과장 상담 시간을 모두 배정한 뒤 확정하세요.');
      a.status = 'confirmed';
      if (memo) a.adminMemo = str(memo, 1000);
      touch(a, '일정 확정');
    },
    reject(db, { id, reason }) {
      const a = findApp(db, id);
      if (!isActive(a)) fail('진행 중인 신청만 반려할 수 있습니다.');
      a.status = 'rejected';
      a.rejectReason = str(reason, 500) || '사유 미기재';
      touch(a, '반려: ' + a.rejectReason);
    },
    reopen(db, { id }) {
      const a = findApp(db, id);
      if (isActive(a)) fail('이미 진행 중인 신청입니다.');
      for (const sid of [a.advisorSlotId, a.headSlotId]) {
        const sl = findSlot(db, sid);
        if (sl && slotUsage(db, sid, a.id) >= sl.capacity) {
          if (sid === a.advisorSlotId) a.advisorSlotId = ''; else a.headSlotId = '';
        }
      }
      a.status = 'pending';
      a.rejectReason = '';
      touch(a, '확정 대기로 되돌림');
    },
    cancel(db, { id }) {
      const a = findApp(db, id);
      a.status = 'cancelled';
      touch(a, '관리자 취소');
    },
    remove(db, { id }) {
      findApp(db, id);
      db.applications = db.applications.filter((x) => x.id !== id);
    },
    assignSlot(db, { id, kind, slotId }) {
      const a = findApp(db, id);
      if (!KINDS[kind]) fail('잘못된 상담 종류');
      const key = kind === 'advisor' ? 'advisorSlotId' : 'headSlotId';
      if (slotId) checkSlot(db, slotId, kind, a.id, null);
      a[key] = slotId || '';
      const sl = findSlot(db, slotId);
      touch(a, KINDS[kind] + ' 시간 변경 → ' + (sl ? sl.date + ' ' + sl.start + ' (' + sl.counselor + ')' : '미배정'));
    },
    setStep(db, { id, step, done }) {
      const a = findApp(db, id);
      if (!STEP_LABELS[step]) fail('잘못된 단계');
      if (a.status !== 'confirmed' && done) fail('확정된 신청만 진행 단계를 체크할 수 있습니다.');
      a.steps[step] = { done: !!done, at: done ? nowIso() : '' };
      touch(a, STEP_LABELS[step] + (done ? ' 완료' : ' 완료 취소'));
    },
    update(db, { id, patch }) {
      const a = findApp(db, id);
      const p = patch || {};
      if ('adminMemo' in p) a.adminMemo = str(p.adminMemo, 1000);
      if ('pledgeRequired' in p) a.pledgeRequired = !!p.pledgeRequired;
      if ('advisor' in p) a.advisor = str(p.advisor, 30);
      if ('enlistDate' in p) a.enlistDate = str(p.enlistDate, 10);
      if ('phone' in p) a.phone = str(p.phone, 20);
      if ('grade' in p) a.grade = str(p.grade, 2);
      if ('classNo' in p) a.classNo = str(p.classNo, 10);
      touch(a, '정보 수정');
    },
    createSlots(db, spec) {
      const kind = spec.kind;
      if (!KINDS[kind]) fail('상담 종류를 선택하세요.');
      const counselor = kind === 'head' ? db.settings.headName : str(spec.counselor, 30);
      if (!counselor) fail('지도교수를 선택하세요.');
      if (!isDate(spec.from) || !isDate(spec.to) || spec.from > spec.to) fail('날짜 범위를 확인하세요.');
      if (!isTime(spec.start) || !isTime(spec.end) || spec.start >= spec.end) fail('시간 범위를 확인하세요.');
      const len = Number(spec.minutes) || 30;
      if (len < 5 || len > 240) fail('상담 길이는 5~240분입니다.');
      const cap = Math.max(1, Math.min(50, Number(spec.capacity) || 1));
      const days = Array.isArray(spec.weekdays) && spec.weekdays.length ? spec.weekdays.map(Number) : [1, 2, 3, 4, 5];
      const skipLunch = spec.skipLunch !== false;
      if (diffDays(spec.from, spec.to) > 120) fail('한 번에 최대 120일까지 생성할 수 있습니다.');
      let made = 0;
      for (let d = spec.from; d <= spec.to; d = addDays(d, 1)) {
        if (!days.includes(parseDate(d).getDay())) continue;
        for (let m = toMin(spec.start); m + len <= toMin(spec.end); m += len) {
          const st = fromMin(m), en = fromMin(m + len);
          if (skipLunch && st < '13:00' && en > '12:00') continue;
          const exists = db.slots.some((s) => s.date === d && s.start === st && s.kind === kind && s.counselor === counselor);
          if (exists) continue;
          db.slots.push({ id: uid('s'), date: d, start: st, end: en, kind, counselor, capacity: cap, place: str(spec.place, 60) });
          made++;
        }
      }
      if (!made) fail('생성된 시간이 없습니다. (이미 있거나 조건에 맞는 시간이 없음)');
      return { made };
    },
    updateSlot(db, { slotId, capacity, place }) {
      const sl = findSlot(db, slotId);
      if (!sl) fail('상담 시간을 찾을 수 없습니다.');
      if (capacity != null) {
        const c = Math.max(1, Math.min(50, Number(capacity) || 1));
        if (c < slotUsage(db, slotId)) fail('이미 배정된 인원보다 적게 줄일 수 없습니다.');
        sl.capacity = c;
      }
      if (place != null) sl.place = str(place, 60);
    },
    deleteSlots(db, { slotIds, force }) {
      const ids = new Set(slotIds || []);
      const used = db.applications.filter((a) => isActive(a) && (ids.has(a.advisorSlotId) || ids.has(a.headSlotId)));
      if (used.length && !force) fail('배정된 학생이 있는 시간이 ' + used.length + '건 포함되어 있습니다. 먼저 학생 일정을 옮기세요.');
      db.slots = db.slots.filter((s) => !ids.has(s.id));
      for (const a of used) {
        if (ids.has(a.advisorSlotId)) a.advisorSlotId = '';
        if (ids.has(a.headSlotId)) a.headSlotId = '';
        touch(a, '상담 시간 삭제로 배정 해제');
      }
    },
    updateSettings(db, { settings }) {
      const s = settings || {};
      const cur = db.settings;
      if ('deptName' in s) cur.deptName = str(s.deptName, 50);
      if ('headName' in s) {
        const nv = str(s.headName, 30) || '학과장';
        db.slots.forEach((sl) => { if (sl.kind === 'head' && sl.counselor === cur.headName) sl.counselor = nv; });
        cur.headName = nv;
      }
      if ('advisors' in s) {
        const list = (Array.isArray(s.advisors) ? s.advisors : String(s.advisors).split(/[,\n]/))
          .map((x) => str(x, 30)).filter(Boolean);
        if (!list.length) fail('지도교수를 한 명 이상 입력하세요.');
        cur.advisors = Array.from(new Set(list));
      }
      if ('pledgeRequired' in s) cur.pledgeRequired = !!s.pledgeRequired;
      if ('pledgeNote' in s) cur.pledgeNote = str(s.pledgeNote, 300);
      if ('deptPhone' in s) cur.deptPhone = str(s.deptPhone, 40);
      if ('localPassword' in s && str(s.localPassword)) cur.localPassword = str(s.localPassword, 50);
      if ('pendingAlertDays' in s) cur.pendingAlertDays = Math.max(0, Number(s.pendingAlertDays) || 0);
      if ('deadlineAlertDays' in s) cur.deadlineAlertDays = Math.max(0, Number(s.deadlineAlertDays) || 0);
    },
    addAdvisor(db, { name }) {
      const n = str(name, 30);
      if (!n) fail('지도교수 이름을 입력하세요.');
      if (db.settings.advisors.includes(n)) fail('이미 있는 이름입니다.');
      db.settings.advisors.push(n);
    },
    // 이름을 바꾸면 그 교수의 상담 시간과 학생 신청 내역도 함께 새 이름으로 바뀝니다.
    renameAdvisor(db, { from, to }) {
      const f = str(from, 30), t = str(to, 30);
      const list = db.settings.advisors;
      const i = list.indexOf(f);
      if (i < 0) fail('지도교수를 찾을 수 없습니다.');
      if (!t) fail('새 이름을 입력하세요.');
      if (t === f) return { changed: 0 };
      if (list.includes(t)) fail('이미 있는 이름입니다. 다른 이름을 입력하세요.');
      list[i] = t;
      let changed = 0;
      db.slots.forEach((s) => { if (s.kind === 'advisor' && s.counselor === f) { s.counselor = t; changed++; } });
      db.applications.forEach((a) => { if (a.advisor === f) { a.advisor = t; touch(a, '지도교수 이름 변경: ' + f + ' → ' + t); } });
      return { changed };
    },
    removeAdvisor(db, { name }) {
      const n = str(name, 30);
      const list = db.settings.advisors;
      if (!list.includes(n)) fail('지도교수를 찾을 수 없습니다.');
      if (list.length <= 1) fail('지도교수는 최소 한 명 있어야 합니다.');
      const active = db.applications.filter((a) => isActive(a) && a.advisor === n).length;
      if (active) fail('‘' + n + '’에게 진행 중인 신청이 ' + active + '건 있습니다. 먼저 다른 교수로 옮기거나 처리하세요.');
      const future = db.slots.filter((s) => s.kind === 'advisor' && s.counselor === n && s.date >= today()).length;
      if (future) fail('‘' + n + '’의 앞으로의 상담 시간이 ' + future + '개 있습니다. [상담 시간]에서 먼저 삭제하세요.');
      db.settings.advisors = list.filter((x) => x !== n);
    },
    saveTerm(db, { term }) {
      const y = Number(term.year), s = Number(term.semester);
      if (!(y >= 2000 && y <= 2100) || ![1, 2].includes(s)) fail('학년도/학기를 확인하세요.');
      const key = y + '-' + s;
      let t = findTerm(db, key);
      if (!t) { t = { key, year: y, semester: s, open: false, periods: {} }; db.terms.push(t); }
      t.open = !!term.open;
      const periods = term.periods || {};
      for (const k of Object.keys(TYPES)) {
        if (!TYPES[k].period) continue;
        const p = periods[k] || {};
        const start = isDate(p.start) ? p.start : '';
        const end = isDate(p.end) ? p.end : '';
        if (start && end && start > end) fail(TYPES[k].label + ' 접수기간의 시작일이 종료일보다 늦습니다.');
        t.periods[k] = { start, end, note: str(p.note, 200) };
      }
      db.terms.sort((a, b) => a.key.localeCompare(b.key));
    },
    deleteTerm(db, { key }) {
      if (db.applications.some((a) => a.termKey === key)) fail('이 학기로 접수된 신청이 있어 삭제할 수 없습니다. 대신 신청을 닫아두세요.');
      db.terms = db.terms.filter((t) => t.key !== key);
    },
    importDb(db, { data }) {
      const next = migrate(JSON.parse(JSON.stringify(data)));
      Object.keys(db).forEach((k) => delete db[k]);
      Object.assign(db, next);
    },
    loadSample(db) {
      const advisors = db.settings.advisors;
      const t0 = today();
      let d = addDays(t0, 1);
      const days = [];
      while (days.length < 8) { const wd = parseDate(d).getDay(); if (wd >= 1 && wd <= 5) days.push(d); d = addDays(d, 1); }
      advisors.forEach((name, i) => {
        adminActions.createSlots(db, { kind: 'advisor', counselor: name, from: days[0], to: days[7], start: i % 2 ? '13:30' : '10:00', end: i % 2 ? '15:30' : '12:00', minutes: 30, capacity: 1, place: name + ' 연구실' });
      });
      adminActions.createSlots(db, { kind: 'head', from: days[0], to: days[7], start: '14:00', end: '17:00', minutes: 30, capacity: 2, place: '학과장실' });
      const open = db.terms.find((t) => t.open) || db.terms[db.terms.length - 1];
      const people = [
        ['20250101', '김하늘', '1', 'A', 'leave_unregistered'], ['20250117', '이서준', '1', 'B', 'leave_military'],
        ['20240203', '박지민', '2', 'A', 'leave_registered'], ['20240244', '최유나', '2', 'B', 'withdraw'],
        ['20250155', '정민호', '1', 'A', 'leave_extend'], ['20240219', '한소희', '2', 'A', 'leave_unregistered'],
        ['20250162', '오태양', '1', 'B', 'leave_military'],
      ];
      const pub = () => publicInfo(db).slots;
      people.forEach((p, i) => {
        const adv = advisors[i % advisors.length];
        const avail = pub();
        const s1 = avail.find((s) => s.kind === 'advisor' && s.counselor === adv && s.remaining > 0 && s.date >= days[Math.min(i, 6)]);
        const s2 = s1 && avail.find((s) => s.kind === 'head' && s.remaining > 0 && (s.date + s.start) > (s1.date + s1.start));
        if (!s1 || !s2) return;
        const ex = db.applications.find((x) => x.studentNo === p[0] && isActive(x));
        if (ex) return;
        const v = createApplication(db, {
          studentNo: p[0], name: p[1], grade: p[2], classNo: p[3], phone: '010-0000-' + String(1000 + i), type: p[4],
          termKey: open.key, advisor: adv, enlistDate: p[4] === 'leave_military' ? addDays(t0, 20 + i) : '',
          leaveCount: i === 4 ? 1 : 0, reason: '(샘플) 개인 사정', advisorSlotId: s1.id, headSlotId: s2.id,
          checks: { campusScholarship: i === 0 },
        });
        const a = findApp(db, v.id);
        if (i % 3 !== 0) adminActions.confirm(db, { id: a.id });
        if (i === 2 || i === 5) { adminActions.setStep(db, { id: a.id, step: 'advisor', done: true }); adminActions.setStep(db, { id: a.id, step: 'head', done: true }); }
        if (i === 5) { adminActions.setStep(db, { id: a.id, step: 'pledge', done: true }); adminActions.setStep(db, { id: a.id, step: 'guided', done: true }); }
        a.createdAt = new Date(Date.now() - i * 86400000).toISOString();
      });
    },
  };

  function runAdmin(db, action, args) {
    const fn = adminActions[action];
    if (!fn || !Object.prototype.hasOwnProperty.call(adminActions, action)) fail('알 수 없는 작업: ' + action);
    return fn(db, args || {}) || { ok: true };
  }

  // ───────────────────────── 누락 방지 알림 ─────────────────────────
  function alertsFor(db, a, t0) {
    t0 = t0 || today();
    const out = [];
    if (!isActive(a)) return out;
    const S = db.settings;
    const s1 = findSlot(db, a.advisorSlotId);
    const s2 = findSlot(db, a.headSlotId);
    const st = a.steps;
    const add = (level, text) => out.push({ level, text });

    if (a.status === 'pending') {
      const age = diffDays(a.createdAt.slice(0, 10), t0);
      if (age >= S.pendingAlertDays) add('warn', '신청 후 ' + age + '일째 확정 대기');
      const near = [s1, s2].filter(Boolean).map((s) => s.date).sort()[0];
      if (near && diffDays(t0, near) <= 1) add('danger', '상담일(' + near + ')이 임박했는데 아직 미확정');
    }
    if (!s1 && !st.advisor.done) add('danger', '지도교수 상담 시간 미배정');
    if (!s2 && !st.head.done) add('danger', '학과장 상담 시간 미배정');
    if (a.status === 'confirmed') {
      if (s1 && !st.advisor.done && s1.date < t0) add('danger', '지도교수 상담일(' + s1.date + ') 지남 — 완료 체크 누락 또는 불참');
      if (s2 && !st.head.done && s2.date < t0) add('danger', '학과장 상담일(' + s2.date + ') 지남 — 완료 체크 누락 또는 불참');
      if (st.advisor.done && st.head.done && a.pledgeRequired && !st.pledge.done) add('warn', '상담 완료, 서약서 미작성');
      if (st.advisor.done && st.head.done && (!a.pledgeRequired || st.pledge.done) && !st.guided.done) add('warn', '학과 절차 끝 — 학생서비스팀 동선 안내 필요');
    }
    if (s1 && s2 && slotSort(s2, s1) < 0) add('info', '학과장 상담이 지도교수 상담보다 앞서 있음');

    const done = stageOf(a).key === 'done';
    const dl = deadlineOf(db, a);
    if (dl && !done) {
      const left = diffDays(t0, dl.end);
      if (left < 0) add('danger', '접수 마감(' + dl.end + ') 경과');
      else if (left <= S.deadlineAlertDays) add('danger', '접수 마감 D-' + left + ' (' + dl.end + ')');
      const last = [s1, s2].filter(Boolean).map((s) => s.date).sort().pop();
      if (last && last > dl.end) add('danger', '상담일(' + last + ')이 접수 마감(' + dl.end + ') 이후');
    }
    if (TYPES[a.type] && TYPES[a.type].enlist && !isDate(a.enlistDate)) add('warn', '입영일 미입력');
    if ((a.type === 'leave_unregistered' || a.type === 'leave_registered' || a.type === 'leave_extend') && a.leaveCount >= 2)
      add('danger', '일반휴학 ' + a.leaveCount + '회 사용 — 추가 휴학/연장 불가 가능성');
    if (a.type === 'leave_unregistered' && a.checks.campusScholarship) add('info', '교내장학금 감면자 — 미등록휴학 시 장학금 소멸 안내');
    if (a.checks.hopeScholarship && a.type !== 'withdraw' && a.type !== 'leave_military') add('info', '신구희망장학금 수혜 — 반납 대상 여부 안내');
    if (a.checks.libraryOverdue) add('info', '도서 미납 — 도서관 승인 필요');
    if (a.checks.graduationDeferred) add('info', '졸업유보생 — 의견란 ‘학기상치에 따른 휴학’ 기재');
    return out;
  }

  function dashboard(db, t0) {
    t0 = t0 || today();
    const rows = db.applications.map((a) => ({ id: a.id, stage: stageOf(a), alerts: alertsFor(db, a, t0) }));
    const counts = {};
    rows.forEach((r) => { counts[r.stage.key] = (counts[r.stage.key] || 0) + 1; });
    const termsNoPeriod = db.terms.filter((t) => t.open && Object.keys(TYPES).some((k) => TYPES[k].period && k !== 'withdraw' && !(t.periods[k] && isDate(t.periods[k].end))));
    return { rows, counts, termsNoPeriod: termsNoPeriod.map((t) => t.key) };
  }

  return {
    TYPES, KINDS, STATUS, STEP_KEYS, STEP_LABELS, COMMON_GUIDE,
    UserError, emptyDb, migrate, termLabel, today, addDays, diffDays, weekday, parseDate, toDateStr,
    isActive, stageOf, deadlineOf, alertsFor, dashboard, slotUsage, findSlot,
    publicInfo, createApplication, lookup, studentCancel, runAdmin, adminActions,
  };
});
