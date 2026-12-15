import { parentPort } from 'node:worker_threads'

let kokoroPromise = null

async function getKokoroInstance() {
  if (!kokoroPromise) {
    kokoroPromise = (async () => {
      const { KokoroTTS } = await import('kokoro-js')
      return await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8',
        device: 'cpu',
      })
    })().catch((err) => {
      kokoroPromise = null
      throw err
    })
  }
  return kokoroPromise
}

function pcm16ToWavBytes(pcmBytes, sampleRate = 24000, numChannels = 1) {
  const bitsPerSample = 16
  const blockAlign = numChannels * (bitsPerSample / 8)
  const byteRate = sampleRate * blockAlign
  const dataSize = pcmBytes.byteLength
  const buffer = Buffer.allocUnsafe(44 + dataSize)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(numChannels, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(byteRate, 28)
  buffer.writeUInt16LE(blockAlign, 32)
  buffer.writeUInt16LE(bitsPerSample, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataSize, 40)
  Buffer.from(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength).copy(buffer, 44)
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
}

function float32ToWavBytes(samples, sampleRate = 24000) {
  const pcm = Buffer.allocUnsafe(samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    pcm.writeInt16LE(clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), i * 2)
  }
  return pcm16ToWavBytes(pcm, sampleRate, 1)
}

function concatFloat32WithPauses(chunks, sampleRate = 24000, pauseMs = 110) {
  if (chunks.length === 1) return chunks[0]
  const pauseSamples = Math.floor((sampleRate * pauseMs) / 1000)
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0) + pauseSamples * Math.max(0, chunks.length - 1)
  const out = new Float32Array(totalLen)
  let offset = 0
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset)
    offset += chunks[i].length
    if (i < chunks.length - 1) {
      offset += pauseSamples
    }
  }
  return out
}

if (parentPort) {
  parentPort.on('message', async (msg) => {
    const { id, segments } = msg || {}
    try {
      const tts = await getKokoroInstance()
      const audioChunks = []
      let sampleRate = 24000

      for (const seg of segments || []) {
        const result = await tts.generate(seg.text, { voice: seg.kokoroVoice })
        if (result?.sampling_rate) sampleRate = Number(result.sampling_rate) || 24000
        if (result?.audio && result.audio.length > 0) {
          audioChunks.push(result.audio instanceof Float32Array ? result.audio : Float32Array.from(result.audio))
        }
      }

      const merged =
        audioChunks.length === 0 ? new Float32Array(2400) : concatFloat32WithPauses(audioChunks, sampleRate, 110)
      const wav = float32ToWavBytes(merged, sampleRate)
      parentPort.postMessage({ id, ok: true, wav }, [wav.buffer])
    } catch (err) {
      parentPort.postMessage({
        id,
        ok: false,
        error: err?.message || String(err),
      })
    }
  })
}
