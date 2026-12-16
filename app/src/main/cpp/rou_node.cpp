/*
 * rou_node.cpp — 把 nodejs-mobile 的 libnode.so 接到 Java（JNI 最小外壳）。
 *
 * 只做三件事：
 *   1) 在调用线程上执行 node::Start(argc, argv)（Java 侧必须自己开线程，主线程不能跑 Node）；
 *   2) 把 Node 的 stdout/stderr 重定向到 logcat（否则 console.log 在 Android 上直接丢掉）；
 *   3) 给 Java 暴露 ABI 名，便于 assets 里按 ABI 选目录。
 *
 * 0.8.3 进程模型：本库只在 `:node` 进程由 NodeProcessService 通过 NodeNative 加载。
 * 主进程绝不 System.loadLibrary("node")；node::Start 每进程只能调用一次，重启 Node =
 * 结束旧 :node 进程 + 新 :node 进程。JNI 符号名因此是 Java_com_rou_parser_runtime_NodeNative_*。
 *
 * 与 Cordova 插件不同：这里不注册 NAPI 桥，Node <-> Java 的 RPC 走 127.0.0.1 TCP（bootstrap.js 实现）。
 * 好处是零 NAPI / 零 cordova 依赖，坏处是多一个 loopback 端口（只监听 127.0.0.1，带随机令牌）。
 * 控制面（启动/停止/状态）走 Binder/Messenger（NodeProcessService），与数据面分离。
 */
#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

#include "node.h"

#define LOGTAG "RouNode"

extern "C" int call_into_node(int argc, char *argv[]) {
    return node::Start(argc, argv);
}

#if defined(__arm__)
#define CURRENT_ABI_NAME "armeabi-v7a"
#elif defined(__aarch64__)
#define CURRENT_ABI_NAME "arm64-v8a"
#elif defined(__i386__)
#define CURRENT_ABI_NAME "x86"
#elif defined(__x86_64__)
#define CURRENT_ABI_NAME "x86_64"
#else
#define CURRENT_ABI_NAME "unknown"
#endif

extern "C" JNIEXPORT jstring JNICALL
Java_com_rou_parser_runtime_NodeNative_currentAbi(JNIEnv *env, jclass /* clazz */) {
    return env->NewStringUTF(CURRENT_ABI_NAME);
}

/* ---------------- stdout / stderr -> logcat ---------------- */

static int g_out_pipe[2];
static int g_err_pipe[2];

static void *pump_stdout(void *) {
    char buf[2048];
    ssize_t n;
    while ((n = read(g_out_pipe[0], buf, sizeof(buf) - 1)) > 0) {
        if (n > 0 && buf[n - 1] == '\n') n--;
        buf[n] = 0;
        __android_log_write(ANDROID_LOG_INFO, LOGTAG, buf);
    }
    return NULL;
}

static void *pump_stderr(void *) {
    char buf[2048];
    ssize_t n;
    while ((n = read(g_err_pipe[0], buf, sizeof(buf) - 1)) > 0) {
        if (n > 0 && buf[n - 1] == '\n') n--;
        buf[n] = 0;
        __android_log_write(ANDROID_LOG_ERROR, LOGTAG, buf);
    }
    return NULL;
}

static int redirect_stdout_stderr(void) {
    setvbuf(stdout, NULL, _IONBF, 0);
    setvbuf(stderr, NULL, _IONBF, 0);
    if (pipe(g_out_pipe) != 0) return -1;
    if (pipe(g_err_pipe) != 0) return -1;
    dup2(g_out_pipe[1], STDOUT_FILENO);
    dup2(g_err_pipe[1], STDERR_FILENO);
    pthread_t t;
    if (pthread_create(&t, NULL, pump_stdout, NULL) != 0) return -1;
    pthread_detach(t);
    if (pthread_create(&t, NULL, pump_stderr, NULL) != 0) return -1;
    pthread_detach(t);
    return 0;
}

/* ---------------- 启动 Node ---------------- */

/*
 * startNode(String[] argv, String nodePath, boolean redirectOutputToLogcat)
 *
 * 阻塞：node::Start 直到事件循环退出才返回。Java 侧必须在独立线程调用。
 */
extern "C" JNIEXPORT jint JNICALL
Java_com_rou_parser_runtime_NodeNative_startNode(JNIEnv *env,
                                                  jclass /* clazz */,
                                                  jobjectArray arguments,
                                                  jstring nodePath,
                                                  jboolean redirectOutputToLogcat) {
    if (nodePath != NULL) {
        const char *path = env->GetStringUTFChars(nodePath, NULL);
        if (path != NULL) {
            setenv("NODE_PATH", path, 1);
            env->ReleaseStringUTFChars(nodePath, path);
        }
    }

    jsize argc = env->GetArrayLength(arguments);
    int total = 0;
    for (jsize i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, NULL);
        total += (int) strlen(c) + 1;
        env->ReleaseStringUTFChars(s, c);
        env->DeleteLocalRef(s);
    }

    char *buffer = (char *) calloc((size_t) total, sizeof(char));
    if (buffer == NULL) return -1;
    char **argv = (char **) calloc((size_t) argc, sizeof(char *));
    if (argv == NULL) {
        free(buffer);
        return -1;
    }
    char *cursor = buffer;
    for (jsize i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, NULL);
        size_t len = strlen(c);
        memcpy(cursor, c, len);
        cursor[len] = 0;
        argv[i] = cursor;
        cursor += len + 1;
        env->ReleaseStringUTFChars(s, c);
        env->DeleteLocalRef(s);
    }

    if (redirectOutputToLogcat) {
        if (redirect_stdout_stderr() == -1) {
            __android_log_write(ANDROID_LOG_ERROR, LOGTAG, "stdout/stderr redirect failed");
        }
    }

    __android_log_print(ANDROID_LOG_INFO, LOGTAG,
                        "node::Start argc=%d argv0=%s argv1=%s",
                        (int) argc, argc > 0 ? argv[0] : "", argc > 1 ? argv[1] : "");

    int exit_code = call_into_node((int) argc, argv);

    __android_log_print(ANDROID_LOG_INFO, LOGTAG, "node::Start exit code=%d", exit_code);

    free(argv);
    free(buffer);
    return (jint) exit_code;
}
