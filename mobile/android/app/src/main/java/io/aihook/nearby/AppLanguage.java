package io.aihook.nearby;

import java.util.Locale;

enum AppLanguage {
    SYSTEM(""), CHINESE("zh-CN"), ENGLISH("en");

    final String tag;

    AppLanguage(String tag) { this.tag = tag; }

    static AppLanguage fromTag(String tag) {
        return switch (Locale.forLanguageTag(tag).getLanguage()) {
            case "zh" -> CHINESE;
            case "en" -> ENGLISH;
            default -> SYSTEM;
        };
    }

    Locale resolve(Locale system) {
        boolean chinese = this == CHINESE || (this == SYSTEM && "zh".equals(system.getLanguage()));
        return chinese ? Locale.SIMPLIFIED_CHINESE : Locale.US;
    }
}
