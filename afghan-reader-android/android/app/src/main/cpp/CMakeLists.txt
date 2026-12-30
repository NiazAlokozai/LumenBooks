cmake_minimum_required(VERSION 3.22.1)
project(afghan_reader_offline_ai C CXX)

# llama.cpp source is fetched at build time (pinned tag b13815) by
# scripts/fetch-llama.sh into android/llama.cpp — it is not committed.
# Path from android/app/src/main/cpp -> android/llama.cpp
set(LLAMA_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../llama.cpp")
if(NOT EXISTS "${LLAMA_DIR}/include/llama.h")
    message(FATAL_ERROR
        "llama.cpp source not found at ${LLAMA_DIR}. "
        "Run scripts/fetch-llama.sh before building (see OFFLINE-AI.md).")
endif()

# Lean, CPU-only, static: one liboffline_ai.so in the APK, no extra .so files.
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_APP OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_UI OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_MTMD OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL OFF CACHE BOOL "" FORCE)
# GGML_NATIVE=OFF + no GGML_CPU_ARM_ARCH => NDK armv8-a baseline (NEON),
# which runs on every arm64 phone incl. Helio G85 (vivo Y27) and older
# Afghan phones, instead of SIGILL-crashing on pre-armv8.2 CPUs.
# Faster but narrower alternative: -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16

add_subdirectory("${LLAMA_DIR}" "${CMAKE_BINARY_DIR}/llama-build")

add_library(offline_ai SHARED offline_ai_jni.cpp)
target_compile_features(offline_ai PRIVATE cxx_std_17)
target_compile_options(offline_ai PRIVATE -O3 -fvisibility=hidden)
target_include_directories(offline_ai PRIVATE "${LLAMA_DIR}/include" "${LLAMA_DIR}/ggml/include")
target_link_libraries(offline_ai PRIVATE llama android log)
# Strip symbols from the shipped .so to keep the APK lean.
target_link_options(offline_ai PRIVATE -Wl,--strip-all)
