import {request} from './api.js';
import {actions, box, button, element, heading, loanLabel, p} from './ui.js';

const badges = {empty: '待选片', blocked: '需重新确认公开范围', ready: '展位和授权已核对'};
const statusText = {
  added: '新增', format: '切换展示方式', moved: '调整位次', same: '沿用',
};

function blockReasonText(reason) {
  if (reason === 'loan_text_only') return '借展许可已收紧为仅文字，原图文展位受阻';
  if (reason === 'loan_closed') return '借展已取消，该借展展位受阻';
  if (reason === 'loan_mode') return '借展许可不包含所选展示方式，展位受阻';
  if (reason === 'no_consent') return '投稿无公开授权，展位受阻';
  return '展示许可未确认，展位受阻';
}

function compared(data) {
  const list = element('ol', {class: 'picks'});
  for (const row of data.draft) {
    const before = row.was === null ? '' : ' · 原第 ' + row.was + ' 位';
    const origin = row.loaned && row.origin
      ? p('借展条目 · 原属展段：' + row.origin.title + ' · 当前借展范围：' + loanLabel(row.grant),
        {class: 'note loan-origin', 'data-origin': row.origin.id, 'data-loan-row': row.id})
      : null;
    const blocked = row.blocked
      ? p(blockReasonText(row.blockReason), {class: 'blocked-note', 'data-blocked-row': row.id})
      : null;
    list.append(element('li', {class: row.blocked ? 'blocked-loan' : ''},
      heading(3, row.title), p('第 ' + row.order + ' 位' + before + ' · ' + statusText[row.change]),
      p(row.nickname + (row.mode === 'text' ? ' · 刊载文字' : ' · 刊载图文'), {class: 'note'}),
      origin, blocked));
  }
  for (const drop of data.dropped) {
    list.append(element('li', {}, heading(3, drop.title), p('原第 ' + drop.order + ' 位 · 本稿移出',
      {class: 'note'})));
  }
  if (data.blocked?.length) {
    list.append(box(heading(3, '因借展范围变动而受阻的展位'),
      ...data.blocked.map(row => p('第 ' + row.order + ' 位 · ' + row.title +
        ' · 原属展段：' + (row.origin?.title ?? '未知') + ' · 选中形态：' +
        (row.mode === 'image' ? '图文' : '文字') + ' · ' + blockReasonText(row.reason),
        {class: 'blocked-note', 'data-blocked-detail': row.id}))));
  }
  return list;
}

export async function checklist(host, areas, signal, select) {
  const current = await request('proof', {signal});
  if (signal.aborted) return;
  let local;
  const panel = element('div', {class: 'cover', 'aria-live': 'polite'});
  const grid = element('ul', {class: 'strips'});
  for (const entry of current.sections) {
    const area = areas.find(item => item.id === entry.id);
    const loanCount = entry.slots.filter(slot => slot.loaned).length;
    const blockedCount = entry.blocked.length;
    const loanLine = loanCount
      ? p('跨段借展 ' + loanCount + ' 张' + (blockedCount ? ' · 受阻展位 ' + blockedCount + ' 个' : ''),
        {class: blockedCount ? 'blocked-note' : 'loan-origin', 'data-proof-loans': entry.id})
      : null;
    grid.append(element('li', {class: 'frame' + (blockedCount ? ' blocked-loan' : '')},
      heading(3, area.title),
      p(entry.count + ' / ' + entry.limit + ' 张 · ' + badges[entry.state]),
      loanLine,
      actions(button('比较当前稿', () => compare(entry.id), {'data-compare': entry.id}),
        button('去选明信片', () => select(entry.id), {class: 'alt'}))));
  }
  host.replaceChildren(heading(2, '核对待发工作稿'), p('工作稿 ' + current.revision, {'data-proof': current.revision}),
    grid, panel);

  async function compare(id) {
    local?.abort();
    local = new AbortController();
    const scope = AbortSignal.any([signal, local.signal]);
    panel.textContent = '正在比较…';
    try {
      const data = await request('proof/' + id, {signal: scope});
      if (scope.aborted) return;
      panel.replaceChildren(box(heading(3, data.area),
        p('第 ' + data.before + ' 刊与工作稿 ' + data.revision),
        p(data.draft.length + ' 个展位，最多 ' + data.capacity), compared(data)));
    } catch (error) {
      if (!scope.aborted) panel.textContent = error.message;
    }
  }
}
