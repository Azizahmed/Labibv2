/*
 * TinyASR (tinyasr.h, tinylid.h) for Kotlin (../src/main/java/sa/labib/voice/TinyNative.kt). Handles are pointers as
 * longs; sound is 16 kHz mono floats; what the engine says (its JSON) goes back as UTF-8 bytes, since JNI's own strings
 * use another encoding. A failure throws a RuntimeException with the engine's reason. Built by build.sh.
 */
#define _GNU_SOURCE
#include <jni.h>
#include <sched.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "tinyasr.h"
#include "tinylid.h"

#define API(ret, name) JNIEXPORT ret JNICALL Java_sa_labib_voice_TinyNative_##name
#define PTR(type, h) ((type *)(intptr_t)(h))

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
}

static void fail(JNIEnv *env, const char *why) {
  jclass c = (*env)->FindClass(env, "java/lang/RuntimeException");
  if (c != NULL) (*env)->ThrowNew(env, c, why != NULL && why[0] ? why : "tinyasr failed");
}

static jbyteArray text(JNIEnv *env, const char *s) {
  if (s == NULL) return NULL;
  jsize n = (jsize)strlen(s);
  jbyteArray out = (*env)->NewByteArray(env, n);
  if (out != NULL) (*env)->SetByteArrayRegion(env, out, 0, n, (const jbyte *)s);
  return out;
}

/* the calling thread to the phone's big cores (tinyasr.h, "Android"); how many there are, 0 when that can't be told */
API(jint, bigCores)(JNIEnv *env, jclass cls) {
  int cap[CPU_SETSIZE], n = 0, max = 0, big = 0;
  for (; n < CPU_SETSIZE; n++) {
    char path[64];
    snprintf(path, sizeof path, "/sys/devices/system/cpu/cpu%d/cpu_capacity", n);
    FILE *f = fopen(path, "r");
    if (f == NULL) break;
    if (fscanf(f, "%d", &cap[n]) != 1) cap[n] = 0;
    fclose(f);
    if (cap[n] > max) max = cap[n];
  }
  cpu_set_t set;
  CPU_ZERO(&set);
  for (int i = 0; i < n; i++) if (max > 0 && cap[i] * 10 >= max * 9) { CPU_SET(i, &set); big++; }
  if (big > 0) sched_setaffinity(0, sizeof set, &set);
  return big;
}

API(jint, version)(JNIEnv *env, jclass cls) { return (jint)tinyasr_version(); }

API(jlong, load)(JNIEnv *env, jclass cls, jbyteArray model, jbyteArray vad, jint threads) {
  char err[512] = "";
  jbyte *m = (*env)->GetByteArrayElements(env, model, NULL);
  jbyte *v = (*env)->GetByteArrayElements(env, vad, NULL);
  tinyasr_models *h = NULL;
  if (m != NULL && v != NULL) {
    h = tinyasr_load((const uint8_t *)m, (size_t)(*env)->GetArrayLength(env, model), (const uint8_t *)v, (size_t)(*env)->GetArrayLength(env, vad), err, sizeof err);
  }
  if (m != NULL) (*env)->ReleaseByteArrayElements(env, model, m, JNI_ABORT);
  if (v != NULL) (*env)->ReleaseByteArrayElements(env, vad, v, JNI_ABORT);
  if (h == NULL) { fail(env, err); return 0; }
  tinyasr_set_threads(h, (uint32_t)threads);
  return (jlong)(intptr_t)h;
}
API(void, free)(JNIEnv *env, jclass cls, jlong m) { tinyasr_free(PTR(tinyasr_models, m)); }

