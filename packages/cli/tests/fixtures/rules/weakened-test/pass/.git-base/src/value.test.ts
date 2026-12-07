import { value } from './value.ts';

it('runs', () => {
  expect(value()).toBeGreaterThan(0);
});
