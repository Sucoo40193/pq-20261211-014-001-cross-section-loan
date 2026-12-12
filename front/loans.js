import {request} from './api.js';
import {actions, box, button, element, heading, p} from './ui.js';

const LEVELS = [
  {value: 'none', label: '不开放'},
  {value: 'text', label: '仅文字'},
  {value: 'image', label: '图文'},
];

function rightsText(card) {
  if (card.consent === 'image') return '原稿授权：文字与图样均可公开';
  if (card.consent === 'text') return '原稿授权：仅文字回忆';
  return '原稿无公开授权：任何借展都不可用';
}

// 跨段借展登记台：每张已有明信片按「其他展段」分别登记 text/image/none。
// 保存走策展工作台统一的 x-edit 办理通道，版本号由 curator.send 附加。
export async function loanBoard(host, options) {
  const {signal, send, focusId} = options;
  const data = await request('loans', {signal});
  if (signal.aborted) return;
  const list = element('div', {'aria-live': 'polite', class: 'loan-board'});

  host.replaceChildren(
    heading(2, '跨段借展范围'),
    p('为已有明信片登记面向其他展段的借用许可：可只借文字，也可在原稿具备图文授权时允许借入段出图文。' +
      '收紧或取消后，仍留在工作稿里的超范围展位会在「检查当前工作稿」中明确标出并阻止签发；已签发旧刊保持原样。', {class: 'note'}),
    list);

  function draw() {
    list.replaceChildren(...data.cards.map(card => {
      const targetRows = data.areas
        .filter(section => section.id !== card.home.id)
        .map(section => {
          const current = card.grants[section.id] ?? 'none';
          const noConsent = card.consent === 'none';
          const choices = actions(...LEVELS.map(level => {
            const disabled = (level.value === 'image' && !card.imageAuthorized)
              || (level.value !== 'none' && noConsent);
            const selected = current === level.value;
            const hint = noConsent ? '原稿无公开授权，不能开放任何借展'
              : level.value === 'image' && !card.imageAuthorized ? '原稿本身没有图文授权，不能开放图文借展' : '';
            return button(level.label, () => {
              card.grants[section.id] = level.value;
              draw();
            }, {
              type: 'button',
              class: 'loan-choice' + (selected ? ' selected' : ' alt'),
              'data-loan-set': card.id + ':' + section.id + ':' + level.value,
              'data-loan-card': card.id,
              'data-loan-target': section.id,
              'aria-pressed': selected ? 'true' : 'false',
              disabled,
              title: hint,
            });
          }));
          return element('div', {class: 'loan-target', 'data-loan-target-row': section.id},
            p('借入展段 · ' + section.title, {class: 'loan-target-name'}), choices);
        });

      const grantSummary = data.areas
        .filter(section => section.id !== card.home.id)
        .map(section => section.title + '：' + (card.grants[section.id] === 'image' ? '图文'
          : card.grants[section.id] === 'text' ? '仅文字' : '不开放'))
        .join('；');

      const saveButton = button('保存借展范围', () => saveCard(card), {
        type: 'button', 'data-loan-save': card.id, class: 'alt',
      });
      const cancel = button('取消全部借展', () => {
        for (const section of data.areas) {
          if (section.id !== card.home.id) card.grants[section.id] = 'none';
        }
        draw();
      }, {type: 'button', 'data-loan-cancel': card.id});

      return box(
        heading(3, card.title),
        p(card.nickname + ' · 原属展段：' + card.home.title, {class: 'note loan-origin', 'data-origin': card.home.id}),
        p(rightsText(card), {class: 'note'}),
        p('当前范围 · ' + grantSummary, {class: 'loan-summary', 'data-loan-summary': card.id}),
        ...targetRows,
        actions(saveButton, cancel),
      );
    }));

    if (focusId) {
      const target = list.querySelector('[data-loan-save="' + focusId + '"]')?.closest('.frame');
      target?.scrollIntoView({behavior: 'smooth', block: 'center'});
      target?.classList.add('loan-focus');
    }
  }

  async function saveCard(card) {
    const scope = Object.fromEntries(Object.entries(card.grants));
    await send('loan', {id: card.id, scope});
    // 保存成功后 curator 会按最新版本重绘本面板；失败时保留当前选择并由顶部状态条提示。
  }

  draw();
}
