/**
 * Monto escrito a mano en un formulario. Admite separador de miles con punto o coma
 * ("1.500.000", "1,500,000", "$ 800.000"). Devuelve null si no es un entero claro:
 * mejor rechazar "800.00" que guardar un monto distinto al que la persona quiso.
 */
export function parseMoneyInput(input: string): number | null {
  const text = input.trim().replace(/^\$\s*/, '')
  if (!/^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/.test(text)) return null
  const value = Number(text.replace(/[.,]/g, ''))
  return Number.isSafeInteger(value) ? value : null
}
