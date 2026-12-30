// Afghan Reader — offline AI JNI bridge to llama.cpp (pinned tag b13815).
// One cached model+context, one generation at a time (mutex). Context is
// cleared between calls so every prompt is independent.
#include <jni.h>
#include <android/log.h>

#include <algorithm>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "llama.h"

#define LOG_TAG "AfghanReaderOfflineAI"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)

namespace {

std::mutex g_mu;
llama_model *g_model = nullptr;
llama_context *g_ctx = nullptr;
std::string g_model_path;

constexpr int32_t kNCtx = 4096;
constexpr int32_t kNBatch = 512;

void unload_locked() {
    if (g_ctx) { llama_free(g_ctx); g_ctx = nullptr; }
    if (g_model) { llama_model_free(g_model); g_model = nullptr; }
    g_model_path.clear();
}

bool ensure_loaded_locked(const std::string &path, std::string &err) {
    if (g_model && g_ctx && g_model_path == path) {
        llama_memory_clear(llama_get_memory(g_ctx), true);
        return true;
    }
    unload_locked();
    llama_backend_init();

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0; // CPU only: predictable on low-end phones
    g_model = llama_model_load_from_file(path.c_str(), mp);
    if (!g_model) {
        err = "could not load the model file (it may be damaged — delete and download again)";
        return false;
    }
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = kNCtx;
    cp.n_batch = kNBatch;
    cp.n_ubatch = kNBatch;
    unsigned hw = std::thread::hardware_concurrency();
    int32_t threads = (int32_t)std::clamp(hw == 0 ? 4u : hw, 2u, 4u);
    cp.n_threads = threads;
    cp.n_threads_batch = threads;
    cp.no_perf = true;
    g_ctx = llama_init_from_model(g_model, cp);
    if (!g_ctx) {
        err = "could not create the AI context (not enough free RAM — close other apps and try again)";
        unload_locked();
        return false;
    }
    g_model_path = path;
    LOGI("model loaded, threads=%d n_ctx=%d", threads, kNCtx);
    return true;
}

// Apply the model's own chat template (Qwen3 ChatML) when present.
std::string apply_template(const std::string &prompt) {
    const char *tmpl = llama_model_chat_template(g_model, nullptr);
    if (!tmpl) return prompt;
    llama_chat_message msgs[1] = {{"user", prompt.c_str()}};
    int32_t need = llama_chat_apply_template(tmpl, msgs, 1, true, nullptr, 0);
    if (need <= 0) return prompt;
    std::vector<char> buf((size_t)need + 1);
    int32_t got = llama_chat_apply_template(tmpl, msgs, 1, true, buf.data(), need);
    if (got <= 0) return prompt;
    return std::string(buf.data(), (size_t)std::min(got, need));
}

std::string strip_think(std::string s) {
    // Qwen3 may emit <think>...</think>; never show it to the reader.
    size_t a = s.find("<think>");
    if (a != std::string::npos) {
        size_t b = s.find("</think>", a);
        if (b != std::string::npos) s.erase(a, b + 8 - a);
        else s.erase(a); // unterminated think block: drop the tail
    }
    size_t first = s.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return "";
    size_t last = s.find_last_not_of(" \t\r\n");
    return s.substr(first, last - first + 1);
}

void throw_java(JNIEnv *env, const std::string &msg) {
    jclass cls = env->FindClass("java/lang/RuntimeException");
    if (cls) env->ThrowNew(cls, msg.c_str());
}

std::string jstring_to_std(JNIEnv *env, jstring s) {
    if (!s) return "";
    const char *chars = env->GetStringUTFChars(s, nullptr);
    std::string out = chars ? chars : "";
    if (chars) env->ReleaseStringUTFChars(s, chars);
    return out;
}

} // namespace

