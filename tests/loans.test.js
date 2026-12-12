import assert from 'node:assert/strict';
import {test} from 'node:test';
import {artKey} from '../archives/art.js';
import {indexOf} from '../curation/index.js';
import {proof} from '../curation/preview.js';
import {publicCard, publicSection} from '../curation/rules.js';
import {api, desk} from './helpers.js';

test('loan scope can be registered, tightened per target and cancelled with x-edit replay', t => {
  const ledger = desk(t);
  assert.deepEqual(ledger.draft().loans, {});

  const first = ledger.commit('loan', 'loan-register-1',
    {revision: 0, id: 'north-gate', scope: {lights: 'text'}});
  assert.equal(first.revision, 1);
  assert.equal(first.replay, false);
  assert.equal(first.loan.grants.lights, 'text');
  assert.deepEqual(ledger.draft().loans['north-gate'], {lights: 'text'});

  const replay = ledger.commit('loan', 'loan-register-1',
    {revision: 0, id: 'north-gate', scope: {lights: 'text'}});
  assert.deepEqual(replay, {...first, replay: true});

  assert.throws(() => ledger.commit('loan', 'loan-register-1',
    {revision: 0, id: 'north-gate', scope: {lights: 'image'}}),
    error => error.code === 'duplicate_request');

  ledger.commit('loan', 'loan-tighten-1',
    {revision: 1, id: 'north-gate', scope: {lights: 'image', loop: 'text'}});
  assert.deepEqual(ledger.draft().loans['north-gate'], {lights: 'image', loop: 'text'});

  ledger.commit('loan', 'loan-narrow-1',
    {revision: 2, id: 'north-gate', scope: {lights: 'text'}});
  assert.deepEqual(ledger.draft().loans['north-gate'], {lights: 'text', loop: 'text'});

  ledger.commit('loan', 'loan-cancel-one',
    {revision: 3, id: 'north-gate', scope: {lights: 'none'}});
  assert.deepEqual(ledger.draft().loans['north-gate'], {loop: 'text'});

  const cancelAll = ledger.commit('loan', 'loan-cancel-all',
    {revision: 4, id: 'north-gate', level: 'none'});
  assert.equal(cancelAll.revision, 5);
  assert.equal(ledger.draft().loans['north-gate'], undefined);

  // 无公开授权的卡片不能开放任何借展；失败不推进版本、不占用办理编号。
  assert.throws(() => ledger.commit('loan', 'loan-bad',
    {revision: 5, id: 'ties', scope: {lights: 'text'}}),
    error => error.code === 'loan_without_consent' && error.status === 409);
  assert.equal(ledger.draft().revision, 5);
  const recovered = ledger.commit('loan', 'loan-bad',
    {revision: 5, id: 'chalk', level: 'text', targets: ['lights']});
  assert.equal(recovered.revision, 6);
  assert.deepEqual(ledger.draft().loans.chalk, {lights: 'text'});

  // 仅文字授权的原稿不能登记图文借展。
  assert.throws(() => ledger.commit('loan', 'loan-chalk-image',
    {revision: 6, id: 'chalk', scope: {lights: 'image'}}),
    error => error.code === 'loan_permission');
  assert.equal(ledger.draft().revision, 6);

  // 输入边界。
  assert.throws(() => ledger.commit('loan', 'loan-bad-target',
    {revision: 6, id: 'north-gate', scope: {nowhere: 'text'}}),
    error => error.code === 'unknown_area');
  assert.throws(() => ledger.commit('loan', 'loan-home-target',
    {revision: 6, id: 'north-gate', scope: {stands: 'text'}}),
    error => error.code === 'loan_home' && error.status === 422);
  assert.throws(() => ledger.commit('loan', 'loan-bad-level',
    {revision: 6, id: 'north-gate', scope: {lights: 'video'}}),
    error => error.code === 'bad_loan_scope' && error.status === 422);
  assert.throws(() => ledger.commit('loan', 'loan-no-scope',
    {revision: 6, id: 'north-gate'}), error => error.code === 'bad_loan_scope');
  assert.throws(() => ledger.commit('loan', '',
    {revision: 6, id: 'north-gate', scope: {lights: 'text'}}),
    error => error.code === 'missing_key' && error.status === 400);
  assert.throws(() => ledger.commit('loan', 'loan-no-revision',
    {id: 'north-gate', scope: {lights: 'text'}}),
    error => error.code === 'bad_revision' && error.status === 400);
});

