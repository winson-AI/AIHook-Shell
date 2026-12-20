package io.aihook.nearby;

import java.io.File;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;

public final class LanguageChecks {
    private static void check(boolean condition, String detail) {
        if (!condition) throw new AssertionError(detail);
    }

    private static Map<String, String> load(String folder) throws Exception {
        var path = new File("app/src/main/res/" + folder + "/strings.xml");
        var strings = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(path).getElementsByTagName("string");
        Map<String, String> labels = new HashMap<>();
        for (int i = 0; i < strings.getLength(); i++) {
            Element item = (Element) strings.item(i);
            String id = item.getAttribute("name");
            String text = item.getTextContent();
            check(!text.isBlank() && labels.put(id, text) == null, id);
        }
        return labels;
    }

    private static TreeSet<String> placeholders(String text) {
        TreeSet<String> values = new TreeSet<>();
        var matcher = Pattern.compile("%[0-9]+\\$[a-z]").matcher(text);
        while (matcher.find()) values.add(matcher.group());
        return values;
    }

    public static void main(String[] args) throws Exception {
        for (String tag : new String[]{"zh-CN", "zh-Hant-TW", "zh-HK", "zh", "en-GB", "fr-FR", "ar", "und"}) {
            Locale system = Locale.forLanguageTag(tag);
            Locale expected = tag.startsWith("zh") ? Locale.SIMPLIFIED_CHINESE : Locale.US;
            check(AppLanguage.SYSTEM.resolve(system).equals(expected), tag);
            check(AppLanguage.CHINESE.resolve(system).equals(Locale.SIMPLIFIED_CHINESE), tag);
            check(AppLanguage.ENGLISH.resolve(system).equals(Locale.US), tag);
        }
        for (AppLanguage mode : AppLanguage.values())
            check(AppLanguage.fromTag(mode.tag) == mode, mode.name());
        check(AppLanguage.fromTag("ja") == AppLanguage.SYSTEM, "unknown preference");
        Map<String, String> english = load("values");
        Map<String, String> chinese = load("values-zh");
        check(english.keySet().equals(chinese.keySet()), "locale keys differ");
        for (String id : english.keySet()) {
            check(english.get(id).codePoints().noneMatch(c -> Character.UnicodeScript.of(c)
                    == Character.UnicodeScript.HAN), "Chinese in English resource " + id);
            check(placeholders(english.get(id)).equals(placeholders(chinese.get(id))), id);
        }
        System.out.println("PASS · 8 system locales × 3 choices, preference round trips and "
                + english.size() + " bilingual strings");
    }
}
