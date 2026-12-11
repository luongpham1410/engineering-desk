"use strict";

const peopleBox = document.querySelector('#people');
const passwordNote = document.querySelector('#demo-password');
const groups = [
  ['developer', '开发者', '维护成员目录，分配业务角色'],
  ['owner', '超级管理员', '设置一级管理员，管理全公司'],
  ['admin', '一级管理员', '建项目、派任务、授予二级管理员、看全量数据'],
  ['lead', '二级管理员', '接收任务后继续下派，或自己处理'],
  ['member', '成员 / 盖章员', '处理分派给自己的任务与图纸节点'],
];
const roleLabel = Object.fromEntries(groups.map(([role, label]) => [role, label]));
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));

function card(person) {
  const role = person.role === 'member' && person.team === '文控' ? '盖章员' : roleLabel[person.role];
  return `<button type="button" class="join-card" data-id="${person.id}">
    <span class="avatar ${escape(person.role)}" aria-hidden="true">${escape([...person.name].slice(0, 2).join(''))}</span>
    <span class="grow"><strong>${escape(person.name)}</strong><small>${escape(role)} · ${escape(person.team || '未分组')}</small><small>用户名 ${escape(person.username)}</small></span>
    <span class="go">进入 →</span>
  </button>`;
}

function render(users) {
  if (!users.length) {
    peopleBox.innerHTML = '<p class="join-foot">当前服务没有可用的测试身份。请让管理员用 <code>--demo</code> 模式启动服务。</p>';
    return;
  }
  peopleBox.innerHTML = groups.map(([role, title, hint]) => {
    const items = users.filter(person => person.role === role);
    if (!items.length) return '';
    return `<section class="join-group"><h2>${title} · ${hint}</h2><div class="join-grid">${items.map(card).join('')}</div></section>`;
  }).join('');
}

async function load() {
  try {
    const response = await fetch('/api/session', {headers: {Accept: 'application/json'}, credentials: 'same-origin'});
    const session = await response.json();
    if (!session.demo) {
      const note = session.passwordless
        ? '<p class="join-foot">测试阶段不用密码：打开登录页，填账号（例如 <code>lily.tian</code>）或直接填姓名都能进。</p>'
        : '<p class="join-foot">账号是姓名拼音或英文名（例如 <code>lily.tian</code>），请用管理员分配的密码登录。</p>';
      peopleBox.innerHTML = `<section class="join-group"><h2>用你自己的账号进入</h2>
        ${note}
        <p class="join-foot"><a class="join-card" style="display:inline-flex;justify-content:center;max-width:260px" href="/">进入登录页 →</a></p>
        <p class="join-foot">账号忘了或登不上，找主任工程师在成员目录里查。</p></section>`;
      return;
    }
    if (session.demoPassword && passwordNote) passwordNote.textContent = session.demoPassword;
    render(session.demoUsers || []);
  } catch (error) {
    peopleBox.innerHTML = '<p class="join-error">无法连接服务，请确认工程协同台正在运行。</p>';
  }
}

peopleBox.addEventListener('click', async event => {
  const button = event.target.closest('button.join-card[data-id]');
  if (!button) return;
  document.querySelectorAll('.join-card').forEach(item => { item.disabled = true; });
  try {
    const response = await fetch('/api/demo-login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Accept: 'application/json'},
      credentials: 'same-origin',
      body: JSON.stringify({userId: Number(button.dataset.id)}),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || '进入失败，请重试。');
    }
    location.href = '/';
  } catch (error) {
    document.querySelectorAll('.join-card').forEach(item => { item.disabled = false; });
    peopleBox.insertAdjacentHTML('afterbegin', `<p class="join-error">${escape(error.message)}</p>`);
  }
});

load();
