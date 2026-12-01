/**
 * Автотесты ядра. Запуск из корня репозитория: node web/tests/run-tests.js
 * Данные (fixture.json) выгружены из базы данных: ответ api.php?action=knowledge.
 * 1) механизм вывода совпадает с программой kb/js/2_knowledge_base.js;
 * 2) анализатор правил выдаёт ожидаемые замечания;
 * 3) экспорт формирует корректный SQL.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WEB = path.resolve(__dirname, '..');
const ROOT = path.resolve(WEB, '..');
['utils', 'config', 'conditions', 'knowledge-base', 'inference', 'analysis', 'storage', 'export', 'api']
  .forEach((name) => require(path.join(WEB, 'public_html', 'js', 'core', `${name}.js`)));
const CM = globalThis.CareerMatch;
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture.json'), 'utf8'));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}\n       ${error.message}`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------
// Эталон: программа базы знаний без блока печати в консоль
// ---------------------------------------------------------------------
const referenceSource = fs.readFileSync(path.join(ROOT, 'kb', 'js', '2_knowledge_base.js'), 'utf8');
const reference = vm.createContext({});
vm.runInContext(`${referenceSource.slice(0, referenceSource.indexOf('// ---------- Запуск ----------'))}
  this.recommend = recommend; this.validateUser = validateUser; this.USERS = USERS;`, reference);

const kb = CM.KnowledgeBase.fromServer(FIXTURE);
const engine = new CM.InferenceEngine(kb);

function sameResult(profile) {
  const expected = reference.recommend(profile).rows;
  const actual = engine.recommend(profile).rows;
  expected.forEach((row, i) => {
    const got = actual[i];
    const where = `${profile.skills} / ${row.title}`;
    assert.equal(got.title, row.title, where);
    assert.equal(got.score, row.score, `${where}: балл`);
    assert.equal(got.matched, row.matched, `${where}: matched`);
    assert.equal(got.filtered, row.filtered, `${where}: filtered`);
    assert.equal(got.rank, row.rank_pos, `${where}: место`);
    assert.equal(got.reason, row.reason, `${where}: причина`);
  });
}

console.log('Механизм вывода');
test('тестовые пользователи совпадают с 2_knowledge_base.js', () => kb.testUsers.forEach(sameResult));
test('Иван: Python Developer 93,3333, место 1', () => {
  const row = engine.recommend(kb.testUsers[0]).rows.find((r) => r.title === 'Python Developer');
  assert.equal(row.score, 93.3333);
  assert.equal(row.rank, 1);
});
test('Анна: Junior 100, Data Analyst 98,3333', () => {
  const rows = engine.recommend(kb.testUsers[1]).rows;
  assert.equal(rows.find((r) => r.title === 'Junior Python Developer').score, 100);
  assert.equal(rows.find((r) => r.title === 'Data Analyst').score, 98.3333);
});
test('5000 случайных анкет совпадают с 2_knowledge_base.js', () => {
  let seed = 42;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const spellings = kb.skillTerms().map((t) => t.term).concat(['Tableau', 'Kotlin', '']);
  const levels = kb.educationCodes();
  for (let i = 0; i < 5000; i += 1) {
    const skills = spellings.filter(() => random() < 0.25).join(random() < 0.5 ? ', ' : '; ');
    sameResult({
      usr_id: i,
      exp_years: Math.floor(random() * 61),
      edu_level: levels[Math.floor(random() * levels.length)],
      sal_min: random() < 0.2 ? null : Math.floor(random() * 250) * 1000,
      skills
    });
  }
});
test('проверка ввода совпадает с VALIDATIONS', () => {
  const bad = { email: 'bad', exp_years: 70, edu_level: 'master', sal_min: -1 };
  assert.deepEqual(engine.validateProfile(bad).map((e) => e.message), [...reference.validateUser(bad)]);
  assert.deepEqual(engine.validateProfile(kb.testUsers[0]), []);
});

// ---------------------------------------------------------------------
console.log('Анализатор правил');
const analyzer = new CM.analysis.KnowledgeAnalyzer(kb);
const draft = (condition, kind, target, priority = 5) =>
  ({ rul_id: 99, name: 'Тест', condition, conclusion: `${kind}: ${target}`, priority });
const messages = (rule) => analyzer.analyzeRule(rule).map((i) => `${i.level}: ${i.message}`).join(' | ');
const expectIssue = (rule, level, fragment) => {
  const found = analyzer.analyzeRule(rule).some((i) => i.level === level && i.message.includes(fragment));
  assert.ok(found, `ожидалось ${level} «${fragment}», получено: ${messages(rule)}`);
};

test('исходная база: ошибок и замечаний нет', () => {
  const serious = analyzer.audit().filter((f) => f.level !== 'info');
  assert.deepEqual(serious, []);
});
test('исходная база: только справки о конфликтах K4-K5 и K7-K8', () => {
  const info = analyzer.audit().filter((f) => f.level === 'info').map((f) => f.ref).sort();
  assert.deepEqual(info, ['K4', 'K5', 'K7', 'K8']);
  assert.equal(analyzer.audit().filter((f) => f.level !== 'info').length, 0);
});
test('невыполнимое условие по опыту', () => expectIssue(draft('exp_years < 1 AND exp_years >= 3', 'recommend', 'Python Developer'), 'error', 'никогда не выполнится'));
test('опыт вне диапазона 0..60', () => expectIssue(draft('exp_years >= 70', 'recommend', 'QA Engineer'), 'error', 'никогда не выполнится'));
test('навык требуется и запрещается', () => expectIssue(draft('has_skill = Python AND has_skill != Python', 'recommend', 'QA Engineer'), 'error', 'одновременно требуется и запрещается'));
test('опечатка в навыке с подсказкой', () => expectIssue(draft('has_skill = Pyton', 'recommend', 'QA Engineer'), 'error', 'Возможно, имелся в виду «Python»'));
test('неизвестный факт и недопустимый оператор', () => {
  const rule = draft('level = 3 AND has_skill > SQL', 'recommend', 'QA Engineer');
  expectIssue(rule, 'error', 'Неизвестный факт «level»');
  expectIssue(rule, 'error', 'Оператор «>» нельзя');
});
test('синтаксическая ошибка', () => expectIssue(draft('опыт больше трёх', 'recommend', 'QA Engineer'), 'error', 'не разобрано'));
test('дубликат K6', () => expectIssue(draft('has_skill = Django', 'recommend', 'Python Developer', 5), 'warning', 'Дублирует правило K6'));
test('избыточно при меньшем приоритете', () => expectIssue(draft('has_skill = Django AND exp_years >= 1', 'recommend', 'Python Developer', 3), 'warning', 'Избыточно'));
test('не избыточно при большем приоритете', () => {
  const rule = draft('has_skill = Django AND exp_years >= 1', 'recommend', 'Python Developer', 9);
  assert.ok(!analyzer.analyzeRule(rule).some((i) => i.message.includes('Избыточно')), messages(rule));
});
test('конфликт при равных приоритетах', () => expectIssue(draft('has_skill = Git', 'exclude', 'Python Developer', 10), 'warning', 'при равных приоритетах'));
test('правило без влияния', () => expectIssue(draft('exp_years >= 5 AND has_skill = Django', 'recommend', 'Data Analyst', 3), 'warning', 'Никогда не повлияет'));
test('условие истинно всегда', () => expectIssue(draft('exp_years >= 0', 'recommend', 'QA Engineer'), 'warning', 'истинно для любого профиля'));
test('лишние нули и длинное название', () => {
  expectIssue(draft('exp_years >= 03', 'recommend', 'QA Engineer'), 'error', 'без лишних нулей');
  expectIssue({ ...draft('exp_years >= 3', 'recommend', 'QA Engineer'), name: 'x'.repeat(300) }, 'error', 'длиннее 255');
});
test('поправки: вне диапазона, ноль, повтор C1', () => {
  const cmp = (value, action) => ({ rul_id: 9, prof_id: 1, cond_type: 'exp_years', operator: '>=', value, action });
  assert.ok(analyzer.analyzeComparison(cmp('70', 'score += 5')).some((i) => i.level === 'error'));
  assert.ok(analyzer.analyzeComparison(cmp('3', 'score += 0')).some((i) => i.level === 'error'));
  assert.ok(analyzer.analyzeComparison(cmp('3', 'score += 2')).some((i) => i.message.includes('C1')));
});
test('навыки: дубль по написанию, чужой синоним, разделитель', () => {
  assert.ok(analyzer.analyzeSkill('python', []).some((i) => i.level === 'error'));
  assert.ok(analyzer.analyzeSkill('Tableau', ['JS']).some((i) => i.message.includes('JavaScript')));
  assert.ok(analyzer.analyzeSkill('C, C++', []).some((i) => i.level === 'error'));
  assert.deepEqual(analyzer.analyzeSkill('Tableau', ['Табло']).filter((i) => i.level === 'error'), []);
});
test('оценка влияния: правило исключает Python Developer у Ивана', () => {
  const after = kb.clone().upsertRule(draft('has_skill = Git', 'exclude', 'Python Developer', 30));
  const changes = CM.analysis.compareOutcomes(kb, after, kb.testUsers);
  assert.ok(changes.some((c) => c.who === 'ivan@mail.ru' && c.title === 'Python Developer' && c.after.status === 'отсеяна'));
});
test('оценка влияния: синоним Python только «Питон»', () => {
  const after = kb.clone().upsertSkill('Python', ['Питон']);
  const changes = CM.analysis.compareOutcomes(kb, after, kb.testUsers);
  assert.ok(changes.some((c) => c.who === 'ivan@mail.ru' && c.title === 'Python Developer' && c.after.status === 'не подходит'));
});
test('черновик не меняет исходную базу', () => {
  kb.clone().removeRule(1).upsertSkill('Tableau', []);
  assert.equal(kb.rules.length, 12);
  assert.equal(kb.skills.length, 27);
});

// ---------------------------------------------------------------------
console.log('Экспорт');
test('пустая база правил даёт корректный SQL', () => {
  const sql = CM.exporters.knowledgeBaseSql(kb.clone().removeRule(1).removeRule(2).removeRule(3).removeRule(4).removeRule(5).removeRule(6));
  assert.ok(!/VALUES\s*;/.test(sql));
  assert.ok(sql.includes('DELETE FROM KNOWLEDGE;'));
});
console.log(`\nПройдено: ${passed}${process.exitCode ? ', есть ошибки' : ', ошибок нет'}`);
