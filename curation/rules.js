import {area, areas, publishedCard} from '../archives/collection.js';

export class RuleError extends Error {
  constructor(code, message, status = 409, details = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function requireRule(condition, code, message, status, details) {
  if (!condition) throw new RuleError(code, message, status, details);
}

const media = {none: [], text: ['text'], image: ['text', 'image']};

export function known(section) {
  const found = area(section);
  requireRule(found, 'unknown_area', '没有这个展段', 404);
  return found;
}

export function originOf(post) {
  const home = post && area(post.area);
  return home ? {id: home.id, title: home.title} : null;
}

// 借展许可按「卡片 -> 借入展段 -> 允许形态」登记，取值 text（仅文字）或 image（图文）。
export function grantFor(loans, id, section) {
  const level = loans?.[id]?.[section];
  return level === 'text' || level === 'image' ? level : null;
}

// 判断某张卡以 mode 形态放入 host 展段是否被当前授权允许。
// 原属展段沿用投稿自身授权；跨段展位必须命中借展范围，且图文借展要求原稿本身具备图文授权。
export function slotPermission(state, posts, host, pick) {
  const post = posts.get(pick?.id);
  if (!post) return {post: null, home: false, grant: null, allowed: false, reason: 'missing_card'};
  const home = post.area === host;
  const grant = home ? null : grantFor(state.loans, post.id, host);
  let allowed;
  if (home) {
    allowed = canDisplay(post, pick.mode);
  } else if (!grant) {
    allowed = false;
  } else if (pick.mode === 'text') {
    allowed = grant === 'text' || grant === 'image';
  } else {
    allowed = grant === 'image' && canDisplay(post, 'image');
  }
  let reason = null;
  if (!allowed) {
    if (home) reason = post.consent === 'none' ? 'no_consent' : 'mode_not_authorized';
    else if (!grant) reason = 'loan_closed';
    else if (pick.mode === 'image' && grant === 'text') reason = 'loan_text_only';
    else reason = 'loan_mode';
  }
  return {post, home, grant, allowed, reason};
}

export function blockerOf(section, pick, index, probe) {
  return {
    area: section.id,
    areaName: section.title,
    order: index + 1,
    id: pick.id,
    title: probe.post?.title ?? pick.id,
    mode: pick.mode,
    origin: originOf(probe.post),
    grant: probe.grant,
    reason: probe.reason,
  };
}

const blockMessages = {
  loan_closed: '借展已取消，该借展展位不再可用',
  loan_text_only: '借展范围已收紧为仅文字，图文展位受阻',
  loan_mode: '借展许可不包含所选展示方式',
  no_consent: '投稿没有公开授权',
  mode_not_authorized: '投稿没有这个展示许可',
  missing_card: '未选择有效明信片',
};

export function text(value, label, limit) {
  requireRule(typeof value === 'string', 'bad_input', '请输入' + label, 422);
  const clean = value.trim();
  requireRule(clean.length && clean.length <= limit && !/[\u0000-\u001f]/u.test(clean),
    'bad_input', label + '长度或格式有误', 422);
  return clean;
}

export function canDisplay(post, mode) {
  return Boolean(post && Object.hasOwn(media, post.consent) &&
    media[post.consent].includes(mode) && (mode !== 'image' || post.artwork));
}

export function arrange(state, posts, section, picks) {
  const spec = known(section);
  requireRule(Array.isArray(picks) && picks.length <= spec.limit, 'capacity', '展段最多三张明信片');
  const selected = new Set();
  const next = picks.map(entry => {
    requireRule(entry && typeof entry.id === 'string', 'invalid_card', '未选择有效明信片', 422);
    const probe = slotPermission(state, posts, section, entry);
    requireRule(probe.post, 'invalid_card', '未选择有效明信片', 422);
    if (!probe.home) {
      requireRule(probe.grant, 'wrong_area', '明信片属于另一展段，且未开放面向该展段的借展', 409,
        {id: entry.id, origin: probe.post.area});
    }
    requireRule(!selected.has(entry.id), 'duplicated_card', '同一张明信片只占一个展位');
    requireRule(probe.allowed, 'permission', blockMessages[probe.reason] ?? '投稿没有这个展示许可', 409,
      {id: entry.id, origin: originOf(probe.post), loaned: !probe.home, grant: probe.grant, reason: probe.reason});
    selected.add(entry.id);
    return {id: entry.id, mode: entry.mode};
  });
  const same = JSON.stringify(state.slots[section]) === JSON.stringify(next);
  requireRule(!same, 'unchanged', '排版没有变化');
  return {...state, revision: state.revision + 1, slots: {...state.slots, [section]: next}};
}

export function release(state, posts, title, version, at) {
  const name = text(title, '刊名', 56);
  const expected = areas.filter(section => state.slots[section.id].length === 0).map(item => item.id);
  requireRule(!expected.length, 'incomplete', '每个展段至少选一张明信片', 409, {areas: expected});
  const blocked = [];
  const sections = areas.map(section => ({...section, cards: state.slots[section.id].map((pick, index) => {
    const probe = slotPermission(state, posts, section.id, pick);
    if (!probe.allowed) blocked.push(blockerOf(section, pick, index, probe));
    requireRule(probe.post, 'invalid_card', '有展位指向不存在的明信片', 409, {id: pick.id});
    return publishedCard(probe.post, pick.mode);
  })}));
  requireRule(!blocked.length, 'permission', '有借展展位超出当前许可范围，请调整受阻展位后再签发', 409,
    {blocked, loanBlocked: blocked.filter(row => row.origin && row.origin.id !== row.area).length});
  return {name, version, from: state.revision, at, sections};
}

export function listOf(record) {
  const {name, version, at, from} = record;
  return {name, version, at, from, sections: record.sections.map(({id, title, line, era, cards}) =>
    ({id, title, line, era, count: cards.length}))};
}

export function publicSection(record, section) {
  known(section);
  const found = record.sections.find(item => item.id === section);
  const {cards, ...overview} = found;
  return {version: record.version, ...overview, cards: cards.map(({id, title, nickname, mode, artwork, origin}) =>
    ({id, title, nickname, mode, origin: origin ?? null, loaned: Boolean(origin && origin.id !== section),
      tile: artwork && mode === 'image' ? '/api/art/' + artwork + '/tile.png' : null}))};
}

export function publicCard(record, section, id) {
  known(section);
  const source = record.sections.find(candidate => candidate.id === section).cards.find(item => item.id === id);
  requireRule(source, 'not_exhibited', '这一刊的展段没有该明信片', 404);
  const {artwork, ...copy} = source;
  return {...copy, section, version: record.version, origin: copy.origin ?? null,
    loaned: Boolean(copy.origin && copy.origin.id !== section),
    artwork: artwork && source.mode === 'image' ? '/api/art/' + artwork + '/detail.png' : null};
}

export function canFetchArtwork(record, key) {
  return record.sections.some(section => section.cards.some(card => card.artwork === key));
}
