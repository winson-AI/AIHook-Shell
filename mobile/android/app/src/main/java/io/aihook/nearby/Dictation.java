package io.aihook.nearby;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.List;
import java.util.function.Consumer;

/** Never silently switch to a network speech service. */
final class Dictation implements RecognitionListener {
    private final Consumer<String> completion;
    private SpeechRecognizer recognizer;

    Dictation(Consumer<String> completion) { this.completion = completion; }

    static boolean available(Context context) {
        try {
            return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
        } catch (RuntimeException unavailable) { return false; }
    }

    @TargetApi(31)
    void start(Context context, String languageTag) {
        try {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
            recognizer.setRecognitionListener(this);
            recognizer.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
                    .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true));
        } catch (RuntimeException failure) { completion.accept(""); }
    }

    void cancel() {
        SpeechRecognizer previous = recognizer;
        recognizer = null;
        if (previous != null) {
            previous.cancel();
            previous.destroy();
        }
    }

    @Override public void onError(int code) {
        if (recognizer != null) completion.accept("");
    }
    @Override public void onResults(Bundle data) {
        if (recognizer == null) return;
        List<String> results = data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        completion.accept(results == null || results.isEmpty() ? "" : results.get(0));
    }
    @Override public void onReadyForSpeech(Bundle values) {}
    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rms) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEndOfSpeech() {}
    @Override public void onPartialResults(Bundle values) {}
    @Override public void onEvent(int type, Bundle values) {}
}
