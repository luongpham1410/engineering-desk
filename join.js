"use strict";

const peopleBox = document.querySelector('#people');
const passwordNote = document.querySelector('#demo-password');
const groups = [
  ['admin', '一级管理员', '建项目、向所有人派任务、看全量数据'],
  ['lead', '组长', '接收任务后继续下派，或自己处理'],
  ['member', '成员 / 盖章员', '处理分派给自己的任务与图纸节点'],
];
const roleLabel = {admin: '管理员', lead: '组长', member: '成员'};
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
      peopleBox.innerHTML = '<p class="join-error">当前是正式本地模式，测试身份不可用。请直接使用自己的账号登录。</p>';
      return;
    }
    if (session.demoPassword && passwordNote) passwordNote.textContent = session.demoPassword;
    render(session.demoUsers || []);
  } catch (error) {
    peopleBox.innerHTML = '<p class="join-error">无法连接服务，请确认工程协同台正在运行。</p>';
  }
}

peopleBox.addEventListener('click', async event => {
  const button = event.target.closest('.join-card');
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
