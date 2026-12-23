package app.centavo.leitordenota

import android.graphics.Bitmap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedRef

/** Lê o texto da foto no próprio aparelho. Recebe a imagem pela memória, sem passar por arquivo. */
class LeitorDeNotaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LeitorDeNota")

    // `giro` são os graus, no sentido do relógio, que põem o texto de pé: 0, 90, 180 ou 270.
    // Os cantos voltam sempre na posição da foto original, sem o giro.
    AsyncFunction("ler") { foto: SharedRef<Bitmap>, giro: Int, promise: Promise ->
      val imagem = InputImage.fromBitmap(foto.ref, giro)
      val leitor = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      leitor.process(imagem)
        .addOnSuccessListener { texto ->
          promise.resolve(
            texto.textBlocks.flatMap { it.lines }.mapNotNull { linha ->
              linha.cornerPoints?.let { cantos ->
                mapOf("texto" to linha.text, "cantos" to cantos.map { listOf(it.x, it.y) })
              }
            }
          )
        }
        .addOnFailureListener { promise.reject("ERR_LEITOR_DE_NOTA", "O leitor de texto falhou.", it) }
        .addOnCompleteListener { leitor.close() }
    }
  }
}
