// The language registry. To add a language, create its dictionary file
// next to this one and list it here. The switch in the header is built from this list.
import en from './en.js';
import ru from './ru.js';

export const LOCALES = { en, ru };
export const FALLBACK = 'en';
