import { parseRecord, sameValue, serializeRecord } from './sync-record';
import { expense, newId } from './testing/fake-device';

describe('sync records', () => {
  it('travel without their id and get it back', () => {
    const record = expense(newId(), { future: ['kept'] });
    const text = serializeRecord(record, ['m']);
    expect(text).not.toContain(record.id);
    expect(parseRecord(record.id, text)).toEqual({
      type: 'record',
      record,
      marks: ['m'],
    });
  });

  it('are told apart from newer and broken ones', () => {
    expect(parseRecord('id', '{"format":2}')).toEqual({
      type: 'newer',
      format: 2,
    });
    for (const text of ['', 'null', '[]', '{}', '{"format":1}', '"x"']) {
      expect(parseRecord('id', text).type).toBe('unreadable');
    }
  });

  it('compare as JSON does', () => {
    expect(sameValue({ a: 1, b: { c: [2] } }, { b: { c: [2] }, a: 1 })).toBe(
      true,
    );
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue([1, 2], [2, 1])).toBe(false);
    expect(sameValue([], {})).toBe(false);
    expect(sameValue(null, {})).toBe(false);
  });
});
