import { en, type TKey } from './en';

export type Lang = 'en';

export const LANGUAGES: { code: Lang; label: string }[] = [
    { code: 'en', label: 'English' },
];

export function useI18n() {
    const t = (key: TKey): string => en[key] ?? key;

    return {
        lang: 'en' as Lang,
        setLang: (_lang: Lang) => {},
        t,
    };
}