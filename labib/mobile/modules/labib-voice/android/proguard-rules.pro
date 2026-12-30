# sherpa-onnx reaches its Kotlin classes and fields from JNI by name
-keep class com.k2fsa.sherpa.onnx.** { *; }
# TinyASR's functions (tinyasr/jni.c) are found by this class's name
-keep class sa.labib.voice.TinyNative { *; }
