import {request} from './api.js';
import {actions, box, button, element, form, heading, loanLabel, p} from './ui.js';

const consent = {image: '可展出文字与图样', text: '授权文字', none: '仅供工作台查阅'};

function rightsTitle(field) {
  return consent[field];
}

export async function curator(host, options) {
  const top = await request('draft', {signal: options.signal});
  if (options.signal.aborted) return;
  const sidebar = element('div', {});
  const editor = element('div', {});
  const version = p('', {'data-working': true});
  const publishHost = element('div', {});
  const letterPanel = element('div', {});
  let inspecting;
  let trayController;
  let loanController;
  host.replaceChildren(heading(2, '策展工作台'), version, sidebar, editor, publishHost, letterPanel);

  let revision = top.revision;
  let draft = top;
  let pickedArea = top.areas[0].id;
  let view = 'tray';
  let loanFocus = null;

  function status() {
    version.textContent = '工作稿 ' + revision + ' · 最近第 ' + draft.latest.version + ' 刊';
    const missing = draft.areas.filter(item => !draft.slots[item.id].length).map(item => item.title);
    const control = element('button', {type: 'submit', 'data-publish': true}, '签发展刊');
    control.disabled = missing.length > 0 || draft.latest.from === revision;
    const name = element('input', {name: 'name', maxlength: 56, required: true});
    publishHost.replaceChildren(box(heading(3, '发布展刊'),
      p(missing.length ? '待选明信片的展段 · ' + missing.join('、') : '每个展段已有选卡。'),
      form(data => send('publish', {name: data.get('name')}), element('label', {}, '新刊名称', name), actions(control))));
  }

  async function send(action, input) {
    return options.send(action, {...input, revision}, async result => {
      revision = Math.max(revision, result.revision);
      draft = await request('draft', {signal: options.signal});
      revision = draft.revision;
      status();
      if (action !== 'publish') await refreshCurrent();
    });
  }

  async function refreshCurrent() {
    if (view === 'register') return registerView();
    if (view === 'preview') return preview();
    if (view === 'loans') return loanView(loanFocus);
    return tray(pickedArea);
  }

  async function tray(id) {
    view = 'tray';
    inspecting?.abort();
    trayController?.abort();
    trayController = new AbortController();
    pickedArea = id;
    const signal = AbortSignal.any([options.signal, trayController.signal]);
    editor.textContent = '正在打开选片抽屉…';
    try {
      const data = await request('draft/' + id, {signal});
      if (signal.aborted) return;
      if (data.revision !== revision) {
        editor.replaceChildren(p('另一窗口更新了工作稿。', {class: 'note'}),
          actions(button('重新读取工作台', options.reopen, {class: 'alt'})));
        return;
      }
      const selected = data.picks.map(entry => ({...entry}));
      const spec = draft.areas.find(item => item.id === id);
      const names = new Map(data.entries.map(item => [item.id, item]));
      const selectedList = element('ol', {class: 'picks', 'aria-label': '当前选卡顺序'});
      const available = element('div', {});
      const saving = button('保存排版', () => send('layout', {area: id, picks: selected}),
        {'data-save-area': id});
      function move(index, delta) {
        const other = index + delta;
        [selected[index], selected[other]] = [selected[other], selected[index]];
        redraw();
      }
      function redraw() {
        selectedList.replaceChildren(...selected.map((item, index) => {
          const meta = names.get(item.id);
          const originText = meta?.loan
            ? ' · 借自' + meta.loan.origin.title
            : meta && meta.area !== id ? ' · 原属' + (meta.origin?.title ?? meta.area) : '';
          return element('li', {class: meta?.loan ? 'loan-slot' : ''},
            p((index + 1) + ' · ' + (meta?.title ?? item.id) + ' · ' +
              (item.mode === 'image' ? '图文' : '文字') + originText,
              meta?.loan ? {class: 'loan-origin', 'data-loan-row': item.id} : {}),
            actions(
              button('上移', () => move(index, -1), {disabled: !index, class: 'alt'}),
              button('下移', () => move(index, 1), {disabled: index + 1 === selected.length, class: 'alt'}),
              button('移除', () => { selected.splice(index, 1); redraw(); }, {'data-remove': item.id, class: 'alt'})));
        }));
        available.replaceChildren(...data.entries.map(item => {
          const unavailable = selected.length >= spec.limit || selected.some(entry => entry.id === item.id);
          const modes = item.modes ?? (item.consent === 'image' ? ['image', 'text']
            : item.consent === 'text' ? ['text'] : []);
          const candidates = modes.map(mode => button(mode === 'image' ? '图文入展' : '文字入展', () => {
            selected.push({id: item.id, mode});
            redraw();
          }, {disabled: unavailable, 'data-add': item.id + '-' + mode, class: 'alt'}));
          const provenance = item.loan
            ? p('跨段借展 · 原属展段：' + item.loan.origin.title + ' · 许可：' + loanLabel(item.loan.grant),
              {class: 'note loan-origin', 'data-loan-entry': item.id})
            : p('原属展段：' + (draft.areas.find(area => area.id === item.area)?.title ?? item.area),
              {class: 'note'});
          const manage = button('借展范围', () => loanView(item.id),
            {type: 'button', 'data-loan-manage': item.id, class: 'alt'});
          return box(heading(3, item.title), p(item.story),
            p(item.nickname + ' · ' + rightsTitle(item.consent), {class: 'note'}), provenance,
            actions(...candidates, manage));
        }));
      }
      redraw();
      editor.replaceChildren(box(heading(3, spec.title + '选片'),
        p('展位上限 ' + spec.limit + ' · 同一展段内同一张卡只占一个展位；跨段借展同样计入三张上限。', {class: 'note'}),
        selectedList, actions(saving),
        heading(3, '可排明信片（含其他展段已开放借展的稿件）'), available));
    } catch (error) {
      if (!signal.aborted) editor.textContent = error.message;
    }
  }

  async function preview() {
    view = 'preview';
    trayController?.abort();
    inspecting?.abort();
    inspecting = new AbortController();
    const signal = AbortSignal.any([inspecting.signal, options.signal]);
    editor.textContent = '正在核对当前稿…';
    try {
      const {checklist} = await import('./checklist.js');
      if (!signal.aborted) await checklist(editor, top.areas, signal, id => tray(id));
    } catch (error) {
      if (!signal.aborted) editor.textContent = error.message;
    }
  }

  async function registerView() {
    view = 'register';
    trayController?.abort();
    inspecting?.abort();
    inspecting = new AbortController();
    const signal = AbortSignal.any([inspecting.signal, options.signal]);
    const area = top.areas.find(item => item.id === pickedArea);
    editor.textContent = '正在打开来信簿…';
    try {
      const {register} = await import('./register.js');
      if (!signal.aborted) await register(editor, area, signal, id => tray(id));
    } catch (error) {
      if (!signal.aborted) editor.textContent = error.message;
    }
  }

  async function loanView(focusId = null) {
    view = 'loans';
    loanFocus = focusId;
    trayController?.abort();
    inspecting?.abort();
    loanController?.abort();
    loanController = new AbortController();
    const signal = AbortSignal.any([options.signal, loanController.signal]);
    editor.textContent = '正在打开借展范围…';
    try {
      const {loanBoard} = await import('./loans.js');
      if (!signal.aborted) await loanBoard(editor, {signal, send, focusId});
    } catch (error) {
      if (!signal.aborted) editor.textContent = error.message;
    }
  }

  sidebar.replaceChildren(actions(...top.areas.map(area => button(area.title, () => tray(area.id),
    {'data-tray': area.id, class: 'alt'})),
  button('跨段借展', () => loanView(), {'data-loan-board': true, class: 'alt'}),
  button('来信簿', registerView, {'data-intake-view': true}),
  button('检查当前工作稿', preview, {'data-preview': true}),
  button('模拟收信', async () => {
    try {
      const {letters} = await import('./letters.js');
      if (!options.signal.aborted) letters(letterPanel, top.areas, send, pickedArea, () => letterPanel.replaceChildren());
    } catch (error) {
      if (!options.signal.aborted) letterPanel.textContent = error.message;
    }
  }, {'data-contribute': true})));
  status();
  await tray(pickedArea);
}
