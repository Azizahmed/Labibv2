/** The digits typed or pasted into a code's field: six at most, a space or a dash left out, Arabic digits as Latin ones. */
export const digitsOf = (typed: string): string =>
  typed.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, '').slice(0, 6);
