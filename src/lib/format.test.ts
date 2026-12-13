import { describe, expect, it } from 'vitest';
import { groupNairaInText } from './format';

describe('groupNairaInText', () => {
  it('groups amounts the server wrote without separators', () => {
    expect(groupNairaInText('Ada applied to borrow ₦200000.00 over 3 months.')).toBe('Ada applied to borrow ₦200,000.00 over 3 months.');
    expect(groupNairaInText('Fee: ₦2000 → ₦15000')).toBe('Fee: ₦2,000 → ₦15,000');
    expect(groupNairaInText('₦1234567.5 left')).toBe('₦1,234,567.5 left');
  });

  it('puts the minus sign before the naira sign', () => {
    expect(groupNairaInText('Balance ₦-1500.00')).toBe('Balance -₦1,500.00');
    expect(groupNairaInText('₦-12.00')).toBe('-₦12.00');
  });

  it('leaves grouped, small and unrelated figures alone', () => {
    expect(groupNairaInText('₦200,000.00 and ₦950.00')).toBe('₦200,000.00 and ₦950.00');
    expect(groupNairaInText('Reference 123456789, 12 weeks')).toBe('Reference 123456789, 12 weeks');
  });
});
