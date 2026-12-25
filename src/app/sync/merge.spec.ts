import { mergeRecord } from './merge';
import { SyncRecord } from './sync-record';
import { expense } from './testing/fake-device';

const base = expense('x');
const gone: SyncRecord = {
  id: 'x',
  kind: 'expense',
  format: 1,
  deleted: true,
};
const twenty = { amount: 2000, shares: { ada: 1000, ben: 1000 } };
const uneven = { shares: { ada: 900, ben: 100 } };

function merge(
  local: Record<string, unknown>,
  incoming: Record<string, unknown>,
  sent: SyncRecord[] = [],
) {
  return mergeRecord({
    base,
    local: { ...base, ...local },
    incoming: { ...base, ...incoming },
    sent,
  });
}

describe('mergeRecord', () => {
  it('combines changes to different fields', () => {
    expect(merge({ note: 'tea' }, twenty)).toEqual({
      ...base,
      ...twenty,
      note: 'tea',
    });
    expect(merge(twenty, { note: 'tea' })).toEqual({
      ...base,
      ...twenty,
      note: 'tea',
    });
  });

  it('takes the incoming value of a field changed on both sides', () => {
    expect(merge({ note: 'tea' }, { note: 'milk' })['note']).toBe('milk');
  });

  it('keeps amount, shares and payer of one side together', () => {
    expect(merge(uneven, twenty)).toEqual({ ...base, ...twenty });
    expect(merge(twenty, uneven)).toEqual({ ...base, ...uneven });
    expect(merge({ payer: 'ben' }, twenty)).toEqual({ ...base, ...twenty });
    expect(merge({ ...uneven, payer: 'ben' }, { note: 'tea' })).toEqual({
      ...base,
      ...uneven,
      payer: 'ben',
      note: 'tea',
    });
  });

  it('carries fields it does not know, and removals', () => {
    expect(merge({ extra: 1 }, { other: [2] })).toEqual({
      ...base,
      extra: 1,
      other: [2],
    });
    expect('note' in merge({ note: undefined }, {})).toBe(false);
  });

  it('lets an edit win against a deletion, on either side', () => {
    const edited = { ...base, note: 'tea' };
    expect(mergeRecord({ base, local: edited, incoming: gone })).toEqual(
      edited,
    );
    expect(mergeRecord({ base, local: gone, incoming: edited })).toEqual(
      edited,
    );
  });

  it('deletes what the other side left alone', () => {
    expect(mergeRecord({ base, local: base, incoming: gone })).toEqual(gone);
    expect(mergeRecord({ base, local: gone, incoming: base })).toEqual(gone);
    expect(mergeRecord({ base, local: gone, incoming: gone })).toEqual(gone);
  });

  it('knows its own values again in what builds on a lost push', () => {
    const sent = [{ ...base, ...twenty }];
    const incoming = { ...twenty, note: 'milk' };
    const thirty = { amount: 3000, shares: { ada: 1500, ben: 1500 } };
    expect(merge(thirty, incoming, sent)).toEqual({
      ...base,
      ...thirty,
      note: 'milk',
    });
    // changed back since
    expect(merge({}, incoming, sent)).toEqual({ ...base, note: 'milk' });
  });
});
