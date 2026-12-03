export interface LanguageOption {
  code: string;
  name: string;
  flag: string;
}

export const SOURCE_LANGUAGES: LanguageOption[] = [
  { code: "auto", name: "Phát hiện ngôn ngữ", flag: "🌐" },
  { code: "ja", name: "Tiếng Nhật", flag: "🇯🇵" },
  { code: "ko", name: "Tiếng Hàn", flag: "🇰🇷" },
  { code: "zh", name: "Tiếng Trung", flag: "🇨🇳" },
  { code: "en", name: "Tiếng Anh", flag: "🇬🇧" },
  { code: "vi", name: "Tiếng Việt", flag: "🇻🇳" },
  { code: "fr", name: "Tiếng Pháp", flag: "🇫🇷" },
  { code: "de", name: "Tiếng Đức", flag: "🇩🇪" },
  { code: "es", name: "Tiếng Tây Ban Nha", flag: "🇪🇸" },
  { code: "ru", name: "Tiếng Nga", flag: "🇷🇺" },
  { code: "th", name: "Tiếng Thái", flag: "🇹🇭" },
  { code: "id", name: "Tiếng Indonesia", flag: "🇮🇩" },
];

export const TARGET_LANGUAGES: LanguageOption[] = [
  { code: "vi", name: "Tiếng Việt", flag: "🇻🇳" },
  { code: "en", name: "Tiếng Anh", flag: "🇬🇧" },
  { code: "ko", name: "Tiếng Hàn", flag: "🇰🇷" },
  { code: "ja", name: "Tiếng Nhật", flag: "🇯🇵" },
  { code: "zh", name: "Tiếng Trung", flag: "🇨🇳" },
  { code: "fr", name: "Tiếng Pháp", flag: "🇫🇷" },
  { code: "de", name: "Tiếng Đức", flag: "🇩🇪" },
  { code: "es", name: "Tiếng Tây Ban Nha", flag: "🇪🇸" },
  { code: "ru", name: "Tiếng Nga", flag: "🇷🇺" },
  { code: "th", name: "Tiếng Thái", flag: "🇹🇭" },
  { code: "id", name: "Tiếng Indonesia", flag: "🇮🇩" },
];

export const SUPPORTED_LANGUAGES = SOURCE_LANGUAGES;

export function getLanguageName(code: string): string {
  const found = SOURCE_LANGUAGES.find((l) => l.code === code) || TARGET_LANGUAGES.find((l) => l.code === code);
  return found ? found.name : code.toUpperCase();
}
