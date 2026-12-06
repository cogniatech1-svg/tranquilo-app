import { describe, expect, it } from 'vitest'
import { parseMoneyInput } from '../moneyInput'

describe('parseMoneyInput', () => {
  it.each([
    ['800000', 800000],
    ['800.000', 800000],
    ['1.500.000', 1500000],
    ['1,500,000', 1500000],
    ['$ 800.000', 800000],
    ['0', 0],
  ])('lee %s', (input, expected) => {
    expect(parseMoneyInput(input)).toBe(expected)
  })

  it.each(['', 'abc', '800.00', '1.50', '-5', '1.500,000', '12 mil'])('rechaza "%s"', (input) => {
    expect(parseMoneyInput(input)).toBeNull()
  })
})
