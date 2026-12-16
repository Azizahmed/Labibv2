package sa.labib.voice

import com.k2fsa.sherpa.onnx.SpokenLanguageIdentification
import com.k2fsa.sherpa.onnx.SpokenLanguageIdentificationConfig
import com.k2fsa.sherpa.onnx.SpokenLanguageIdentificationWhisperConfig
import java.io.File

/**
 * Lightweight on-device spoken language identification via sherpa-onnx (Whisper tiny INT8 encoder + decoder).
 * Thread-confined to `lidExec` so it overlaps concurrently with live speech without blocking `sttExec`.
 */
class Lid(private val threads: Int) {
  private var loadedDir: String? = null
  private var instance: SpokenLanguageIdentification? = null

  private fun ensure(dir: String): SpokenLanguageIdentification {
    if (loadedDir == dir && instance != null) return instance!!
    release()
    val enc = File(dir, "tiny-encoder.int8.onnx")
    val dec = File(dir, "tiny-decoder.int8.onnx")
    if (!enc.isFile || !dec.isFile) {
      throw IllegalStateException("whisper-tiny LID files missing in $dir")
    }
    val cfg = SpokenLanguageIdentificationConfig(
      whisper = SpokenLanguageIdentificationWhisperConfig(
        encoder = enc.path,
        decoder = dec.path,
        tailPaddings = -1,
      ),
      numThreads = threads.coerceIn(1, 2),
      debug = false,
      provider = "cpu",
    )
    return SpokenLanguageIdentification(null, cfg).also {
      instance = it
      loadedDir = dir
    }
  }

  fun detect(dir: String, samples: FloatArray): String {
    if (samples.isEmpty()) return ""
    val lid = ensure(dir)
    val stream = lid.createStream()
    return try {
      stream.acceptWaveform(samples, STT_RATE)
      lid.compute(stream).trim().lowercase()
    } finally {
      stream.release()
    }
  }

  fun release() {
    instance?.release()
    instance = null
    loadedDir = null
  }
}
