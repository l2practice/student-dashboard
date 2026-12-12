// Câu hỏi chung: sinh viên gửi cho Ban quản lý (admin), không gửi cho giảng viên môn nào.
// SV: hỏi từ Trang chủ, xem câu hỏi của mình ở #/inbox. Admin: xem và trả lời mọi câu hỏi ở #/inbox,
// có thể chia sẻ câu hỏi cho giảng viên để nắm thông tin. GV: chỉ xem các câu hỏi được chia sẻ.
import { api, notifyInbox } from '../data/index.js';
import { state, isAdmin, isStudent, isLecturer } from '../state.js';
import { t, lang } from '../i18n.js';
import { html, icon, avatar, richText, empty, on, openModal, formData, toast, showError, confirmBox, fmtDT, relTime } from '../ui.js';

const L = (vi, en) => (lang === 'vi' ? vi : en);
export const inboxTitle = () => L('Câu hỏi gửi admin', 'Questions to admin');
const byActivity = (a, b) => (b.lastReplyAt || b.createdAt || 0) - (a.lastReplyAt || a.createdAt || 0);

export const loadInbox = async () => (await api.listInbox(isAdmin() ? {} : isLecturer() ? { shared: true } : { mine: true })).sort(byActivity);

/** Hộp thoại đặt câu hỏi chung; trả về id câu hỏi mới (hoặc undefined khi hủy). */
export function askAdmin() {
  let id;
  return openModal({
    title: L('Gửi câu hỏi cho admin', 'Ask the admin'), iconName: 'message', submitLabel: t('send'),
    body: html`<div class="notice">${icon('help', 16)} ${L(
      'Câu hỏi này gửi tới Ban quản lý chương trình (admin), không gửi cho giảng viên. Dùng cho học phí, lịch thi, thủ tục, tài khoản… Câu hỏi về nội dung môn học, hãy hỏi trong trang môn đó.',
      'This goes to the programme office (admin), not to a lecturer. Use it for fees, exams, paperwork, accounts… For subject content, ask inside that subject.')}</div>
      <label class="field"><span>${t('title')} <i>*</i></span><input name="title" required maxlength="200" data-label="${t('title')}"></label>
      <label class="field"><span>${t('content')} <i>*</i></span><textarea name="body" rows="5" required maxlength="5000" data-label="${t('content')}"></textarea></label>`,
    onSubmit: async (f) => {
      const d = formData(f);
      id = await api.addInbox({ title: d.title.trim(), body: d.body.trim() });
      notifyInbox('notifyInbox', id);
      toast(L('Đã gửi câu hỏi tới Ban quản lý.', 'Question sent to the programme office.'));
    },
  }).then((ok) => (ok ? id : undefined));
}

/** Thẻ trên Trang chủ sinh viên. */
export function inboxCard(list) {
  return html`<div class="card"><div class="card-head"><h2>${icon('message')} ${inboxTitle()}</h2>
      <a class="link" href="#/inbox">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
    <p class="muted small" style="margin:0 0 10px">${L('Hỏi Ban quản lý về học phí, lịch thi, thủ tục… (không gửi cho giảng viên).', 'Ask the programme office about fees, exams, paperwork… (not sent to lecturers).')}</p>
    <button class="btn btn-primary btn-sm" data-act="ask-admin">${icon('edit', 15)} ${L('Gửi câu hỏi cho admin', 'Ask the admin')}</button>
    ${list.length ? html`<div class="list mt">${list.slice(0, 3).map((q) => html`<a class="li" href="#/inbox/${q.id}">
      <span class="subj-ic sm c-${q.status === 'answered' ? 'green' : 'orange'}">${icon(q.status === 'answered' ? 'check' : 'clock', 15)}</span>
      <div class="grow"><b>${q.title}</b><div class="meta"><span>${t('q_' + q.status)}</span><span>${relTime(q.lastReplyAt || q.createdAt)}</span></div></div></a>`)}</div>` : ''}
  </div>`;
}
export function bindInboxCard(view) {
  on(view, 'click', '[data-act=ask-admin]', async () => { const id = await askAdmin(); if (id) location.hash = `#/inbox/${id}`; });
}

