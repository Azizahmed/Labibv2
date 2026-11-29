import { describe, expect, it } from 'vitest';
import { describeInputs, validate } from '../src/schema';

const search = {
  type: 'object',
  properties: {
    query: { type: 'string', minLength: 1, maxLength: 10 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    sort: { enum: ['price', 'rating'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 2, uniqueItems: true },
  },
  required: ['query'],
  additionalProperties: false,
};

describe('validate', () => {
  it('takes an input that fits', () => {
    expect(validate(search, { query: 'cats', limit: 5, sort: 'price', tags: ['a', 'b'] })).toEqual([]);
  });

  it('says what is wrong, field by field, in words a bot can act on', () => {
    expect(validate(search, {})).toEqual(['input.query: is required']);
    expect(validate(search, { query: '' })).toEqual(['input.query: should be at least 1 characters']);
    expect(validate(search, { query: 'x', limit: 2.5 })).toEqual(['input.limit: should be integer, not 2.5']);
    expect(validate(search, { query: 'x', limit: 0 })).toEqual(['input.limit: should be 1 or more']);
    expect(validate(search, { query: 'x', sort: 'name' })).toEqual(['input.sort: should be one of "price", "rating"']);
    expect(validate(search, { query: 'x', tags: ['a', 'a'] })).toEqual(['input.tags: items should all be different']);
    expect(validate(search, { query: 'x', tags: [1] })).toEqual(['input.tags[0]: should be string, not number']);
    expect(validate(search, { query: 'x', colour: 'red' })[0]).toMatch(/^input\.colour: is not one of the inputs \(query, limit, sort, tags\)/);
    expect(validate(search, 'cats')).toEqual(['input: should be object, not string']);
  });

  it('counts characters, not UTF-16 units (Arabic and emoji)', () => {
    const s = { type: 'string', maxLength: 3 };
    expect(validate(s, 'سلم')).toEqual([]);
    expect(validate(s, '😀😀😀')).toEqual([]);
    expect(validate(s, 'سلام')).toHaveLength(1);
  });

  it('checks bounds of every draft, patterns, multiples and sizes', () => {
    expect(validate({ type: 'number', exclusiveMinimum: 0 }, 0)).toEqual(['input: should be more than 0']);
    expect(validate({ type: 'number', minimum: 0, exclusiveMinimum: true }, 0)).toEqual(['input: should be more than 0']);
    expect(validate({ type: 'number', maximum: 1, exclusiveMaximum: true }, 0.5)).toEqual([]);
    expect(validate({ type: 'number', multipleOf: 0.01 }, 1.23)).toEqual([]);
    expect(validate({ type: 'number', multipleOf: 5 }, 7)).toEqual(['input: should be a multiple of 5']);
    expect(validate({ type: 'string', pattern: '^\\d{4}$' }, '12a4')).toEqual(['input: should match the pattern ^\\d{4}$']);
    expect(validate({ type: 'object', minProperties: 1 }, {})).toEqual(['input: should have at least 1 fields']);
    expect(validate({ type: 'number' }, Number.NaN)).toHaveLength(1);
  });

  it('reads combinators, nullable, const, tuples and local $ref', () => {
    const s = {
      $defs: { money: { type: 'object', properties: { amount: { type: 'number' }, currency: { const: 'SAR' } }, required: ['amount', 'currency'] } },
      type: 'object',
      properties: {
        price: { $ref: '#/$defs/money' },
        note: { type: 'string', nullable: true },
        when: { anyOf: [{ type: 'string' }, { type: 'integer' }] },
        one: { oneOf: [{ type: 'integer' }, { type: 'number', minimum: 10 }] },
        pair: { type: 'array', prefixItems: [{ type: 'string' }, { type: 'number' }], items: false },
        not: { not: { const: 'x' } },
      },
    };
    expect(validate(s, { price: { amount: 5, currency: 'SAR' }, note: null, when: 3, one: 3, pair: ['a', 1] })).toEqual([]);
    expect(validate(s, { price: { amount: 5, currency: 'USD' } })).toEqual(['input.price.currency: should be "SAR"']);
    expect(validate(s, { when: true })).toEqual(['input.when: fits none of the forms it may take (anyOf)']);
    expect(validate(s, { one: 12 })).toEqual(['input.one: fits more than one of the forms it may take (oneOf)']);
    expect(validate(s, { pair: ['a', 1, 2] })).toEqual(['input.pair[2]: nothing is allowed here']);
    expect(validate(s, { not: 'x' })).toEqual(['input.not: is a value it may not be (not)']);
  });

  it('is lenient where a schema says nothing it knows, and safe on a schema that refers to itself', () => {
    expect(validate({ type: 'string', format: 'email' }, 'not an email')).toEqual([]);
    expect(validate({ $ref: 'https://elsewhere.example/schema.json' }, 5)).toEqual([]);
    const loop = { $ref: '#' };
    expect(validate(loop, 5)).toEqual([]);
    expect(validate(true, 5)).toEqual([]);
    expect(validate(false, 5)).toEqual(['input: nothing is allowed here']);
  });

  it('wants an object when the tool gives no schema', () => {
    expect(validate(undefined, {})).toEqual([]);
    expect(validate(undefined, [1])).toEqual(['input: should be an object']);
  });

  it('stops at 20 problems', () => {
    const many = { type: 'object', additionalProperties: false };
    const input = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]));
    expect(validate(many, input)).toHaveLength(20);
  });
});

describe('describeInputs', () => {
  it('names each input, its type and whether it is required', () => {
    expect(describeInputs(search)).toBe('query (string, required), limit (integer), sort (one of "price"/"rating"), tags (array)');
    expect(describeInputs(undefined)).toBe('no inputs');
    expect(describeInputs({ type: 'object', properties: {} })).toBe('no inputs');
  });
});