test('cross-section layout only accepts granted media shapes and still enforces three booths and uniqueness', t => {
  const ledger = desk(t);

  assert.throws(() => ledger.commit('layout', 'layout-no-grant',
    {revision: 0, area: 'lights', picks: [{id: 'north-gate', mode: 'text'}]}),
    error => error.code === 'wrong_area');

  ledger.commit('loan', 'grant-text-lights',
    {revision: 0, id: 'north-gate', scope: {lights: 'text'}});

  assert.throws(() => ledger.commit('layout', 'layout-image-denied', {
    revision: 1, area: 'lights',
    picks: [{id: 'dusk', mode: 'image'}, {id: 'north-gate', mode: 'image'}],
  }), error => error.code === 'permission' && error.details.reason === 'loan_text_only');

  const accepted = ledger.commit('layout', 'layout-text-loan', {
    revision: 1, area: 'lights',
    picks: [{id: 'dusk', mode: 'image'}, {id: 'north-gate', mode: 'text'}],
  });
  assert.equal(accepted.revision, 2);

  const tray = ledger.catalogue('lights');
  const loanRow = tray.entries.find(entry => entry.id === 'north-gate');
  assert.ok(loanRow);
  assert.equal(loanRow.loan.grant, 'text');
  assert.deepEqual(loanRow.modes, ['text']);
  assert.equal(loanRow.loan.origin.id, 'stands');
  assert.ok(tray.entries.some(entry => entry.id === 'dusk'));
  assert.equal(tray.entries.filter(entry => entry.loan).length, 1);

  assert.throws(() => ledger.commit('layout', 'layout-duplicate-loan', {
    revision: 2, area: 'lights',
    picks: [{id: 'north-gate', mode: 'text'}, {id: 'north-gate', mode: 'text'}],
  }), error => error.code === 'duplicated_card');

  assert.throws(() => ledger.commit('layout', 'layout-over-capacity', {
    revision: 2, area: 'lights',
    picks: [
      {id: 'dusk', mode: 'image'}, {id: 'eaves', mode: 'image'},
      {id: 'ribbon', mode: 'text'}, {id: 'north-gate', mode: 'text'},
    ],
  }), error => error.code === 'capacity');

  const three = ledger.commit('layout', 'layout-three-with-loan', {
    revision: 2, area: 'lights',
    picks: [
      {id: 'dusk', mode: 'image'}, {id: 'ribbon', mode: 'text'}, {id: 'north-gate', mode: 'text'},
    ],
  });
  assert.equal(three.revision, 3);
  assert.equal(ledger.proof().sections.find(section => section.id === 'lights').count, 3);

  // 原属展段的来信簿与卡片身份保持不变：借入段来信簿查不到该卡，原属段仍可查阅并带出借展登记。
  assert.throws(() => ledger.letter('lights', 'north-gate'),
    error => error.code === 'missing_letter');
  const homeLetter = ledger.letter('stands', 'north-gate');
  assert.equal(homeLetter.area, 'stands');
  assert.equal(homeLetter.loans.lights, 'text');
});

