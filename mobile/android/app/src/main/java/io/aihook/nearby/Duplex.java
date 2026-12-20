package io.aihook.nearby;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Process;
import java.util.concurrent.ArrayBlockingQueue;
import okhttp3.WebSocket;
import okio.ByteString;

/** Audio capture and playout never block the network or the UI on each other. */
final class Duplex {
    private static final int RATE = 16000, FRAME = 1280; // mono PCM16, 40 ms
    private final ArrayBlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(4);
    private final AudioManager manager;
    private final WebSocket socket;
    private final Runnable failure;
    private final int previousMode;
    private AudioRecord recorder;
    private AudioTrack player;
    private AcousticEchoCanceler aec;
    private Thread receive;
    private volatile boolean running;
    volatile boolean muted;

    Duplex(Context context, WebSocket socket, Runnable failure) {
        this.socket = socket;
        this.failure = failure;
        manager = context.getSystemService(AudioManager.class);
        previousMode = manager.getMode();
    }

    @SuppressLint("MissingPermission") // The activity verifies the permission before accepting.
    void start() {
        manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
        int pcm = AudioFormat.ENCODING_PCM_16BIT;
        int in = AudioFormat.CHANNEL_IN_MONO, out = AudioFormat.CHANNEL_OUT_MONO;
        recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, in,
                pcm, Math.max(3 * FRAME, AudioRecord.getMinBufferSize(RATE, in, pcm)));
        player = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(pcm)
                        .setChannelMask(out).build())
                .setBufferSizeInBytes(Math.max(2 * FRAME, AudioTrack.getMinBufferSize(RATE, out, pcm)))
                .build();
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(recorder.getAudioSessionId());
                if (aec != null) aec.setEnabled(true);
            }
        } catch (RuntimeException ignored) { /* Vendor effect unavailable; use voice processing. */ }
        recorder.startRecording();
        if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING)
            throw new IllegalStateException("麦克风不可用");
        player.play();
        running = true;
        receive = new Thread(this::play, "Nearby playout");
        receive.start();
        new Thread(this::capture, "Nearby capture").start();
    }

    private void capture() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
        byte[] frame = new byte[FRAME];
        try {
            while (running) {
                int n = recorder.read(frame, 0, frame.length, AudioRecord.READ_BLOCKING);
                if (!running) return;
                if (n <= 0) break;
                if (n == FRAME && !muted && socket.queueSize() < FRAME * 4L
                        && !socket.send(ByteString.of(frame))) break;
            }
        } catch (RuntimeException ignored) { /* device removed */ }
        if (running) failure.run();
    }

    void offer(ByteString frame) {
        int n = frame.size();
        if (!running || n < 640 || n > 2560 || (n & 1) != 0) return;
        if (queue.remainingCapacity() == 0) queue.poll();
        queue.offer(frame.toByteArray());
    }

    private void play() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
        try {
            while (running) {
                byte[] frame = queue.take();
                if (!running) return;
                if (player.write(frame, 0, frame.length, AudioTrack.WRITE_BLOCKING) < 0) break;
            }
        } catch (RuntimeException | InterruptedException ignored) { /* closed */ }
        if (running) failure.run();
    }

    void stop() {
        running = false;
        if (receive != null) receive.interrupt();
        if (recorder != null) {
            try { recorder.stop(); } catch (RuntimeException ignored) {}
            if (aec != null) aec.release();
            recorder.release();
        }
        if (player != null) {
            try { player.stop(); } catch (RuntimeException ignored) {}
            player.release();
        }
        manager.setMode(previousMode);
    }
}
