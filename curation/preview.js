import {areas, area} from '../archives/collection.js';
import {known, slotPermission} from './rules.js';

function position(sequence) {
  return new Map(sequence.map((entry, i) => [entry.id, {...entry, order: i + 1}]));
}

function originLine(item, hostId) {
  return item.origin && item.origin.id !== hostId
    ? '原属展段 · ' + item.origin.title + '（跨段借展）'
    : null;
}

function draftRowView(post, mode) {
  if (!post) return {id: null, title: '（缺失卡片）', nickname: '', mode, origin: null};
  return {
    id: post.id, title: post.title, nickname: post.nickname, mode,
    origin: {id: post.area, title: area(post.area)?.title ?? post.area},
  };
}

export function contrast(state, published, posts, id) {
  const section = known(id);
  const previous = published.sections.find(item => item.id === id);
  const before = position(previous.cards);
  const next = position(state.slots[id]);
  const draftRows = [...next.values()].map(pick => {
    const post = posts.get(pick.id);
    const probe = slotPermission(state, posts, id, pick);
    const row = draftRowView(post, pick.mode);
    const original = before.get(pick.id);
    const change = !original ? 'added' : original.mode !== pick.mode ? 'format' :
      original.order === pick.order ? 'same' : 'moved';
    return {...row, change, order: pick.order, was: original?.order ?? null, before: original?.mode ?? null,
      loaned: !probe.home, blocked: !probe.allowed, blockReason: probe.reason, grant: probe.grant};
  });
  const dropped = [...before.values()].filter(old => !next.has(old.id)).map(({id, title, order}) => ({id, title, order}));
  const blocked = draftRows.filter(row => row.blocked).map(row => ({
    id: row.id, title: row.title, order: row.order, mode: row.mode,
    origin: row.origin, grant: row.grant, reason: row.blockReason,
  }));
  const loans = draftRows.filter(row => row.loaned).map(row => ({
    id: row.id, title: row.title, order: row.order, mode: row.mode,
    origin: row.origin, blocked: row.blocked, reason: row.blockReason,
  }));
  return {id, area: section.title, capacity: section.limit, before: published.version, revision: state.revision,
    draft: draftRows, dropped, blocked, loans};
}

export function readiness(state, posts) {
  const all = [];
  for (const section of areas) {
    const current = state.slots[section.id];
    const slots = current.map((pick, index) => {
      const probe = slotPermission(state, posts, section.id, pick);
      return {
        id: pick.id, mode: pick.mode, order: index + 1,
        loaned: !probe.home,
        origin: probe.post ? {id: probe.post.area, title: area(probe.post.area)?.title ?? probe.post.area} : null,
        grant: probe.grant, allowed: probe.allowed, reason: probe.reason,
      };
    });
    const blocked = slots.filter(slot => !slot.allowed);
    all.push({
      id: section.id,
      count: current.length,
      limit: section.limit,
      staged: current.map(pick => pick.id),
      slots,
      blocked,
      state: !current.length ? 'empty' : blocked.length ? 'blocked' : 'ready',
    });
  }
  return {revision: state.revision, sections: all, ready: all.every(section => section.state === 'ready')};
}

export function proof(record) {
  const lines = [record.name, '展刊 ' + record.version, '来源工作稿 ' + record.from, '签发 ' + record.at];
  for (const section of record.sections) {
    lines.push('', section.title + ' · ' + section.era, section.line);
    for (const [index, item] of section.cards.entries()) {
      lines.push((index + 1) + '. ' + item.title + ' · ' + item.nickname,
        item.story, item.mode === 'image' ? '展签形式 · 图文' : '展签形式 · 文字');
      const origin = originLine(item, section.id);
      if (origin) lines.push(origin);
    }
  }
  return lines.join('\n') + '\n';
}
