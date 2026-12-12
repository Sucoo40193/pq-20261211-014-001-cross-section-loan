import {actions, box, button, element, heading, p, photo} from './ui.js';

export function largeCard(host, card, close) {
  const view = box(heading(3, card.title), p('第 ' + card.version + ' 刊 · ' + card.nickname,
    {class: 'note', 'data-card-title': card.id}), p(card.story));
  if (card.origin && card.origin.id !== card.section) {
    view.append(p('跨段借展 · 原属展段：' + card.origin.title +
      '（本展段按该刊签发的' + (card.mode === 'image' ? '图文' : '文字') + '形态呈现）',
      {class: 'origin-note', 'data-origin': card.origin.id, 'data-loaned': 'true'}));
  }
  if (card.artwork) {
    const caption = element('figcaption', {class: 'note'}, '合成图样');
    view.append(element('figure', {}, photo(card.artwork, true), caption));
  }
  view.append(actions(button('收起明信片', close, {class: 'alt'})));
  host.replaceChildren(view);
}
