package app.afghanreader.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.StatFs;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Offline AI (Qwen3-0.6B Q4_K_M via llama.cpp b13815, JNI).
 * The model is NOT bundled in the APK. It downloads only when the user taps
 * Download, into app-internal storage, with HTTP Range resume, pause/resume,
 * delete, and SHA-256 verification before it is ever used.
 */
@CapacitorPlugin(name = "OfflineAI")
public class OfflineAIPlugin extends Plugin {

    static final String MODEL_NAME = "Qwen3-0.6B (Q4_K_M)";
    static final String MODEL_FILE = "Qwen_Qwen3-0.6B-Q4_K_M.gguf";
    static final String MODEL_URL =
            "https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/resolve/"
            + "60b85c0e3d8fe0f6474f406922a26d12aca4550d/Qwen_Qwen3-0.6B-Q4_K_M.gguf";
    static final long MODEL_SIZE = 484220320L;
    static final String MODEL_SHA256 =
            "9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14";
    static final String MODEL_LICENSE = "Apache-2.0";

    private static final String PREFS = "offline_ai";
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final ExecutorService GEN = Executors.newSingleThreadExecutor();

    private static volatile boolean nativeLoaded = false;
    private static volatile String nativeError = "";
    static {
        try {
            System.loadLibrary("offline_ai");
            nativeLoaded = true;
        } catch (Throwable t) {
            nativeError = "Native offline AI library is not in this build ("
                    + t.getMessage() + "). Reinstall the full Afghan Reader APK.";
        }
    }

    private volatile boolean downloading = false;
    private volatile boolean pauseRequested = false;
    private volatile boolean verifying = false;
    private volatile HttpURLConnection activeConnection = null;
    private volatile String lastError = "";

    private native String nativeGenerate(String modelPath, String prompt,
                                         int maxTokens, double temperature);
    private native void nativeUnload();

    private File modelDir() {
        File dir = new File(getContext().getFilesDir(), "offline-ai");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }
    private File modelFile() { return new File(modelDir(), MODEL_FILE); }
    private File partFile() { return new File(modelDir(), MODEL_FILE + ".part"); }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private boolean isReady() {
        File f = modelFile();
        return f.isFile() && f.length() == MODEL_SIZE
                && prefs().getBoolean("verified", false);
    }

    private String state() {
        if (isReady()) return "ready";
        if (verifying) return "verifying";
        if (downloading) return "downloading";
        if (partFile().isFile() && partFile().length() > 0
                && partFile().length() < MODEL_SIZE) return "paused";
        if (!lastError.isEmpty()) return "error";
        return "not_downloaded";
    }

    private JSObject statusObject() {
        long downloaded;
        if (isReady()) downloaded = MODEL_SIZE;
        else if (partFile().isFile()) downloaded = Math.min(partFile().length(), MODEL_SIZE);
        else if (modelFile().isFile()) downloaded = Math.min(modelFile().length(), MODEL_SIZE);
        else downloaded = 0;
        double fraction = MODEL_SIZE > 0 ? (double) downloaded / MODEL_SIZE : 0;
        String st = state();
        JSObject model = new JSObject();
        model.put("name", MODEL_NAME);
        model.put("file_name", MODEL_FILE);
        model.put("size_bytes", MODEL_SIZE);
        model.put("sha256", MODEL_SHA256);
        model.put("url", MODEL_URL);
        model.put("license", MODEL_LICENSE);
        model.put("engine", "llama.cpp b13815");

        JSObject o = new JSObject();
        o.put("ok", true);
        o.put("available", nativeLoaded);
        o.put("native_available", nativeLoaded);
        o.put("state", st);
        o.put("status", st);
        o.put("ready", isReady());
        o.put("downloaded", isReady());
        o.put("installed", isReady());
        o.put("downloading", downloading);
        o.put("paused", "paused".equals(st));
        o.put("verifying", verifying);
        o.put("bytes_downloaded", downloaded);
        o.put("downloaded_bytes", downloaded);
        o.put("total_bytes", MODEL_SIZE);
        o.put("size_bytes", MODEL_SIZE);
        o.put("model_size", MODEL_SIZE);
        o.put("percent", Math.round(fraction * 1000.0) / 10.0);
        o.put("progress_percent", Math.round(fraction * 1000.0) / 10.0);
        o.put("progress", fraction);
        o.put("error", !nativeLoaded ? nativeError : lastError);
        o.put("model", model);
        o.put("model_name", MODEL_NAME);
        o.put("file_name", MODEL_FILE);
        return o;
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(statusObject()); }

    @PluginMethod
    public void download(PluginCall call) { startDownload(call); }

    @PluginMethod
    public void resume(PluginCall call) { startDownload(call); }

    private void startDownload(PluginCall call) {
        if (!nativeLoaded) { call.reject(nativeError); return; }
        if (isReady()) { call.resolve(statusObject()); return; }
        if (downloading) {
            if (pauseRequested) {
                // Resume tapped while the pause is still unwinding: queue the
                // restart behind the current download task instead of losing it.
                IO.execute(() -> {
                    pauseRequested = false; lastError = ""; downloading = true;
                    runDownload();
                });
            }
            call.resolve(statusObject()); return;
        }
        // Free-space check: model + a little headroom.
        try {
            StatFs fs = new StatFs(modelDir().getAbsolutePath());
            long free = fs.getAvailableBytes();
            long have = partFile().isFile() ? partFile().length() : 0;
            if (free < (MODEL_SIZE - have) + 32L * 1024 * 1024) {
                call.reject("Not enough free space on this phone for the offline AI model ("
                        + Math.round(MODEL_SIZE / 1048576.0) + " MB). Free some space and try again.");
                return;
            }
        } catch (Exception ignored) { }
        pauseRequested = false;
        lastError = "";
        downloading = true;
        IO.execute(this::runDownload);
        call.resolve(statusObject());
    }