extern "C" {

JNIEXPORT void JNICALL
Java_app_afghanreader_android_OfflineAIPlugin_nativeUnload(JNIEnv *, jobject) {
    std::lock_guard<std::mutex> lock(g_mu);
    unload_locked();
}

JNIEXPORT jstring JNICALL
Java_app_afghanreader_android_OfflineAIPlugin_nativeGenerate(
        JNIEnv *env, jobject, jstring jpath, jstring jprompt,
        jint max_tokens, jdouble temperature) {
    std::lock_guard<std::mutex> lock(g_mu);
    std::string path = jstring_to_std(env, jpath);
    std::string prompt = jstring_to_std(env, jprompt);
    if (max_tokens < 16) max_tokens = 16;
    if (max_tokens > 1024) max_tokens = 1024;

    std::string err;
    if (!ensure_loaded_locked(path, err)) {
        throw_java(env, err);
        return nullptr;
    }
    const llama_vocab *vocab = llama_model_get_vocab(g_model);
    std::string formatted = apply_template(prompt);

    int32_t n_prompt = -llama_tokenize(vocab, formatted.c_str(),
                                       (int32_t)formatted.size(),
                                       nullptr, 0, true, true);
    if (n_prompt <= 0) {
        throw_java(env, "could not read the question text");
        return nullptr;
    }
    std::vector<llama_token> tokens((size_t)n_prompt);
    if (llama_tokenize(vocab, formatted.c_str(), (int32_t)formatted.size(),
                       tokens.data(), n_prompt, true, true) < 0) {
        throw_java(env, "could not read the question text");
        return nullptr;
    }
    // Keep prompt + answer inside the context: keep the head (instructions)
    // and the tail (most recent book text / question) if it is too long.
    int32_t budget = kNCtx - max_tokens - 8;
    if ((int32_t)tokens.size() > budget) {
        int32_t head = std::min<int32_t>(512, budget / 3);
        int32_t tail = budget - head;
        std::vector<llama_token> trimmed;
        trimmed.insert(trimmed.end(), tokens.begin(), tokens.begin() + head);
        trimmed.insert(trimmed.end(), tokens.end() - tail, tokens.end());
        tokens.swap(trimmed);
    }

    auto sparams = llama_sampler_chain_default_params();
    sparams.no_perf = true;
    llama_sampler *smpl = llama_sampler_chain_init(sparams);
    if (temperature <= 0.05) {
        llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
    } else {
        llama_sampler_chain_add(smpl, llama_sampler_init_top_k(20));
        llama_sampler_chain_add(smpl, llama_sampler_init_top_p(0.9f, 1));
        llama_sampler_chain_add(smpl, llama_sampler_init_temp((float)temperature));
        llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    }

    llama_batch_ext *batch = llama_batch_ext_init(g_ctx);
    std::string out;
    std::string fail;

    auto set_batch = [&](const llama_token *toks, int32_t n, llama_pos pos0) {
        llama_batch_ext_clear(batch);
        for (int32_t i = 0; i < n; i++) {
            int32_t idx = llama_batch_ext_add_token(batch, 0, toks[i]);
            llama_pos pos = pos0 + i;
            llama_batch_ext_set_pos(batch, idx, &pos);
        }
        llama_batch_ext_set_output_logits(batch, n - 1, true);
    };

    // Prompt in n_batch-sized chunks; only the final chunk needs logits.
    llama_pos pos = 0;
    size_t offset = 0;
    while (offset < tokens.size() && fail.empty()) {
        int32_t n = (int32_t)std::min<size_t>(kNBatch, tokens.size() - offset);
        set_batch(tokens.data() + offset, n, pos);
        if (llama_process(g_ctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0)
            fail = "the AI could not process the book text (try a shorter question)";
        pos += n;
        offset += (size_t)n;
    }

    for (int32_t i = 0; i < max_tokens && fail.empty(); i++) {
        llama_token id = llama_sampler_sample(smpl, g_ctx, -1);
        if (llama_vocab_is_eog(vocab, id)) break;
        char buf[256];
        int32_t n = llama_token_to_piece(vocab, id, buf, sizeof(buf), 0, false);
        if (n < 0) { fail = "the AI produced unreadable text"; break; }
        out.append(buf, (size_t)n);
        if (i + 1 >= max_tokens) break;
        set_batch(&id, 1, pos);
        if (llama_process(g_ctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0) {
            fail = "the AI stopped while answering (try again)";
            break;
        }
        pos += 1;
    }

    llama_batch_ext_free(batch);
    llama_sampler_free(smpl);
    llama_memory_clear(llama_get_memory(g_ctx), true);

    if (!fail.empty()) {
        throw_java(env, fail);
        return nullptr;
    }
    std::string clean = strip_think(out);
    return env->NewStringUTF(clean.c_str());
}

} // extern "C"
