// LABIB: a fresh Labib opens in Arabic (lib/i18n.ts); the window's tests that draw in a DOM read AppuBot's English words, so
// they start as a person who chose English does. A test that sets the language itself still does.
if (typeof document !== 'undefined') localStorage.setItem('appubot:language', 'en');
