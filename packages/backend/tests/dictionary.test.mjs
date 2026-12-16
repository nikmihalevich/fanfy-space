import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createMatcher,
  displayName,
  searchKey,
} from '../dist/dictionary/matching.js';
import { readDictionarySeed } from '../dist/dictionary/seed.js';

test('стартовые словари: объём, языки и привязка старых меток без дублей', async () => {
  const entries = await readDictionarySeed();
  const tags = entries.filter((entry) => entry.kind === 'tag');
  const fandoms = entries.length - tags.length;
  assert.ok(tags.length >= 100 && tags.length <= 150);
  assert.ok(fandoms >= 100 && fandoms <= 200);
  const match = createMatcher(entries);
  for (const text of [
    'Путешествия во времени',
    'Time Travel',
    'Viajes en el tiempo',
    'Viagem no tempo',
  ]) {
    assert.deepEqual(match('tag', text), {
      status: 'matched',
      id: 'tag:time-travel',
    });
  }
  assert.deepEqual(match('fandom', 'ГП'), {
    status: 'matched',
    id: 'fandom:harry-potter',
  });
  assert.deepEqual(
    match('fandom', 'Гарри Поттер и Проклятое дитя').status,
    'unknown',
  );
});

const entry = {
  id: 'one',
  kind: 'fandom',
  name: 'Star Wars',
  translations: { ru: 'Звёздные войны', en: 'Star Wars' },
  aliases: ['SW', 'La guerra de las galaxias'],
};

test('переводы, синонимы и варианты регистра ведут к одному ID своего типа', () => {
  const match = createMatcher([entry, { ...entry, kind: 'tag', id: 'two' }]);
  for (const value of [' star  WARS ', 'ЗВЁЗДНЫЕ\tВОЙНЫ', 'sw']) {
    assert.deepEqual(match('fandom', value), { status: 'matched', id: 'one' });
    assert.deepEqual(match('tag', value), { status: 'matched', id: 'two' });
  }
  assert.equal(displayName(entry, 'ru'), 'Звёздные войны');
  assert.equal(displayName(entry, 'pt-BR'), 'Star Wars');
});

test('совпадение по поиску не подменяет точное сопоставление', () => {
  const match = createMatcher([entry]);
  assert.equal(searchKey(' ЗВЕЗДНЫЕ войны'), searchKey('звёздные  войны'));
  for (const value of ['Звездные войны', 'Star War', 'Stаr Wars']) {
    assert.equal(match('fandom', value).status, 'unknown');
  }
  assert.equal(match('fandom', '\n ').status, 'empty');
});

test('одинаковый перевод двух значений нельзя разрешить порядком загрузки', () => {
  const other = { ...entry, name: 'SW', id: 'two', aliases: [] };
  for (const entries of [
    [entry, other],
    [other, entry],
  ]) {
    const match = createMatcher(entries);
    for (const key of ['sw', 'звёздные войны']) {
      assert.deepEqual(match('fandom', key), {
        status: 'ambiguous',
        key,
        candidates: ['one', 'two'],
      });
    }
  }
});