test('loan tightening blocks staged booths at release while issued editions stay frozen', t => {
  const ledger = desk(t);

  // 0 -> 1：先向 lights 开放 north-gate 的图文借展。
  ledger.commit('loan', 'scenario-grant-image',
    {revision: 0, id: 'north-gate', scope: {lights: 'image'}});
  // 1 -> 2：策展员 A 把图文借展卡排入 lights 在编稿。
  ledger.commit('layout', 'scenario-a-lights', {
    revision: 1, area: 'lights',
    picks: [{id: 'dusk', mode: 'image'}, {id: 'north-gate', mode: 'image'}],
  });
  // 签发第 2 刊，含跨段图文借展。
  const issued = ledger.commit('publish', 'scenario-a-publish',
    {revision: 2, name: '跨段图文刊'});
  assert.equal(issued.volume.version, 2);

  const v2Txt = proof(ledger.volume(2));
  const v2Lights = publicSection(ledger.volume(2), 'lights');
  const v2Loan = v2Lights.cards.find(card => card.id === 'north-gate');
  assert.equal(v2Loan.mode, 'image');
  assert.equal(v2Loan.origin.id, 'stands');
  assert.equal(v2Loaned(v2Lights, 'north-gate'), true);
  assert.match(v2Loan.tile, /\/api\/art\/north-gate-[a-f0-9]{12}\/tile\.png/u);
  assert.match(v2Txt, /北门的报分声[\s\S]*展签形式 · 图文[\s\S]*原属展段 · 看台来信/u);
  assert.deepEqual(indexOf(ledger.volume(2), new URLSearchParams('section=lights&mode=image')).tally,
    {all: 2, text: 0, image: 2});
  assert.equal(ledger.artwork(artKey('north-gate')), true);

  // 另一位策展员按当前版本号编辑其他展段（loop），携带自己的 x-edit 办理编号。
  const bEdit = ledger.commit('layout', 'scenario-b-loop', {
    revision: 2, area: 'loop',
    picks: [{id: 'rounds', mode: 'image'}, {id: 'bench', mode: 'text'}],
  });
  assert.equal(bEdit.revision, 3);

  // 借展被收紧为仅文字；lights 工作稿里的图文展位仍保留为待处理条目。
  ledger.commit('loan', 'scenario-tighten-text',
    {revision: 3, id: 'north-gate', scope: {lights: 'text'}});

  const compare = ledger.proof('lights');
  const blockedRow = compare.draft.find(row => row.id === 'north-gate');
  assert.equal(blockedRow.blocked, true);
  assert.equal(blockedRow.blockReason, 'loan_text_only');
  assert.equal(blockedRow.loaned, true);
  assert.equal(blockedRow.origin.id, 'stands');
  assert.deepEqual(compare.blocked.map(row => [row.order, row.id, row.mode, row.origin.id, row.grant, row.reason]),
    [[2, 'north-gate', 'image', 'stands', 'text', 'loan_text_only']]);

  const readiness = ledger.proof();
  assert.equal(readiness.ready, false);
  assert.equal(readiness.sections.find(section => section.id === 'lights').state, 'blocked');

  // 旧版本号签发被版本闸口拒绝。
  assert.throws(() => ledger.commit('publish', 'scenario-stale-publish',
    {revision: 3, name: '过期签发'}),
    error => error.code === 'stale_draft' && error.details.revision === 4);

  // 当前版本签发仍因超范围展位被阻止，错误明细点名借展条目、原属展段与受阻展位。
  let blockedError = null;
  try {
    ledger.commit('publish', 'scenario-blocked-publish', {revision: 4, name: '超范围新刊'});
  } catch (error) {
    blockedError = error;
  }
  assert.ok(blockedError);
  assert.equal(blockedError.code, 'permission');
  assert.equal(blockedError.status, 409);
  assert.equal(blockedError.details.blocked.length, 1);
  const blocker = blockedError.details.blocked[0];
  assert.equal(blocker.area, 'lights');
  assert.equal(blocker.areaName, '亮灯以后');
  assert.equal(blocker.order, 2);
  assert.equal(blocker.id, 'north-gate');
  assert.equal(blocker.origin.id, 'stands');
  assert.equal(blocker.mode, 'image');
  assert.equal(blocker.grant, 'text');
  assert.deepEqual(ledger.bibliography().map(volume => volume.version), [2, 1]);
  assert.deepEqual(ledger.draft().slots.lights,
    [{id: 'dusk', mode: 'image'}, {id: 'north-gate', mode: 'image'}]);

  // 恢复路径：把受阻借展展位改成文字形态后签发第 3 刊。
  ledger.commit('layout', 'scenario-fix-text', {
    revision: 4, area: 'lights',
    picks: [{id: 'dusk', mode: 'image'}, {id: 'north-gate', mode: 'text'}],
  });
  const v3 = ledger.commit('publish', 'scenario-text-publish',
    {revision: 5, name: '跨段文字刊'});
  assert.equal(v3.volume.version, 3);

  const v3Loan = publicSection(ledger.volume(3), 'lights').cards.find(card => card.id === 'north-gate');
  assert.equal(v3Loan.mode, 'text');
  assert.equal(v3Loan.tile, null);
  assert.equal(v3Loan.origin.id, 'stands');
  assert.equal(publicCard(ledger.volume(3), 'lights', 'north-gate').artwork, null);
  assert.match(proof(ledger.volume(3)),
    /北门的报分声[\s\S]*展签形式 · 文字[\s\S]*原属展段 · 看台来信/u);

  // 第 3 刊签发后取消借展：新稿再次受阻，但已签发的第 2、3 刊不得被改写。
  ledger.commit('loan', 'scenario-cancel-all', {revision: 5, id: 'north-gate', level: 'none'});
  assert.throws(() => ledger.commit('publish', 'scenario-after-cancel',
    {revision: 6, name: '取消后签发'}),
    error => error.code === 'permission' && error.details.blocked[0].reason === 'loan_closed');

  assert.equal(proof(ledger.volume(2)), v2Txt);
  const v2LoanAgain = publicSection(ledger.volume(2), 'lights').cards.find(card => card.id === 'north-gate');
  assert.equal(v2LoanAgain.mode, 'image');
  assert.match(v2LoanAgain.tile, /tile\.png$/u);
  assert.deepEqual(indexOf(ledger.volume(2), new URLSearchParams('section=lights&mode=image')).tally,
    {all: 2, text: 0, image: 2});
  const v3Txt = proof(ledger.volume(3));
  assert.match(v3Txt, /展签形式 · 文字[\s\S]*原属展段 · 看台来信/u);
  assert.equal(publicCard(ledger.volume(3), 'lights', 'north-gate').artwork, null);

  const v1Home = publicSection(ledger.volume(1), 'stands').cards.find(card => card.id === 'north-gate');
  assert.equal(v1Home.origin.id, 'stands');
  assert.match(v1Home.tile, /tile\.png$/u);
  assert.equal(ledger.artwork(artKey('north-gate')), true);
});

