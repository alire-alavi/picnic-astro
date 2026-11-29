import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAmounts, formatPrice, multiplyAmount } from '../src/lib/money.ts';

test('adds a delivery rate to a subtotal at the maximum stored decimal scale', () => {
  assert.equal(
    addAmounts('9007199254740993.100000000000000000000000000001', '0.2'),
    '9007199254740993.300000000000000000000000000001',
  );
  assert.equal(addAmounts('0.8', '0.2'), '1');
});

test('formats every digit of a fixed decimal amount for the checkout', () => {
  assert.equal(
    formatPrice('9007199254740993.300000000000000000000000000001'),
    '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳٫۳۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱',
  );
});

test('keeps cart line totals exact for decimal and exponential prices', () => {
  assert.equal(multiplyAmount('9007199254740993.00001', 3), '27021597764222979.00003');
  assert.equal(multiplyAmount('1.25e-10', 2), '0.00000000025');
  assert.equal(formatPrice(multiplyAmount('0.0001', 3)), '۰٫۰۰۰۳');
});
