import {areas} from '../archives/collection.js';
import {canDisplay, grantFor, known, originOf, requireRule} from './rules.js';

// 借展级别：none 表示不开放/取消；text 允许借入段仅以文字出展；
// image 允许借入段以图文出展（前提是原稿本身具备图文授权）。
export const LOAN_LEVELS = ['none', 'text', 'image'];

function levelOf(value) {
  if (value === undefined || value === null || value === '' || value === 'off' || value === false) return 'none';
  if (value === 'none' || value === 'text' || value === 'image') return value;
  return null;
}

// 把多种便于调用的输入形态归一成 Map<目标展段, 级别>。
// 支持：
//   {id, scope: {lights: 'text', loop: 'none'}}
//   {id, grants: {...}} / {id, loan: {...}}
//   {id, level: 'text'|'image'|'none', targets: ['lights']}
//   {id, mode: 'text', target: 'lights'}（或 area/section 单目标）
//   {id, loan: 'text', target: 'lights'}
//   {id, scope: [{section: 'lights', mode: 'text'}, ...]}
export function normalizeScope(input, post) {
  const changes = new Map();
  const put = (target, level) => {
    const section = known(target);
    requireRule(section.id !== post.area, 'loan_home', '借展范围只面向其他展段，原属展段沿用原投稿授权', 422);
    const normalized = levelOf(level);
    requireRule(normalized, 'bad_loan_scope', '借展级别只能是不开放、仅文字或图文', 422);
    changes.set(section.id, normalized);
  };
  const putEntry = entry => {
    if (typeof entry === 'string') {
      const [target, level] = entry.split(':');
      put(target, level);
      return;
    }
    if (entry && typeof entry === 'object') {
      put(entry.target ?? entry.section ?? entry.area ?? entry.to ?? entry.id,
        entry.level ?? entry.mode ?? entry.loan ?? entry.type);
    }
  };

  const map = input.scope ?? input.grants ?? input.loan;
  if (Array.isArray(map)) {
    for (const entry of map) putEntry(entry);
    return changes;
  }
  if (map && typeof map === 'object') {
    for (const [target, level] of Object.entries(map)) put(target, level);
    return changes;
  }

  const shorthand = input.level ?? input.mode ?? (typeof input.loan === 'string' ? input.loan : undefined);
  if (shorthand !== undefined) {
    const level = levelOf(shorthand);
    requireRule(level, 'bad_loan_scope', '借展级别只能是不开放、仅文字或图文', 422);
    const rawTargets = input.targets ?? (input.target ?? input.section ?? input.area);
    let targets;
    if (Array.isArray(rawTargets)) targets = rawTargets;
    else if (typeof rawTargets === 'string' && rawTargets.trim()) targets = [rawTargets.trim()];
    else targets = areas.filter(section => section.id !== post.area).map(section => section.id);
    for (const target of targets) put(target, level);
    return changes;
  }

  requireRule(false, 'bad_loan_scope', '请提交面向展段的借展范围', 422);
  return changes;
}

// 登记、收紧或取消一张卡片面向其他展段的借展范围。
// 这是对工作稿借展登记的修订：返回带新版本号的 state，由提交流程统一持久化与幂等办理。
export function applyLoan(state, posts, input) {
  requireRule(input && typeof input.id === 'string' && /^[\w-]{1,80}$/u.test(input.id),
    'bad_loan', '未选择需要登记借展的明信片', 422);
  const post = posts.get(input.id);
  requireRule(post, 'unknown_card', '没有这张明信片，无法登记借展', 404);
  const changes = normalizeScope(input, post);

  const current = {...(state.loans?.[post.id] ?? {})};
  for (const [target, level] of changes) {
    if (level === 'none') {
      delete current[target];
      continue;
    }
    requireRule(post.consent !== 'none', 'loan_without_consent',
      '这封投稿没有任何公开授权，不能通过借展进入任何公开面', 409, {id: post.id});
    if (level === 'image') {
      requireRule(canDisplay(post, 'image'), 'loan_permission',
        '原稿仅获文字授权或没有图样，不能向其他展段开放图文借展', 409, {id: post.id, origin: post.area});
    }
    current[target] = level;
  }

  const cleaned = Object.fromEntries(Object.entries(current)
    .filter(([, level]) => level === 'text' || level === 'image'));
  const loans = {...(state.loans ?? {})};
  if (Object.keys(cleaned).length) loans[post.id] = cleaned;
  else delete loans[post.id];

  return {...state, revision: state.revision + 1, loans};
}

// 工作台「跨段借展」总览：每张已有明信片及其对各其他展段的当前级别。
export function loanBoard(state, posts) {
  return {
    revision: state.revision,
    areas,
    cards: [...posts.values()].map(post => ({
      id: post.id,
      title: post.title,
      nickname: post.nickname,
      story: post.story,
      consent: post.consent,
      home: originOf(post),
      imageAuthorized: canDisplay(post, 'image'),
      grants: Object.fromEntries(areas
        .filter(section => section.id !== post.area)
        .map(section => [section.id, grantFor(state.loans, post.id, section.id) ?? 'none'])),
    })),
  };
}

// 选片抽屉中一张可借卡片的条目形态。
export function loanEntry(post, loans, host) {
  const grant = grantFor(loans, post.id, host);
  if (!grant) return null;
  return {
    origin: originOf(post),
    grant,
    modes: grant === 'image' && canDisplay(post, 'image') ? ['image', 'text'] : ['text'],
  };
}