function v2Loaned(section, id) {
  return section.cards.find(card => card.id === id)?.loaned === true;
}

test('loan input accepts flat shorthand and array scope shapes', t => {
  const ledger = desk(t);
  ledger.commit('loan', 'shape-flat', {revision: 0, id: 'chalk', target: 'lights', mode: 'text'});
  assert.deepEqual(ledger.draft().loans.chalk, {lights: 'text'});
  ledger.commit('loan', 'shape-string-loan', {revision: 1, id: 'bench', loan: 'text', area: 'lights'});
  assert.deepEqual(ledger.draft().loans.bench, {lights: 'text'});
  ledger.commit('loan', 'shape-array', {revision: 2, id: 'steps', scope: [
    {section: 'lights', mode: 'text'}, {target: 'loop', level: 'image'},
  ]});
  assert.deepEqual(ledger.draft().loans.steps, {lights: 'text', loop: 'image'});
});

test('loan HTTP board,办理通道与分处媒介接口按签发形态收口', async t => {
  const {origin, post, get, getJson} = await api(t);

  const board0 = await getJson('/api/loans');
  assert.equal(board0.status, 200);
  assert.equal(board0.data.revision, 0);
  const north = board0.data.cards.find(card => card.id === 'north-gate');
  assert.equal(north.home.id, 'stands');
  assert.equal(north.imageAuthorized, true);
  assert.equal(north.grants.lights, 'none');
  const chalkBoard = board0.data.cards.find(card => card.id === 'chalk');
  assert.equal(chalkBoard.imageAuthorized, false);
  assert.equal(board0.data.cards.find(card => card.id === 'ties').consent, 'none');

  const chalkLoan = await post('loan', {revision: 0, id: 'chalk', scope: {lights: 'text'}}, 'http-loan-chalk');
  assert.equal(chalkLoan.status, 201);
  assert.equal(chalkLoan.content.revision, 1);

  // 兼容独立的 /api/loans 办理入口，同样带 x-edit 幂等编号。
  const alias = await fetch(origin + '/api/loans', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-edit': 'http-loan-alias-1'},
    body: JSON.stringify({revision: 1, id: 'north-gate', scope: {lights: 'text'}}),
  });
  assert.equal(alias.status, 201);
  assert.equal((await alias.json()).revision, 2);

  const board = await getJson('/api/loans');
  assert.equal(board.data.cards.find(card => card.id === 'chalk').grants.lights, 'text');
  assert.equal(board.data.cards.find(card => card.id === 'north-gate').grants.lights, 'text');

  const badImage = await post('loan', {revision: 2, id: 'chalk', scope: {lights: 'image'}}, 'http-loan-bad-image');
  assert.equal(badImage.status, 409);
  assert.equal(badImage.content.code, 'loan_permission');

  const noKey = await fetch(origin + '/api/draft/loan', {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({revision: 2, id: 'north-gate', scope: {}}),
  });
  assert.equal(noKey.status, 400);
  assert.equal((await noKey.json()).code, 'missing_key');

  const layout = await post('layout', {
    revision: 2, area: 'lights',
    picks: [{id: 'dusk', mode: 'image'}, {id: 'chalk', mode: 'text'}, {id: 'north-gate', mode: 'text'}],
  }, 'http-loan-layout');
  assert.equal(layout.status, 201);
  assert.equal(layout.content.revision, 3);

  const published = await post('publish', {revision: 3, name: 'HTTP 跨段文字刊'}, 'http-loan-publish');
  assert.equal(published.status, 201);
  assert.equal(published.content.volume.version, 2);

  const section = await getJson('/api/volumes/2/lights');
  const chalkRow = section.data.cards.find(card => card.id === 'chalk');
  assert.equal(chalkRow.mode, 'text');
  assert.equal(chalkRow.tile, null);
  assert.equal(chalkRow.origin.id, 'stands');
  assert.equal(chalkRow.loaned, true);
  const northRow = section.data.cards.find(card => card.id === 'north-gate');
  assert.equal(northRow.mode, 'text');
  assert.equal(northRow.tile, null);
  assert.equal(northRow.origin.title, '看台来信');
  assert.ok(section.data.cards.find(card => card.id === 'dusk').tile.endsWith('/tile.png'));

  const chalkDetail = await getJson('/api/volumes/2/lights/chalk');
  assert.equal(chalkDetail.status, 200);
  assert.equal(chalkDetail.data.artwork, null);
  assert.equal(chalkDetail.data.origin.id, 'stands');
  assert.equal(chalkDetail.data.loaned, true);

  // chalk 在全库任何已签刊中都未曾图文公开：图样地址必须拒绝。
  const chalkArt = artKey('chalk');
  const hiddenArt = await getJson('/api/art/' + chalkArt + '/tile.png');
  assert.equal(hiddenArt.status, 404);
  assert.equal(hiddenArt.data.code, 'image_hidden');
  const hiddenDetail = await getJson('/api/art/' + chalkArt + '/detail.png');
  assert.equal(hiddenDetail.status, 404);

  // north-gate 因初刊在原属展段图文签发，全局图样仍可访问；借入段文字形态不提供任何媒体 URL。
  const northArt = await get('/api/art/' + artKey('north-gate') + '/detail.png');
  assert.equal(northArt.status, 200);

  const txt = await (await get('/api/volumes/2.txt')).text();
  assert.match(txt, /2\. 木牌上的白线 · 晚栎[\s\S]*?展签形式 · 文字[\s\S]*?原属展段 · 看台来信/u);
  assert.match(txt, /3\. 北门的报分声 · 木铃[\s\S]*?展签形式 · 文字[\s\S]*?原属展段 · 看台来信/u);

  const index = await getJson('/api/index/2?section=lights&q=');
  const chalkIndexRow = index.data.rows.find(row => row.id === 'chalk');
  assert.equal(chalkIndexRow.area, 'lights');
  assert.equal(chalkIndexRow.areaName, '亮灯以后');
  assert.equal(chalkIndexRow.origin.id, 'stands');
  assert.equal(chalkIndexRow.originName, '看台来信');
  assert.equal(chalkIndexRow.loaned, true);
  assert.deepEqual(index.data.tally, {all: 3, text: 2, image: 1});
});