/** Trang #/inbox[/id] cho SV (câu hỏi của mình) và admin (mọi câu hỏi). */
export async function inboxPage(view, [sub] = []) {
  const list = await loadInbox();
  const f = { status: isAdmin() ? 'open' : 'all', q: '' };
  const cur = list.find((x) => x.id === sub);
  if (cur) f.status = 'all';
  view.innerHTML = String(html`
    <div class="page-head"><div><h1>${inboxTitle()}</h1><div class="muted">${isAdmin()
      ? L('Câu hỏi sinh viên gửi Ban quản lý (không thuộc môn nào).', 'Questions students sent to the programme office (not tied to a subject).')
      : isLecturer() ? L('Câu hỏi sinh viên gửi admin, được Ban quản lý chia sẻ để thầy/cô nắm thông tin.', 'Questions students sent to the admin, shared with you for information.')
      : L('Câu hỏi bạn gửi Ban quản lý (admin).', 'Questions you sent to the programme office.')}</div></div>
      ${isStudent() ? html`<div class="actions"><button class="btn btn-primary" data-act="ask-admin">${icon('edit', 16)} ${L('Gửi câu hỏi cho admin', 'Ask the admin')}</button></div>` : ''}</div>
    <div class="qa">
      <div class="card">
        <div class="seg" style="margin-bottom:10px" data-seg></div>
        <div class="searchbox" style="margin-bottom:10px">${icon('search', 16)}<input class="input" data-q placeholder="${t('searchQuestions')}"></div>
        <div data-list></div>
      </div>
      <div class="card" data-thread>${cur ? '' : empty(t('selectQuestion'), 'message')}</div>
    </div>`);
  const drawList = () => {
    const s = f.q.toLowerCase();
    const shown = list.filter((x) => (f.status === 'all' || x.status === f.status) && (!s || `${x.title} ${x.body} ${x.authorName} ${x.studentId || ''}`.toLowerCase().includes(s)));
    const cnt = (st) => list.filter((x) => st === 'all' || x.status === st).length;
    view.querySelector('[data-seg]').innerHTML = String(html`${['all', 'open', 'answered'].map((st) => html`<button data-st="${st}" class="${f.status === st ? 'on' : ''}">${st === 'all' ? t('all') : t('q_' + st)} (${cnt(st)})</button>`)}`);
    view.querySelector('[data-list]').innerHTML = String(shown.length ? html`${shown.map((x) => html`
      <a class="q-item ${x.id === sub ? 'on' : ''}" href="#/inbox/${x.id}">
        <div class="row" style="align-items:flex-start"><b class="grow">${x.title}</b><span class="pill pill-${x.status}">${t('q_' + x.status)}</span></div>
        <div class="meta">${!isStudent() ? html`<span>${x.authorName}${x.studentId ? ` · ${x.studentId}` : ''}</span>` : ''}<span>${relTime(x.createdAt)}</span>${x.replyCount ? html`<span>${icon('message', 12)} ${x.replyCount}</span>` : ''}</div>
        ${isAdmin() && x.sharedWith?.length ? html`<div class="meta"><span>${icon('share', 12)} ${L('Đã chia sẻ', 'Shared')}: ${x.sharedWith.length} ${L('GV', 'lecturer(s)')}</span></div>` : ''}
      </a>`)}` : empty(isLecturer() ? L('Chưa có câu hỏi nào được chia sẻ', 'Nothing shared with you yet') : t('noQuestions'), 'message'));
  };
  drawList();
  view.addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) { f.status = b.dataset.st; drawList(); } });
  view.querySelector('[data-q]').addEventListener('input', (e) => { f.q = e.target.value; drawList(); });
  bindInboxCard(view);
  if (cur) await thread(view.querySelector('[data-thread]'), cur);
}