/* live: the fastest search and the engine's light mode, as the window's live dictation (labib/packages/dictation) */
API(jlong, sessionNew)(JNIEnv *env, jclass cls, jlong m, jstring lang) {
  char err[512] = "";
  const char *l = (*env)->GetStringUTFChars(env, lang, NULL);
  if (l == NULL) return 0;
  tinyasr_session *s = tinyasr_session_new(PTR(tinyasr_models, m), l, now, 1, 1, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, lang, l);
  if (s == NULL) fail(env, err);
  return (jlong)(intptr_t)s;
}
API(jbyteArray, sessionPush)(JNIEnv *env, jclass cls, jlong s, jfloatArray pcm) {
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  if (p == NULL) return NULL;
  const char *out = tinyasr_session_push(PTR(tinyasr_session, s), p, (size_t)(*env)->GetArrayLength(env, pcm));
  (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
  return text(env, out);
}
API(jbyteArray, sessionFinish)(JNIEnv *env, jclass cls, jlong s) { return text(env, tinyasr_session_finish(PTR(tinyasr_session, s))); }
API(void, sessionFree)(JNIEnv *env, jclass cls, jlong s) { tinyasr_session_free(PTR(tinyasr_session, s)); }

/* a recording, or the second reading of a dictation: the engine's own search */
API(jlong, fileNew)(JNIEnv *env, jclass cls, jlong m, jstring lang) {
  char err[512] = "";
  const char *l = (*env)->GetStringUTFChars(env, lang, NULL);
  if (l == NULL) return 0;
  tinyasr_file *f = tinyasr_file_new(PTR(tinyasr_models, m), l, 4, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, lang, l);
  if (f == NULL) fail(env, err);
  return (jlong)(intptr_t)f;
}
API(void, filePush)(JNIEnv *env, jclass cls, jlong f, jfloatArray pcm) {
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  if (p == NULL) return;
  tinyasr_file_push(PTR(tinyasr_file, f), p, (size_t)(*env)->GetArrayLength(env, pcm));
  (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
}
API(void, fileFinish)(JNIEnv *env, jclass cls, jlong f) { tinyasr_file_finish(PTR(tinyasr_file, f)); }
API(jbyteArray, fileNext)(JNIEnv *env, jclass cls, jlong f) { return text(env, tinyasr_file_next(PTR(tinyasr_file, f))); }
API(void, fileFree)(JNIEnv *env, jclass cls, jlong f) { tinyasr_file_free(PTR(tinyasr_file, f)); }

/* tinylid: which language is spoken; it hears the speech alone (its voice detector) */
API(jlong, tellerLoad)(JNIEnv *env, jclass cls, jbyteArray model, jbyteArray vad) {
  jbyte *m = (*env)->GetByteArrayElements(env, model, NULL);
  jbyte *v = (*env)->GetByteArrayElements(env, vad, NULL);
  TinylidModel *h = NULL;
  if (m != NULL && v != NULL) {
    h = tinylid_load((const uint8_t *)m, (size_t)(*env)->GetArrayLength(env, model));
    if (h != NULL && tinylid_set_vad(h, (const uint8_t *)v, (size_t)(*env)->GetArrayLength(env, vad)) != 0) { tinylid_free(h); h = NULL; }
  }
  if (m != NULL) (*env)->ReleaseByteArrayElements(env, model, m, JNI_ABORT);
  if (v != NULL) (*env)->ReleaseByteArrayElements(env, vad, v, JNI_ABORT);
  if (h == NULL) fail(env, "tinylid: not its model");
  return (jlong)(intptr_t)h;
}
API(void, tellerFree)(JNIEnv *env, jclass cls, jlong h) { tinylid_free(PTR(TinylidModel, h)); }
/* the likeliest of `languages` ("ar,en"); null when nobody speaks */
API(jbyteArray, tell)(JNIEnv *env, jclass cls, jlong h, jfloatArray pcm, jstring languages) {
  char lang[32] = "";
  const char *l = (*env)->GetStringUTFChars(env, languages, NULL);
  if (l == NULL) return NULL;
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  int32_t ok = p == NULL ? 0 : tinylid_detect(PTR(TinylidModel, h), p, (size_t)(*env)->GetArrayLength(env, pcm), l, lang, sizeof lang, NULL);
  if (p != NULL) (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
  (*env)->ReleaseStringUTFChars(env, languages, l);
  return ok == 1 ? text(env, lang) : NULL;
}
