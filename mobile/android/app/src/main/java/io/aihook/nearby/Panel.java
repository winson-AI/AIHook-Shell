package io.aihook.nearby;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.LocaleManager;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;
import android.os.LocaleList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import java.util.Locale;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

abstract class Panel extends Activity {
    static final int LILAC = 0xFFCCB9FF, MINT = 0xFF93E4D1, ERROR = 0xFFFFADBE,
            DARK = 0xFF11101A, SOFT = 0xFF312C46, INK = 0xFFF9F6FF, SUB = 0xFFBBB6D1;
    LinearLayout content;
    TextView status;
    ScrollView scroll;

    private Button languagePicker;
    private AppLanguage choice;
    private Resources translated;
    Locale language;

    private SharedPreferences preferences() {
        return getSharedPreferences("appearance", MODE_PRIVATE);
    }

    private AppLanguage readLanguage() {
        String saved = preferences().getString("language", "");
        if (Build.VERSION.SDK_INT < 33) return AppLanguage.fromTag(saved);
        LocaleManager manager = getSystemService(LocaleManager.class);
        LocaleList current = manager.getApplicationLocales();
        if (!saved.isEmpty()) {
            // Migrate a pre-Android 13 preference once, without overriding a system selection.
            if (current.isEmpty()) {
                current = LocaleList.forLanguageTags(saved);
                manager.setApplicationLocales(current);
            }
            preferences().edit().remove("language").apply();
        }
        return current.isEmpty() ? AppLanguage.SYSTEM : AppLanguage.fromTag(current.get(0).toLanguageTag());
    }

    private void setLanguage(AppLanguage next) {
        if (next == choice) return;
        if (Build.VERSION.SDK_INT >= 33) {
            getSystemService(LocaleManager.class).setApplicationLocales(LocaleList.forLanguageTags(next.tag));
        } else preferences().edit().putString("language", next.tag).apply();
        applyLanguage(next);
    }

    private String[] languageOptions() {
        return new String[]{tr(R.string.language_system), "简体中文", "English"};
    }

    private void chooseLanguage() {
        new AlertDialog.Builder(this)
                .setTitle(tr(R.string.language))
                .setSingleChoiceItems(languageOptions(), choice.ordinal(), (dialog, position) -> {
                    dialog.dismiss();
                    setLanguage(AppLanguage.values()[position]);
                })
                .setNegativeButton(tr(R.string.cancel), null)
                .show();
    }

    private void applyLanguage(AppLanguage next) {
        Locale previous = language;
        choice = next;
        LocaleList system = Build.VERSION.SDK_INT >= 33
                ? getSystemService(LocaleManager.class).getSystemLocales()
                : getResources().getConfiguration().getLocales();
        language = next.resolve(system.isEmpty() ? Locale.US : system.get(0));
        Configuration config = new Configuration();
        config.setLocale(language);
        translated = createConfigurationContext(config).getResources();
        setTitle(tr(R.string.app_name));
        if (languagePicker != null) {
            languagePicker.setContentDescription(tr(R.string.language_current, languageOptions()[next.ordinal()]));
            if (!language.equals(previous)) {
                refreshLabels(scroll);
                onLanguageChanged(previous);
            }
        }
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        applyLanguage(readLanguage());
    }

    abstract void onLanguageChanged(Locale previous);

    String tr(int resource, Object... args) { return translated.getString(resource, args); }

    // Only bind interface copy. Editable text, peer names and conversation content stay intact.
    private record Caption(int id, Object[] args) {}

    private void updateLabel(TextView view, Caption caption) {
        String value = tr(caption.id(), caption.args());
        view.setTextLocale(language);
        if (view instanceof EditText) view.setHint(value);
        else view.setText(value);
    }

    void label(TextView view, int id, Object... args) {
        Caption caption = new Caption(id, args);
        view.setTag(caption);
        updateLabel(view, caption);
    }