async function thread(el, question) {
  const admin = isAdmin();
  const [replies, lecturers] = await Promise.all([
    api.listInboxReplies(question.id).then((r) => r.sort((a, b) => a.createdAt - b.createdAt)),
    admin ? api.listUsers({ role: 'lecturer' }).catch(() => []) : [],
  ]);
  const staffView = !isStudent();
  const mine = question.authorEmail === state.profile.email;
  const canDelete = admin || (mine && !question.replyCount);
  const shared = question.sharedWith || [];
  const nameOf = (e) => lecturers.find((u) => u.email === e)?.name || e;
  const msg = (who, ms, body, isStaff) => html`<div class="msg ${isStaff ? 'staff' : ''}">${avatar(who, isStaff ? 'orange' : '')}
    <div class="bubble"><div class="who"><b>${who}</b>${isStaff ? html`<span class="pill pill-orange">${L('Ban quản lý', 'Programme office')}</span>` : ''}<small>${fmtDT(ms)}</small></div><div class="rich">${richText(body)}</div></div></div>`;
  el.innerHTML = String(html`
    <div class="card-head" style="align-items:flex-start"><div class="grow"><h2>${question.title}</h2>
        ${staffView ? html`<div class="muted small">${question.authorName}${question.studentId ? ` · ${question.studentId}` : ''} · ${question.authorEmail}</div>` : ''}</div>
      <span class="pill pill-${question.status}">${t('q_' + question.status)}</span>
      ${canDelete ? html`<button class="icon-btn danger" data-act="del-q" title="${t('delete')}">${icon('trash', 16)}</button>` : ''}</div>
    ${isLecturer() ? html`<div class="notice">${icon('share', 16)} ${L('Ban quản lý chia sẻ câu hỏi này để thầy/cô nắm thông tin (chỉ xem, không cần trả lời).', 'Shared by the programme office for your information (read-only, no reply needed).')}</div>` : ''}
    ${admin && shared.length ? html`<div class="share-list">${icon('share', 14)} <span class="muted small">${L('Đã chia sẻ với', 'Shared with')}:</span>
      ${shared.map((e) => html`<span class="pill" title="${e}">${nameOf(e)}</span>`)}</div>` : ''}
    <div class="thread">
      ${msg(question.authorName, question.createdAt, question.body, false)}
      ${replies.map((r) => msg(r.authorName, r.createdAt, r.body, r.authorRole === 'admin'))}
    </div>
    ${admin || mine ? html`<form data-reply class="mt">
      <textarea class="input" name="body" rows="4" placeholder="${admin ? t('replyPh') : t('followUpPh')}"></textarea>
      ${admin ? html`<details class="share-box" data-share>
        <summary>${icon('share', 15)} ${L('Chia sẻ cho giảng viên để nắm thông tin', 'Share with lecturers for information')} <b data-share-count></b></summary>
        <p class="muted small">${L('Giảng viên được chọn nhận email (câu hỏi + câu trả lời) và xem được câu hỏi này trong mục Câu hỏi gửi admin, nhưng không trả lời. Có thể chỉ chia sẻ mà không cần nhập trả lời.',
          'Selected lecturers get an email (question + answer) and can view this question under Questions to admin, read-only. You can share without writing a reply.')}</p>
        <input class="input" data-share-q placeholder="${L('Tìm giảng viên…', 'Search lecturers…')}">
        <div class="share-pick">${lecturers.length ? lecturers.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'vi')).map((u) => html`
          <label class="check" data-name="${`${u.name || ''} ${u.email}`.toLowerCase()}"><input type="checkbox" name="share" value="${u.email}" ${shared.includes(u.email) ? 'checked disabled' : ''}>
            <span><b>${u.name || u.email}</b> <span class="muted small">${u.email}</span>${shared.includes(u.email) ? html` <span class="pill pill-answered">${L('đã chia sẻ', 'shared')}</span>` : ''}</span></label>`)
          : html`<div class="muted small">${L('Chưa có tài khoản giảng viên.', 'No lecturer accounts yet.')}</div>`}</div>
        <label class="field"><span>${L('Ghi chú cho giảng viên (tùy chọn, chỉ có trong email)', 'Note to lecturers (optional, email only)')}</span>
          <input class="input" name="note" maxlength="500"></label>
      </details>` : ''}
      <div class="row mt" style="justify-content:flex-end"><button class="btn btn-primary" data-submit>${icon('send', 15)} <span>${admin ? t('sendReply') : t('send')}</span></button></div>
    </form>` : ''}`);
  const form = el.querySelector('[data-reply]');
  const picked = () => [...el.querySelectorAll('input[name=share]:checked:not(:disabled)')].map((i) => i.value);
  const syncLabel = () => {
    if (!admin) return;
    const n = picked().length, hasBody = !!form.body.value.trim();
    el.querySelector('[data-share-count]').textContent = n ? `(${n})` : '';
    el.querySelector('[data-submit] span').textContent = !n ? t('sendReply')
      : hasBody ? L(`Gửi trả lời & chia sẻ (${n})`, `Reply & share (${n})`) : L(`Chia sẻ (${n})`, `Share (${n})`);
  };
  form?.addEventListener('input', (e) => {
    if (e.target.matches('[data-share-q]')) {
      const s = e.target.value.toLowerCase().trim();
      el.querySelectorAll('.share-pick .check').forEach((c) => { c.hidden = !!s && !c.dataset.name.includes(s); });
    }
    syncLabel();
  });
  form?.addEventListener('change', syncLabel);
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = form.body.value.trim();
    const share = admin ? picked() : [];
    if (!body && !share.length) { form.body.focus(); return toast(L('Nhập nội dung trả lời hoặc chọn giảng viên để chia sẻ.', 'Write a reply or pick lecturers to share with.'), 'err'); }
    const btn = form.querySelector('[data-submit]');
    btn.disabled = true;
    try {
      if (body) {
        await api.addInboxReply(question.id, body, { asStaff: admin });
        Object.assign(question, { status: admin ? 'answered' : 'open', replyCount: (question.replyCount || 0) + 1 });
      }
      if (share.length) {
        await api.shareInbox(question.id, share);
        question.sharedWith = [...new Set([...shared, ...share])];
      }
      // Gửi tuần tự: email trả lời cho SV trước, rồi email chia sẻ (kèm câu trả lời mới nhất) cho GV.
      (async () => {
        if (body) await notifyInbox('notifyInboxReply', question.id);
        if (share.length) await notifyInbox('notifyInboxShare', question.id, { note: form.note?.value.trim() || '' });
      })();
      toast(body && share.length ? L(`Đã trả lời và chia sẻ cho ${share.length} giảng viên.`, `Replied and shared with ${share.length} lecturer(s).`)
        : share.length ? L(`Đã chia sẻ cho ${share.length} giảng viên.`, `Shared with ${share.length} lecturer(s).`)
        : admin ? t('replySent') : t('saved'));
      thread(el, question);
    } catch (err) { showError(err); btn.disabled = false; }
  });
  el.querySelector('[data-act=del-q]')?.addEventListener('click', async () => {
    if (!(await confirmBox(question.title))) return;
    try { await api.deleteInbox(question.id); toast(t('deleted')); location.hash = '#/inbox'; }
    catch (err) { showError(err); }
  });
}