    @PluginMethod
    public void pause(PluginCall call) {
        pauseRequested = true;
        HttpURLConnection c = activeConnection;
        if (c != null) c.disconnect();
        call.resolve(statusObject());
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        pauseRequested = true;
        HttpURLConnection c = activeConnection;
        if (c != null) c.disconnect();
        IO.execute(() -> {
            // Wait briefly for a download loop to notice the pause.
            for (int i = 0; i < 50 && downloading; i++) {
                try { Thread.sleep(100); } catch (InterruptedException e) { break; }
            }
            if (nativeLoaded) {
                try { nativeUnload(); } catch (Throwable ignored) { }
            }
            boolean ok = true;
            if (modelFile().exists()) ok = modelFile().delete() && ok;
            if (partFile().exists()) ok = partFile().delete() && ok;
            prefs().edit().putBoolean("verified", false).apply();
            lastError = "";
            if (ok) call.resolve(statusObject());
            else call.reject("Could not delete the offline AI model file.");
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String prompt = call.getString("prompt", "");
        int maxTokens = call.getInt("maxTokens", 384);
        double temperature = call.getDouble("temperature", 0.3);
        if (prompt == null || prompt.trim().isEmpty()) {
            call.reject("Empty prompt for offline AI.");
            return;
        }
        if (!nativeLoaded) { call.reject(nativeError); return; }
        if (!isReady()) {
            call.reject("Offline AI model is not downloaded yet. "
                    + "Download it in Settings first (one time, about 462 MB).");
            return;
        }
        maxTokens = Math.max(16, Math.min(1024, maxTokens));
        temperature = Math.max(0.0, Math.min(1.5, temperature));
        final int mt = maxTokens;
        final double temp = temperature;
        GEN.execute(() -> {
            try {
                String text = nativeGenerate(modelFile().getAbsolutePath(), prompt, mt, temp);
                if (text == null || text.trim().isEmpty())
                    throw new IllegalStateException("Offline AI gave an empty answer. Try again.");
                JSObject o = new JSObject();
                o.put("text", text.trim());
                o.put("model", MODEL_NAME);
                o.put("mode", "offline-ai");
                call.resolve(o);
            } catch (Throwable t) {
                call.reject("Offline AI could not answer: "
                        + (t.getMessage() == null ? t.toString() : t.getMessage()));
            }
        });
    }

    /* ---------------- download with Range resume + sha256 ---------------- */

    private void runDownload() {
        try {
            File part = partFile();
            long have = part.isFile() ? part.length() : 0;
            if (have > MODEL_SIZE) { part.delete(); have = 0; }
            if (have == MODEL_SIZE) { verifyAndInstall(part); return; }

            HttpURLConnection conn = (HttpURLConnection) new URL(MODEL_URL).openConnection();
            activeConnection = conn;
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", "AfghanReader-Android");
            if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
            int code = conn.getResponseCode();
            boolean append;
            if (code == HttpURLConnection.HTTP_PARTIAL) {
                append = have > 0;
            } else if (code == HttpURLConnection.HTTP_OK) {
                append = false; have = 0; // server ignored Range: start over
            } else if (code == 416 && have == MODEL_SIZE) {
                verifyAndInstall(part); return;
            } else {
                throw new IOException("Download server answered HTTP " + code + ".");
            }
            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(part, append)) {
                byte[] buf = new byte[128 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (pauseRequested) {
                        out.flush();
                        return; // state() -> paused; .part kept for resume
                    }
                    out.write(buf, 0, n);
                }
                out.flush();
            } finally {
                conn.disconnect();
                activeConnection = null;
            }
            if (pauseRequested) return;
            if (part.length() != MODEL_SIZE)
                throw new IOException("Download stopped early ("
                        + part.length() + " of " + MODEL_SIZE
                        + " bytes). Tap Resume to continue.");
            verifyAndInstall(part);
        } catch (Exception e) {
            if (!pauseRequested)
                lastError = "Download failed: " + e.getMessage()
                        + " Check internet and tap Resume — it continues where it stopped.";
        } finally {
            downloading = false;
            verifying = false;
            activeConnection = null;
        }
    }

    private void verifyAndInstall(File part) throws Exception {
        verifying = true;
        String sha = sha256(part);
        verifying = false;
        if (!MODEL_SHA256.equalsIgnoreCase(sha)) {
            part.delete();
            prefs().edit().putBoolean("verified", false).apply();
            throw new IOException("Downloaded file did not match its SHA-256 check, "
                    + "so it was deleted for safety. Please download again.");
        }
        File dest = modelFile();
        if (dest.exists()) dest.delete();
        if (!part.renameTo(dest))
            throw new IOException("Could not move the verified model into place.");
        prefs().edit().putBoolean("verified", true).apply();
        lastError = "";
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[256 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
