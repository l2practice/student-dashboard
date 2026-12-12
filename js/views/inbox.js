// Câu hỏi chung: sinh viên gửi cho Ban quản lý (admin), không gửi cho giảng viên môn nào.
// SV: hỏi từ Trang chủ, xem câu hỏi của mình ở #/inbox. Admin: xem và trả lời mọi câu hỏi ở #/inbox.
import { api, notifyInbox } from '../data/index.js';
import { state, isAdmin, isStudent } from '../state.js';
import { t, lang } from '../i18n.js';
import { html, icon, avatar, richText, empty, on, openModal, formData, toast, showError, confirmBox, fmtDT, relTime } from '../ui.js';

const L = (vi, en) => (lang === 'vi' ? vi : en);
export const inboxTitle = () => L('Câu hỏi chung', 'General questions');
const byActivity = (a, b) => (b.lastReplyAt || b.createdAt || 0) - (a.lastReplyAt || a.createdAt || 0);

export const loadInbox = async () => (await api.listInbox({ mine: !isAdmin() })).sort(byActivity);

/** Hộp thoại đặt câu hỏi chung; trả về id câu hỏi mới (hoặc undefined khi hủy). */
export function askAdmin() {
  let id;
  return openModal({
    title: L('Đặt câu hỏi chung', 'Ask a general question'), iconName: 'message', submitLabel: t('send'),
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
    <button class="btn btn-primary btn-sm" data-act="ask-admin">${icon('edit', 15)} ${L('Đặt câu hỏi chung', 'Ask a general question')}</button>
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
      : L('Câu hỏi bạn gửi Ban quản lý (admin).', 'Questions you sent to the programme office.')}</div></div>
      ${isStudent() ? html`<div class="actions"><button class="btn btn-primary" data-act="ask-admin">${icon('edit', 16)} ${L('Đặt câu hỏi chung', 'Ask a general question')}</button></div>` : ''}</div>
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
        <div class="meta">${isAdmin() ? html`<span>${x.authorName}${x.studentId ? ` · ${x.studentId}` : ''}</span>` : ''}<span>${relTime(x.createdAt)}</span>${x.replyCount ? html`<span>${icon('message', 12)} ${x.replyCount}</span>` : ''}</div>
      </a>`)}` : empty(t('noQuestions'), 'message'));
  };
  drawList();
  view.addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) { f.status = b.dataset.st; drawList(); } });
  view.querySelector('[data-q]').addEventListener('input', (e) => { f.q = e.target.value; drawList(); });
  bindInboxCard(view);
  if (cur) await thread(view.querySelector('[data-thread]'), cur);
}

async function thread(el, question) {
  const replies = (await api.listInboxReplies(question.id)).sort((a, b) => a.createdAt - b.createdAt);
  const staff = isAdmin();
  const mine = question.authorEmail === state.profile.email;
  const canDelete = staff || (mine && !question.replyCount);
  const msg = (who, role, ms, body, isStaff) => html`<div class="msg ${isStaff ? 'staff' : ''}">${avatar(who, isStaff ? 'orange' : '')}
    <div class="bubble"><div class="who"><b>${who}</b>${isStaff ? html`<span class="pill pill-orange">${L('Ban quản lý', 'Programme office')}</span>` : ''}<small>${fmtDT(ms)}</small></div><div class="rich">${richText(body)}</div></div></div>`;
  el.innerHTML = String(html`
    <div class="card-head" style="align-items:flex-start"><div class="grow"><h2>${question.title}</h2>
        ${staff ? html`<div class="muted small">${question.authorName}${question.studentId ? ` · ${question.studentId}` : ''} · ${question.authorEmail}</div>` : ''}</div>
      <span class="pill pill-${question.status}">${t('q_' + question.status)}</span>
      ${canDelete ? html`<button class="icon-btn danger" data-act="del-q" title="${t('delete')}">${icon('trash', 16)}</button>` : ''}</div>
    <div class="thread">
      ${msg(question.authorName, 'student', question.createdAt, question.body, false)}
      ${replies.map((r) => msg(r.authorName, r.authorRole, r.createdAt, r.body, r.authorRole === 'admin'))}
    </div>
    ${staff || mine ? html`<form data-reply class="mt">
      <textarea class="input" name="body" rows="4" required placeholder="${staff ? t('replyPh') : t('followUpPh')}"></textarea>
      <div class="row mt" style="justify-content:flex-end"><button class="btn btn-primary">${icon('send', 15)} ${staff ? t('sendReply') : t('send')}</button></div>
    </form>` : ''}`);
  el.querySelector('[data-reply]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = e.target.body.value.trim();
    if (!body) return;
    e.target.querySelector('button').disabled = true;
    try {
      await api.addInboxReply(question.id, body, { asStaff: staff });
      notifyInbox('notifyInboxReply', question.id);
      toast(staff ? t('replySent') : t('saved'));
      Object.assign(question, { status: staff ? 'answered' : 'open', replyCount: (question.replyCount || 0) + 1 });
      thread(el, question);
    } catch (err) { showError(err); e.target.querySelector('button').disabled = false; }
  });
  el.querySelector('[data-act=del-q]')?.addEventListener('click', async () => {
    if (!(await confirmBox(question.title))) return;
    try { await api.deleteInbox(question.id); toast(t('deleted')); location.hash = '#/inbox'; }
    catch (err) { showError(err); }
  });
}
