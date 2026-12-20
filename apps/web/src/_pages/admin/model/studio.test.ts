import { expect, it } from 'vitest';
import { catalogLink, estimate, type Model } from './studio';
import { route } from './navigation';

const model: Model = {
  id: 'test',
  remote: 'lab/model',
  name: 'Остров',
  provider: 'polza',
  description: '',
  developer: 'lab',
  input: '0.000000000001',
  output: '0.000001',
  context: 32768,
  max: 512,
  features: [],
  scenarios: [],
  stats: null,
  chosen: true,
  available: true,
  blocked: null,
};
it('калькулятор сохраняет малые цены и не подменяет неизвестный тариф нулём', () => {
  expect(estimate(model, 1, 1, 1000)).toBe('0.001000001');
  expect(estimate(model, 0, 0)).toBe('0');
  expect(estimate({ ...model, input: null }, 0, 0)).toBe('—');
  expect(estimate(model, -1, 0)).toBe('—');
});
it('явный переход из карточки сохраняет фильтр, у каждой вкладки свой маршрут', () => {
  expect(catalogLink('polza')).toBe(
    '/admin/models/?list=catalog&provider=polza',
  );
  for (const tab of ['models', 'providers', 'scenarios', 'testing', 'prompts'])
    expect(route(`/admin/${tab}/`, '').query?.section).toBe(tab);
});