    private void refreshLabels(View view) {
        if (view instanceof TextView text && text.getTag() instanceof Caption caption)
            updateLabel(text, caption);
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) refreshLabels(group.getChildAt(i));
        }
    }

    void startPanel() {
        applyLanguage(readLanguage());
        scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF24203F, DARK, 0xFF121E26}));
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            int side = dp(21) + Math.max(0, (view.getWidth() - dp(580)) / 2);
            view.setPadding(side, insets.getSystemWindowInsetTop() + dp(8), side,
                    insets.getSystemWindowInsetBottom() + dp(16));
            return insets;
        });
        LinearLayout base = new LinearLayout(this);
        base.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(base, MATCH_PARENT, WRAP_CONTENT);
        LinearLayout header = row(base);
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.icon);
        icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        header.addView(icon, dp(38), dp(38));
        TextView brand = text(header, "  AIHook", 20, INK);
        grow(brand, 1);
        status = text(header, "", 12, MINT);
        gap(header, 8);
        languagePicker = action(header, R.string.language_short, SOFT, this::chooseLanguage);
        languagePicker.setMinWidth(dp(48));
        languagePicker.setContentDescription(tr(R.string.language_current, languageOptions()[choice.ordinal()]));
        content = box(base);
        setContentView(scroll);
    }

    private void beginTitle(int badge) {
        content.removeAllViews();
        scroll.scrollTo(0, 0);
        label(status, badge);
        gap(content, 18);
    }

    void title(int heading, int description, int badge, Object... args) {
        beginTitle(badge);
        text(content, heading, 30, INK);
        text(content, description, 14, SUB, args);
        gap(content, 12);
    }

    void title(String heading, int description, int badge) {
        beginTitle(badge);
        text(content, heading, 30, INK);
        text(content, description, 14, SUB);
        gap(content, 12);
    }

    void title(int heading, String description, int badge) {
        beginTitle(badge);
        text(content, heading, 30, INK);
        text(content, description, 14, SUB);
        gap(content, 12);
    }

    int dp(int n) { return Math.round(getResources().getDisplayMetrics().density * n); }
    void gap(LinearLayout parent, int n) {
        if (parent.getOrientation() == LinearLayout.HORIZONTAL) parent.addView(new View(this), dp(n), 1);
        else parent.addView(new View(this), 1, dp(n));
    }

    private GradientDrawable shape(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(radius));
        shape.setColor(color);
        if (color == DARK || color == 0xFF211F32) shape.setStroke(dp(1), 0xFF3C3753);
        return shape;
    }

    LinearLayout box(LinearLayout parent) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        parent.addView(container, MATCH_PARENT, WRAP_CONTENT);
        return container;
    }

    LinearLayout row(LinearLayout parent) {
        LinearLayout line = box(parent);
        line.setOrientation(LinearLayout.HORIZONTAL);
        line.setGravity(Gravity.CENTER_VERTICAL);
        return line;
    }

    LinearLayout card(LinearLayout parent) {
        gap(parent, 12);
        LinearLayout card = box(parent);
        card.setPadding(dp(17), dp(13), dp(17), dp(17));
        card.setBackground(shape(0xFF211F32, 22));
        return card;
    }

    TextView text(LinearLayout parent, int id, int size, int color, Object... args) {
        TextView view = text(parent, "", size, color);
        label(view, id, args);
        return view;
    }

    TextView text(LinearLayout parent, String label, int size, int color) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(color);
        t.setTextSize(size);
        if (size >= 16) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        t.setLineSpacing(dp(2), 1f);
        parent.addView(t, WRAP_CONTENT, WRAP_CONTENT);
        return t;
    }

    Button action(LinearLayout parent, int id, int color, Runnable run) {
        Button button = action(parent, "", color, run);
        label(button, id);
        return button;
    }

    Button action(LinearLayout parent, String label, int color, Runnable run) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextSize(15);
        button.setTextColor(color == SOFT ? INK : DARK);
        button.setBackground(shape(color, 14));
        button.setMinWidth(0);
        button.setMinHeight(dp(48));
        button.setPadding(dp(12), dp(11), dp(12), dp(11));
        button.setOnClickListener(v -> run.run());
        boolean inRow = parent.getOrientation() == LinearLayout.HORIZONTAL;
        if (!inRow) gap(parent, 10);
        parent.addView(button, inRow ? WRAP_CONTENT : MATCH_PARENT, WRAP_CONTENT);
        return button;
    }

    void grow(View v, float weight) {
        v.setLayoutParams(new LinearLayout.LayoutParams(0, WRAP_CONTENT, weight));
    }

    EditText input(LinearLayout parent, int hint, int limit, int type) {
        EditText edit = new EditText(this);
        edit.setInputType(type);
        if ((type & InputType.TYPE_TEXT_FLAG_MULTI_LINE) == 0) edit.setSingleLine(true);
        else edit.setMaxLines(6);
        label(edit, hint);
        edit.setTextSize(15);
        edit.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        edit.setTextColor(INK);
        edit.setHintTextColor(0xFF958EAA);
        edit.setMinHeight(dp(50));
        edit.setBackground(shape(DARK, 14));
        edit.setPadding(dp(13), dp(11), dp(13), dp(11));
        edit.setSaveEnabled(false);
        edit.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        edit.setImeOptions(edit.getImeOptions() | android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        gap(parent, 7);
        parent.addView(edit, MATCH_PARENT, WRAP_CONTENT);
        return edit;
    }

    void notice(Session.Reason reason) {
        if (reason.resource() != 0) notice(reason.resource());
        else if (!reason.raw().isEmpty()) notice(reason.raw());
    }

    void notice(int id) { notice(tr(id)); }

    private void notice(String text) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show();
    }
}
