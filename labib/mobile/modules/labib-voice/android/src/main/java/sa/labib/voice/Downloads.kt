package sa.labib.voice

import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

class DownloadError(val code: String, message: String) : Exception(message)

/**
 * One model file at a time to its place, as the desktop does it (`VoiceModelsStore.fetchFile`): streamed to
 * `<file>.part`, hashed as it comes, renamed to its name only once its sha256 matches, so a file under its own name was
 * checked. Unlike the desktop a phone loses its connection often: a `.part` left by a cancel, a dropped line or the app
 * being closed is resumed (its bytes hashed again, then the rest asked for with a Range) instead of fetched again.
 * A download is cancelled by its id (the model's); the model's files go one after another (JS drives that).
 */
class Downloads {
  private class Job { @Volatile var cancelled = false; @Volatile var conn: HttpURLConnection? = null }
  private val jobs = ConcurrentHashMap<String, Job>()

  fun cancel(id: String) {
    jobs[id]?.let { j -> j.cancelled = true; try { j.conn?.disconnect() } catch (_: Throwable) {} }
  }

  /** `onBytes(have)`: how much of the file is there now (throttled by the caller) */
  fun fetch(id: String, url: String, dest: File, bytes: Long, sha256: String, onBytes: (Long) -> Unit) {
    val job = Job()
    jobs[id] = job
    try {
      dest.parentFile?.mkdirs()
      val part = File(dest.path + ".part")
      val md = MessageDigest.getInstance("SHA-256")
      var have = 0L
      if (part.exists()) {
        if (part.length() > bytes) part.delete()
        else {
          // resume: what came before is hashed again (it never left the phone, but the hash has to see it)
          FileInputStream(part).use { s ->
            val buf = ByteArray(1 shl 16)
            while (true) {
              if (job.cancelled) throw DownloadError("cancelled", "cancelled")
              val n = s.read(buf)
              if (n <= 0) break
              md.update(buf, 0, n)
              have += n
            }
          }
          onBytes(have)
        }
      }
      if (have < bytes) {
        var conn = open(url, have)
        job.conn = conn
        var code = conn.responseCode
        if (have > 0 && code == 200) {
          // the server ignored the Range: start the file over
          part.delete(); md.reset(); have = 0
        } else if (have > 0 && code == 416) {
          conn.disconnect(); part.delete(); md.reset(); have = 0
          conn = open(url, 0); job.conn = conn; code = conn.responseCode
        }
        if (code != 200 && code != 206) throw DownloadError("http", "the server answered $code")
        FileOutputStream(part, have > 0).use { out ->
          conn.inputStream.use { input ->
            val buf = ByteArray(1 shl 16)
            while (true) {
              if (job.cancelled) throw DownloadError("cancelled", "cancelled")
              val n = try { input.read(buf) } catch (e: IOException) { if (job.cancelled) throw DownloadError("cancelled", "cancelled"); throw e }
              if (n <= 0) break
              if (have + n > bytes) throw DownloadError("size", "${dest.name} is larger than expected")
              try { out.write(buf, 0, n) } catch (e: IOException) {
                if (dest.parentFile?.usableSpace?.let { it < n } == true || e.message?.contains("ENOSPC") == true) throw DownloadError("nospace", "no space left")
                throw e
              }
              md.update(buf, 0, n)
              have += n
              onBytes(have)
            }
          }
        }
        conn.disconnect()
      }
      if (have != bytes) throw DownloadError("incomplete", "${dest.name} came incomplete ($have of $bytes bytes)")
      val hex = md.digest().joinToString("") { "%02x".format(it) }
      if (hex != sha256) {
        part.delete()
        throw DownloadError("checksum", "${dest.name} doesn't match its checksum")
      }
      dest.delete()
      if (!part.renameTo(dest)) throw DownloadError("io", "couldn't put ${dest.name} in place")
    } catch (e: DownloadError) {
      throw e
    } catch (e: IOException) {
      if (job.cancelled) throw DownloadError("cancelled", "cancelled")
      throw DownloadError("network", e.message ?: e.toString())
    } finally {
      jobs.remove(id, job)
    }
  }

  private fun open(url: String, from: Long): HttpURLConnection {
    var u = URL(url)
    // Hugging Face answers with a redirect to its CDN (another host); follow it by hand, keeping the Range
    for (hop in 0 until 8) {
      val c = u.openConnection() as HttpURLConnection
      c.instanceFollowRedirects = false
      c.connectTimeout = 30_000
      c.readTimeout = 60_000
      c.setRequestProperty("User-Agent", "Labib-phone")
      if (from > 0) c.setRequestProperty("Range", "bytes=$from-")
      val code = c.responseCode
      if (code in 300..399) {
        val loc = c.getHeaderField("Location") ?: throw DownloadError("http", "a redirect without a place")
        c.disconnect()
        u = URL(u, loc)
        continue
      }
      return c
    }
    throw DownloadError("http", "too many redirects")
  }

  companion object {
    fun sha256(file: File): String {
      val md = MessageDigest.getInstance("SHA-256")
      FileInputStream(file).use { s ->
        val buf = ByteArray(1 shl 16)
        while (true) { val n = s.read(buf); if (n <= 0) break; md.update(buf, 0, n) }
      }
      return md.digest().joinToString("") { "%02x".format(it) }
    }
  }
}
